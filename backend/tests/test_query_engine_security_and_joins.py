import asyncio
import json
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app import query_engine
from app.report_schemas import CalculatedMetricSpec, JoinSpec, QueryConfig


class _FakeConn:
    def __init__(self, *, fetchrow_result=None, fetch_result=None, raise_on_fetch=None):
        self.fetchrow_result = fetchrow_result
        self.fetch_result = fetch_result if fetch_result is not None else []
        self.raise_on_fetch = raise_on_fetch
        self.executed_sql: list[str] = []
        self.closed = False

    @asynccontextmanager
    async def transaction(self, readonly: bool = False):
        assert readonly is True
        yield self

    async def execute(self, sql: str, *args, **kwargs):
        self.executed_sql.append(sql)

    async def fetchrow(self, sql: str, *args, **kwargs):
        self.executed_sql.append(sql)
        if self.raise_on_fetch is not None:
            raise self.raise_on_fetch
        return self.fetchrow_result

    async def fetch(self, sql: str, *args, **kwargs):
        self.executed_sql.append(sql)
        if self.raise_on_fetch is not None:
            raise self.raise_on_fetch
        return self.fetch_result

    async def close(self):
        self.closed = True


class _FakeConnector:
    def __init__(self, tables, target_info=None):
        self._tables = tables
        self._target_info = target_info or {"dsn": "postgresql://fake/db"}

    def get_query_target(self):
        return self._target_info

    async def discover_schema(self):
        return self._tables


def _sample_tables():
    return [
        {
            "schema_name": "public",
            "table_name": "harcamalar",
            "columns": [
                {"name": "ilce_kod", "normalized_type": "text"},
                {"name": "tutar", "normalized_type": "number"},
                {"name": 'not"alan', "normalized_type": "text"},
            ],
        },
        {
            "schema_name": "public",
            "table_name": "ilceler",
            "columns": [
                {"name": "kod", "normalized_type": "number"},
                {"name": "ilce_adi", "normalized_type": "text"},
            ],
        },
        {
            "schema_name": "public",
            "table_name": "gizli_tablo",
            "columns": [{"name": "id", "normalized_type": "number"}],
        },
    ]


# ================= 1. SQL IDENTIFIER GÜVENLİĞİ =================

def test_quote_ident_escapes_embedded_double_quotes():
    assert query_engine._quote_ident("public") == '"public"'
    assert query_engine._quote_ident('a"b') == '"a""b"'
    assert (
        query_engine._quote_ident('x"; DROP TABLE users; --')
        == '"x""; DROP TABLE users; --"'
    )


@pytest.mark.parametrize("bad_ident", ["", None, 123, "bad\x00ident"])
def test_quote_ident_rejects_invalid_or_nul_identifiers(bad_ident):
    with pytest.raises(ValueError):
        query_engine._quote_ident(bad_ident)


def test_build_from_and_registry_quotes_special_columns_and_casts_mismatched_join():
    cfg = QueryConfig(
        schema_name="public",
        table_name="harcamalar",
        metric_column="tutar",
        aggregation="SUM",
        joins=[
            JoinSpec(
                schema_name="public",
                table_name="ilceler",
                join_type="LEFT",
                left_column="ilce_kod",
                right_column="kod",
            )
        ],
    )
    from_sql, registry, _ = query_engine._build_from_and_registry(
        cfg, _sample_tables(), {"dsn": "postgresql://fake/db"}
    )

    assert 'FROM "public"."harcamalar" AS "base"' in from_sql
    assert 'LEFT JOIN "public"."ilceler" AS "j1"' in from_sql
    assert 'CAST("base"."ilce_kod" AS TEXT) = CAST("j1"."kod" AS TEXT)' in from_sql
    assert registry['not"alan']["sql"] == '"base"."not""alan"'
    assert registry["j1.ilce_adi"]["sql"] == '"j1"."ilce_adi"'


def test_build_from_and_registry_rejects_restricted_table():
    cfg = QueryConfig(
        schema_name="public",
        table_name="gizli_tablo",
        metric_column="id",
        aggregation="COUNT",
    )
    with pytest.raises(ValueError, match="kendi tablo"):
        query_engine._build_from_and_registry(
            cfg,
            _sample_tables(),
            {"dsn": "postgresql://fake/db", "restricted_table": "harcamalar"},
        )


def test_table_preview_and_distinct_values_enforce_restricted_table(monkeypatch):
    ds = SimpleNamespace(id=7, department_id=1)
    connector = _FakeConnector(
        _sample_tables(),
        {"dsn": "postgresql://fake/db", "restricted_table": "harcamalar"},
    )
    monkeypatch.setattr(query_engine, "get_connector", lambda _ds: connector)

    with pytest.raises(ValueError, match="kendi tablo"):
        asyncio.run(
            query_engine.execute_table_preview(ds, "public", "gizli_tablo")
        )

    with pytest.raises(ValueError, match="kendi tablo"):
        asyncio.run(
            query_engine.execute_distinct_values(ds, "public", "gizli_tablo", "id")
        )


# ================= 2. YETKİ VE FORMÜL DOĞRULAMA =================

def test_ensure_datasource_access_enforces_department_scope():
    ds = SimpleNamespace(id=1, department_id=10)
    admin = SimpleNamespace(role="admin", department_id=99)
    allowed_user = SimpleNamespace(role="viewer", department_id=20)
    denied_user = SimpleNamespace(role="viewer", department_id=30)

    query_engine._ensure_datasource_access(ds, admin, {1, 2})
    query_engine._ensure_datasource_access(ds, allowed_user, {10, 20})

    with pytest.raises(ValueError, match="erişim yetkiniz"):
        query_engine._ensure_datasource_access(ds, denied_user, {30, 31})


def test_calculated_metric_sql_rejects_non_finite_constant_and_text_sum():
    registry = {
        "tutar": {"sql": '"base"."tutar"', "type": "number"},
        "ilce": {"sql": '"base"."ilce"', "type": "text"},
    }
    bad_const = CalculatedMetricSpec(
        label="Oran",
        left_column="tutar",
        left_agg="SUM",
        operator="div",
        right_type="constant",
        right_constant=float("inf"),
    )
    with pytest.raises(ValueError, match="sonlu"):
        query_engine._build_calculated_metric_sql(bad_const, registry)

    bad_text = CalculatedMetricSpec(
        label="Hatali",
        left_column="ilce",
        left_agg="SUM",
        operator="add",
        right_type="constant",
        right_constant=10,
    )
    with pytest.raises(ValueError, match="sayısal olmadığı için"):
        query_engine._build_calculated_metric_sql(bad_text, registry)


# ================= 3. JOIN KARDİNALİTE ANALİZİ & MALİYET KORUMASI =================

def test_analyze_join_cardinality_detects_nn_danger_and_caches(monkeypatch):
    ds = SimpleNamespace(id=42, department_id=None)
    connector = _FakeConnector(_sample_tables())
    fake_conn = _FakeConn(
        fetchrow_result={
            "left_total_rows": 100,
            "left_non_null_rows": 100,
            "left_distinct_keys": 20,
            "right_total_rows": 60,
            "right_non_null_rows": 60,
            "right_distinct_keys": 20,
            "matched_left_rows": 100,
            "matched_right_rows": 60,
            "inner_joined_rows": 300,
            "matched_distinct_keys": 20,
            "max_right_fanout": 4,
        },
        fetch_result=[],
    )

    store: dict[str, str] = {}
    fake_redis = SimpleNamespace(
        get=AsyncMock(side_effect=lambda k: store.get(k)),
        setex=AsyncMock(side_effect=lambda k, _ttl, v: store.__setitem__(k, v)),
    )

    connect_calls = 0

    async def _fake_connect(*args, **kwargs):
        nonlocal connect_calls
        connect_calls += 1
        return fake_conn

    monkeypatch.setattr(query_engine, "get_connector", lambda _ds: connector)
    monkeypatch.setattr(query_engine.asyncpg, "connect", _fake_connect)
    monkeypatch.setattr(query_engine, "redis_client", fake_redis)

    candidate = JoinSpec(
        schema_name="public",
        table_name="ilceler",
        join_type="LEFT",
        left_column="ilce_kod",
        right_column="kod",
    )

    first = asyncio.run(
        query_engine.analyze_join_cardinality(ds, "public", "harcamalar", candidate)
    )
    assert first["cardinality"] == "N:N"
    assert first["risk_level"] == "danger"
    assert first["has_fanout"] is True
    assert first["expansion_ratio"] == 3.0
    assert first["cached"] is False
    assert connect_calls == 1
    assert fake_conn.closed is True
    assert any("SET LOCAL statement_timeout" in sql for sql in fake_conn.executed_sql)

    # İkinci çağrı Redis önbelleğinden dönmeli, yeni DB bağlantısı açmamalı
    second = asyncio.run(
        query_engine.analyze_join_cardinality(ds, "public", "harcamalar", candidate)
    )
    assert second["cached"] is True
    assert second["risk_level"] == "danger"
    assert connect_calls == 1


def test_analyze_join_cardinality_rejects_exceeding_max_joins():
    ds = SimpleNamespace(id=1, department_id=None)
    existing = [
        JoinSpec(
            schema_name="public",
            table_name="ilceler",
            join_type="LEFT",
            left_column="ilce_kod",
            right_column="kod",
        )
        for _ in range(query_engine.MAX_JOINS)
    ]
    candidate = existing[0]

    with pytest.raises(ValueError, match=f"En fazla {query_engine.MAX_JOINS}"):
        asyncio.run(
            query_engine.analyze_join_cardinality(
                ds, "public", "harcamalar", candidate, existing_joins=existing
            )
        )


def test_analyze_join_cardinality_timeout_returns_clear_message(monkeypatch):
    ds = SimpleNamespace(id=99, department_id=None)
    connector = _FakeConnector(_sample_tables())
    fake_conn = _FakeConn(raise_on_fetch=TimeoutError("db timeout"))
    fake_redis = SimpleNamespace(get=AsyncMock(return_value=None), setex=AsyncMock())

    monkeypatch.setattr(query_engine, "get_connector", lambda _ds: connector)
    monkeypatch.setattr(query_engine.asyncpg, "connect", AsyncMock(return_value=fake_conn))
    monkeypatch.setattr(query_engine, "redis_client", fake_redis)

    candidate = JoinSpec(
        schema_name="public",
        table_name="ilceler",
        join_type="LEFT",
        left_column="ilce_kod",
        right_column="kod",
    )

    with pytest.raises(ValueError, match="zaman aşımına uğradı"):
        asyncio.run(
            query_engine.analyze_join_cardinality(ds, "public", "harcamalar", candidate)
        )
    assert fake_conn.closed is True


def test_execute_dynamic_query_timeout_returns_clear_message(monkeypatch):
    ds = SimpleNamespace(id=5, department_id=None)
    connector = _FakeConnector(_sample_tables())
    fake_conn = _FakeConn(raise_on_fetch=TimeoutError("query timeout"))
    fake_redis = SimpleNamespace(get=AsyncMock(return_value=None), setex=AsyncMock())

    monkeypatch.setattr(query_engine, "get_connector", lambda _ds: connector)
    monkeypatch.setattr(query_engine.asyncpg, "connect", AsyncMock(return_value=fake_conn))
    monkeypatch.setattr(query_engine, "redis_client", fake_redis)

    cfg = QueryConfig(
        schema_name="public",
        table_name="harcamalar",
        metric_column="tutar",
        aggregation="SUM",
        dimension_column="ilce_kod",
    )

    with pytest.raises(ValueError, match="zaman aşımına uğradı"):
        asyncio.run(query_engine.execute_dynamic_query(ds, cfg))
    assert fake_conn.closed is True