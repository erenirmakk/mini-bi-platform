import asyncio
import datetime as dt
import hashlib
import json
import re
import time
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Optional

import asyncpg

from app.connectors import get_connector
from app.database import redis_client
from app.models import DataSource, User
from app.report_schemas import CalculatedMetricSpec, FilterCondition, JoinSpec, QueryConfig

ALLOWED_AGGS = {"SUM", "COUNT", "AVG", "MIN", "MAX"}
ALLOWED_JOIN_TYPES = {"LEFT", "INNER", "RIGHT"}
ALLOWED_CALC_OPS = {"ratio_pct", "div", "sub", "add", "mul"}
ALLOWED_DATE_GRANULARITIES = {"day", "week", "month", "quarter", "year"}
ALLOWED_OPS = {
    "eq": "=",
    "neq": "!=",
    "gt": ">",
    "gte": ">=",
    "lt": "<",
    "lte": "<=",
}
CACHE_TTL_SECONDS = 300  # 5 dakika
JOIN_ANALYSIS_CACHE_TTL_SECONDS = 120  # 2 dakika
QUERY_TIMEOUT_SECONDS = 15.0
JOIN_ANALYSIS_TIMEOUT_SECONDS = 8.0
LOCK_TIMEOUT_MS = 3000
MAX_EXTRA_METRICS = 4
MAX_CALCULATED_METRICS = 4
MAX_JOINS = 3
MAX_SERIES_BUCKETS = 8

_RE_YEAR = re.compile(r"^(\d{4})$")
_RE_YEAR_MONTH = re.compile(r"^(\d{4})-(\d{2})$")
_RE_YEAR_QUARTER = re.compile(r"^(\d{4})-Q([1-4])$", re.IGNORECASE)
_RE_YEAR_WEEK = re.compile(r"^(\d{4})-W(\d{2})$", re.IGNORECASE)
_RE_ISO_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


def _quote_ident(name: str) -> str:
    """PostgreSQL tanımlayıcılarını (şema, tablo, sütun, alias) güvenli biçimde çift tırnak içine alır."""
    if not isinstance(name, str) or not name:
        raise ValueError("Geçersiz SQL tanımlayıcısı: boş değer kullanılamaz.")
    if "\x00" in name:
        raise ValueError("Geçersiz SQL tanımlayıcısı: NUL karakteri içeremez.")
    return '"' + name.replace('"', '""') + '"'


async def _apply_readonly_timeouts(conn: Any, timeout_seconds: float) -> None:
    """PostgreSQL sunucu tarafında işlem kapsamlı sorgu ve kilit zaman aşımı sınırlarını uygular."""
    if not hasattr(conn, "execute"):
        return
    timeout_ms = max(1000, int(timeout_seconds * 1000))
    await conn.execute(f"SET LOCAL statement_timeout = {timeout_ms}")
    await conn.execute(f"SET LOCAL lock_timeout = {LOCK_TIMEOUT_MS}")


def _to_decimal(val: Any, default: Decimal = Decimal("0")) -> Decimal:
    """Sayısal veya Decimal değerleri kayan nokta sapması olmadan Decimal'e dönüştürür."""
    if val is None:
        return default
    if isinstance(val, Decimal):
        return val if val.is_finite() else default
    if isinstance(val, bool):
        return Decimal(int(val))
    if isinstance(val, int):
        return Decimal(val)
    try:
        dec = Decimal(str(val).strip())
        return dec if dec.is_finite() else default
    except (InvalidOperation, ValueError, TypeError):
        return default


def _round_decimal(val: Decimal, places: int = 4) -> Decimal:
    quant = Decimal("1") if places <= 0 else Decimal(f"1e-{places}")
    return val.quantize(quant, rounding=ROUND_HALF_UP)


def _decimal_to_json_number(val: Decimal) -> int | float:
    if not val.is_finite():
        return 0
    normalized = val.normalize()
    if normalized == normalized.to_integral_value():
        return int(normalized)
    return float(val)


def _ensure_datasource_access(
    datasource: DataSource,
    user: Optional[User],
    allowed_department_ids: Optional[set[int]] = None,
) -> None:
    """Sorgu motoru seviyesinde son savunma hattı olarak veri kaynağı birim kapsamını doğrular."""
    if user is None or user.role == "admin" or datasource.department_id is None:
        return

    if allowed_department_ids is not None:
        if datasource.department_id not in allowed_department_ids:
            raise ValueError("Bu veri kaynağına erişim yetkiniz bulunmamaktadır (birim kapsamı dışı).")
        return

    if user.department_id != datasource.department_id:
        raise ValueError("Bu veri kaynağına erişim yetkiniz bulunmamaktadır (farklı birim kapsamı).")


def _coerce_param_value(raw_val: Any, normalized_type: str) -> Any:
    """Kullanıcıdan gelen filtre değerini asyncpg'nin beklediği Python veri tipine dönüştürür."""
    if raw_val is None:
        return None
    if normalized_type == "number":
        dec = Decimal(str(raw_val).strip())
        if not dec.is_finite():
            raise ValueError(f"Geçersiz sayısal filtre değeri: {raw_val}")
        if dec == dec.to_integral_value() and "." not in str(raw_val):
            return int(dec)
        return dec
    if normalized_type == "date":
        if isinstance(raw_val, (dt.date, dt.datetime)):
            return raw_val
        text_val = str(raw_val).strip()
        if "T" in text_val or " " in text_val:
            return dt.datetime.fromisoformat(text_val.replace("Z", "+00:00")).replace(tzinfo=None)
        return dt.date.fromisoformat(text_val[:10])
    if normalized_type == "boolean":
        if isinstance(raw_val, bool):
            return raw_val
        return str(raw_val).strip().lower() in ("true", "1", "evet", "yes")
    return str(raw_val)


def _serialize_row_value(val: Any) -> Any:
    """Decimal ve tarih nesnelerini hassasiyet kaybı olmadan JSON uyumlu değerlere çevirir."""
    if isinstance(val, Decimal):
        return _decimal_to_json_number(val)
    if isinstance(val, (dt.datetime, dt.date)):
        return val.isoformat()
    return val


def _parse_iso_date(raw_val: Any) -> Optional[dt.date]:
    if raw_val is None:
        return None
    if isinstance(raw_val, dt.datetime):
        return raw_val.date()
    if isinstance(raw_val, dt.date):
        return raw_val
    text_val = str(raw_val).strip()
    if not text_val:
        return None
    try:
        return dt.date.fromisoformat(text_val[:10])
    except ValueError:
        return None


def _build_date_dimension_expr(safe_col_sql: str, granularity: Optional[str]) -> str:
    """Tarih boyut sütunu için güvenli PostgreSQL DATE_TRUNC/TO_CHAR ifadesi üretir."""
    if granularity == "day":
        return f"TO_CHAR(DATE_TRUNC('day', {safe_col_sql}), 'YYYY-MM-DD')"
    if granularity == "week":
        return f"TO_CHAR(DATE_TRUNC('week', {safe_col_sql}), 'IYYY-\"W\"IW')"
    if granularity == "month":
        return f"TO_CHAR(DATE_TRUNC('month', {safe_col_sql}), 'YYYY-MM')"
    if granularity == "quarter":
        return f"TO_CHAR(DATE_TRUNC('quarter', {safe_col_sql}), 'YYYY-\"Q\"Q')"
    if granularity == "year":
        return f"TO_CHAR(DATE_TRUNC('year', {safe_col_sql}), 'YYYY')"
    return safe_col_sql


def _resolve_date_bucket_bounds(
    raw_val: Any,
    granularity: Optional[str] = None,
) -> Optional[tuple[dt.date, dt.date]]:
    """
    Granülarite kovasını (YYYY, YYYY-Q#, YYYY-MM, YYYY-W##, YYYY-MM-DD)
    [start_date, end_exclusive_date) tarih aralığına çevirir.
    """
    if raw_val is None:
        return None
    text = str(raw_val).strip()
    if not text:
        return None

    try:
        m_day = _RE_ISO_DATE.match(text)
        if m_day and granularity in (None, "day"):
            start = dt.date(int(m_day.group(1)), int(m_day.group(2)), int(m_day.group(3)))
            return start, start + dt.timedelta(days=1)

        m_week = _RE_YEAR_WEEK.match(text)
        if m_week and granularity in (None, "week"):
            start = dt.date.fromisocalendar(int(m_week.group(1)), int(m_week.group(2)), 1)
            return start, start + dt.timedelta(days=7)

        m_month = _RE_YEAR_MONTH.match(text)
        if m_month and granularity in (None, "month"):
            year, month = int(m_month.group(1)), int(m_month.group(2))
            start = dt.date(year, month, 1)
            end_excl = dt.date(year + (1 if month == 12 else 0), 1 if month == 12 else month + 1, 1)
            return start, end_excl

        m_quarter = _RE_YEAR_QUARTER.match(text)
        if m_quarter and granularity in (None, "quarter"):
            year, quarter = int(m_quarter.group(1)), int(m_quarter.group(2))
            start_month = (quarter - 1) * 3 + 1
            start = dt.date(year, start_month, 1)
            end_excl = (
                dt.date(year + 1, 1, 1)
                if quarter == 4
                else dt.date(year, start_month + 3, 1)
            )
            return start, end_excl

        m_year = _RE_YEAR.match(text)
        if m_year and granularity in (None, "year"):
            year = int(m_year.group(1))
            return dt.date(year, 1, 1), dt.date(year + 1, 1, 1)
    except ValueError:
        return None

    return None


def _ensure_table_allowed(
    table_name: str,
    restricted_tables: Optional[set[str] | list[str]],
    restricted_tbl: Optional[str],
) -> None:
    if restricted_tables is not None:
        if table_name not in restricted_tables:
            raise ValueError("Bu veri kaynağı yalnızca kendi tablolarını sorgulayabilir.")
    elif restricted_tbl and table_name != restricted_tbl:
        raise ValueError("Bu veri kaynağı yalnızca kendi tablosunu sorgulayabilir.")


def _build_from_and_registry(
    config: QueryConfig,
    discovered_tables: list[dict[str, Any]],
    target_info: dict[str, Any],
) -> tuple[str, dict[str, dict[str, Any]], list[dict[str, Any]]]:
    """
    Ana tablo ve tanımlı JOIN'leri şema keşfi üzerinden doğrular.
    Dönüş:
      - from_sql: FROM "schema"."table" AS "base" LEFT JOIN ...
      - col_registry: {"col": {"sql": '"base"."col"', "type": ..., "alias": "base", "name": ...},
                       "j1.col": {"sql": '"j1"."col"', "type": ..., "alias": "j1", "name": ...}}
      - drilldown_columns: Drill-down çıktısında gösterilecek sütun tanımları listesi
    """
    restricted_tables = target_info.get("restricted_tables")
    restricted_tbl = target_info.get("restricted_table")

    table_lookup = {
        (t["schema_name"], t["table_name"]): t
        for t in discovered_tables
    }

    base_meta = table_lookup.get((config.schema_name, config.table_name))
    if not base_meta:
        raise ValueError(f"Tablo bulunamadı veya erişim izni yok: {config.schema_name}.{config.table_name}")
    _ensure_table_allowed(config.table_name, restricted_tables, restricted_tbl)

    col_registry: dict[str, dict[str, Any]] = {}
    drilldown_columns: list[dict[str, Any]] = []
    base_alias_sql = _quote_ident("base")

    for c in base_meta["columns"]:
        col_sql = f"{base_alias_sql}.{_quote_ident(c['name'])}"
        entry = {
            "sql": col_sql,
            "type": c["normalized_type"],
            "alias": "base",
            "name": c["name"],
            "ref": c["name"],
        }
        col_registry[c["name"]] = entry
        col_registry[f"base.{c['name']}"] = entry
        drilldown_columns.append(
            {
                "sql": entry["sql"],
                "output_name": c["name"],
                "normalized_type": c["normalized_type"],
            }
        )

    from_parts: list[str] = [
        f"FROM {_quote_ident(config.schema_name)}.{_quote_ident(config.table_name)} AS {base_alias_sql}"
    ]

    joins_list = (config.joins or [])[:MAX_JOINS]
    for idx, jspec in enumerate(joins_list, start=1):
        j_type = (jspec.join_type or "LEFT").upper()
        if j_type not in ALLOWED_JOIN_TYPES:
            raise ValueError(f"Geçersiz birleştirme (JOIN) türü: {jspec.join_type}")

        j_meta = table_lookup.get((jspec.schema_name, jspec.table_name))
        if not j_meta:
            raise ValueError(
                f"Birleştirilecek tablo bulunamadı veya erişim izni yok: {jspec.schema_name}.{jspec.table_name}"
            )
        _ensure_table_allowed(jspec.table_name, restricted_tables, restricted_tbl)

        j_alias = f"j{idx}"
        j_alias_sql = _quote_ident(j_alias)

        left_entry = col_registry.get(jspec.left_column)
        if not left_entry:
            raise ValueError(f"Geçersiz sol birleştirme (JOIN) sütunu: {jspec.left_column}")

        right_col_meta = next((c for c in j_meta["columns"] if c["name"] == jspec.right_column), None)
        if not right_col_meta:
            raise ValueError(
                f"Birleştirilecek '{jspec.table_name}' tablosunda '{jspec.right_column}' sütunu bulunamadı."
            )

        right_sql = f"{j_alias_sql}.{_quote_ident(jspec.right_column)}"
        if left_entry["type"] == right_col_meta["normalized_type"]:
            on_expr = f"{left_entry['sql']} = {right_sql}"
        else:
            on_expr = f"CAST({left_entry['sql']} AS TEXT) = CAST({right_sql} AS TEXT)"

        from_parts.append(
            f"{j_type} JOIN {_quote_ident(jspec.schema_name)}.{_quote_ident(jspec.table_name)} "
            f"AS {j_alias_sql} ON {on_expr}"
        )

        # Bağlı tablo sütunlarını j1.col_name biçiminde kaydet
        for c in j_meta["columns"]:
            ref_key = f"{j_alias}.{c['name']}"
            entry = {
                "sql": f"{j_alias_sql}.{_quote_ident(c['name'])}",
                "type": c["normalized_type"],
                "alias": j_alias,
                "name": c["name"],
                "ref": ref_key,
            }
            col_registry[ref_key] = entry
            drilldown_columns.append(
                {
                    "sql": entry["sql"],
                    "output_name": f"{j_alias}__{c['name']}",
                    "normalized_type": c["normalized_type"],
                }
            )

    return " ".join(from_parts), col_registry, drilldown_columns


def _resolve_col(col_ref: str, col_registry: dict[str, dict[str, Any]], label: str = "sütun") -> dict[str, Any]:
    entry = col_registry.get(col_ref)
    if not entry:
        raise ValueError(f"Geçersiz {label}: {col_ref}")
    return entry


def _build_agg_sql(col_ref: str, agg: str, col_registry: dict[str, dict[str, Any]]) -> str:
    if agg not in ALLOWED_AGGS:
        raise ValueError(f"Geçersiz toplama fonksiyonu: {agg}")
    entry = _resolve_col(col_ref, col_registry, label="ölçü sütunu")
    if agg != "COUNT" and entry["type"] != "number":
        raise ValueError(f"'{col_ref}' sayısal olmadığı için {agg} uygulanamaz.")
    if agg in ("SUM", "AVG"):
        return f"{agg}(CAST({entry['sql']} AS NUMERIC))"
    return f"{agg}({entry['sql']})"


def _build_calculated_metric_sql(
    spec: CalculatedMetricSpec,
    col_registry: dict[str, dict[str, Any]],
) -> str:
    """Toplulaştırılmış alanlar üzerinde finansal hassasiyetli (NUMERIC) hesaplanmış metrik SQL ifadesi üretir."""
    if spec.operator not in ALLOWED_CALC_OPS:
        raise ValueError(f"Geçersiz hesaplama operatörü: {spec.operator}")

    left_agg_sql = _build_agg_sql(spec.left_column, spec.left_agg, col_registry)
    left_expr = f"CAST({left_agg_sql} AS NUMERIC)"

    if spec.right_type == "constant":
        if spec.right_constant is None:
            raise ValueError(f"'{spec.label}' formülü için geçerli bir sabit sayı girilmelidir.")
        try:
            dec_const = Decimal(str(spec.right_constant).strip())
        except (InvalidOperation, ValueError, TypeError) as exc:
            raise ValueError(f"'{spec.label}' formülü için geçerli bir sabit sayı girilmelidir.") from exc
        if not dec_const.is_finite():
            raise ValueError(f"'{spec.label}' formülü için sonlu bir sabit sayı girilmelidir.")
        right_expr = f"CAST('{dec_const}' AS NUMERIC)"
    else:
        if not spec.right_column:
            raise ValueError(f"'{spec.label}' formülü için sağ taraf sütunu seçilmelidir.")
        right_agg_sql = _build_agg_sql(spec.right_column, spec.right_agg, col_registry)
        right_expr = f"CAST({right_agg_sql} AS NUMERIC)"

    if spec.operator == "ratio_pct":
        return f"ROUND((({left_expr}) / NULLIF(({right_expr}), 0)) * CAST(100 AS NUMERIC), 2)"
    if spec.operator == "div":
        return f"ROUND(({left_expr}) / NULLIF(({right_expr}), 0), 4)"
    if spec.operator == "sub":
        return f"ROUND(({left_expr}) - ({right_expr}), 4)"
    if spec.operator == "add":
        return f"ROUND(({left_expr}) + ({right_expr}), 4)"
    return f"ROUND(({left_expr}) * ({right_expr}), 4)"


def build_join_analysis_cache_key(
    datasource_id: int,
    schema_name: str,
    table_name: str,
    candidate_join: JoinSpec,
    existing_joins: Optional[list[JoinSpec]] = None,
    department_id: Optional[int] = None,
    user_role: Optional[str] = None,
    allowed_department_ids: Optional[set[int]] = None,
    datasource_department_id: Optional[int] = None,
) -> str:
    dept_segment = f"dept_{department_id}" if department_id is not None else "dept_global"
    role_segment = (user_role or "anonymous").strip().lower()
    scope_list = sorted(allowed_department_ids) if allowed_department_ids is not None else None
    payload = {
        "schema_name": schema_name,
        "table_name": table_name,
        "existing_joins": [j.model_dump() for j in (existing_joins or [])],
        "candidate_join": candidate_join.model_dump(),
        "department_id": department_id,
        "datasource_department_id": datasource_department_id,
        "allowed_department_ids": scope_list,
        "user_role": role_segment,
    }
    canonical = json.dumps(payload, sort_keys=True, default=str)
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return f"join_analysis:ds_{datasource_id}:{dept_segment}:role_{role_segment}:{digest}"


async def analyze_join_cardinality(
    datasource: DataSource,
    schema_name: str,
    table_name: str,
    candidate_join: JoinSpec,
    existing_joins: Optional[list[JoinSpec]] = None,
    user: Optional[User] = None,
    allowed_department_ids: Optional[set[int]] = None,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """
    Aday bir JOIN bağlantısının kardinalite (1:1, N:1, 1:N, N:N), eşleşme oranı
    ve satır çoğalma (fan-out) etkisini tabloyu fiziksel olarak patlatmadan hesaplar.
    """
    _ensure_datasource_access(datasource, user, allowed_department_ids)

    j_type = (candidate_join.join_type or "LEFT").upper()
    if j_type not in ALLOWED_JOIN_TYPES:
        raise ValueError(f"Geçersiz birleştirme (JOIN) türü: {candidate_join.join_type}")

    active_joins = list(existing_joins or [])
    if len(active_joins) >= MAX_JOINS:
        raise ValueError(f"En fazla {MAX_JOINS} tablo birleştirilebilir.")

    cache_key = build_join_analysis_cache_key(
        datasource_id=datasource.id,
        schema_name=schema_name,
        table_name=table_name,
        candidate_join=candidate_join,
        existing_joins=active_joins,
        department_id=user.department_id if user is not None else None,
        user_role=user.role if user is not None else None,
        allowed_department_ids=allowed_department_ids,
        datasource_department_id=datasource.department_id,
    )

    if not force_refresh:
        try:
            cached_raw = await redis_client.get(cache_key)
            if cached_raw:
                cached_result = json.loads(cached_raw)
                cached_result["cached"] = True
                return cached_result
        except Exception:
            pass

    connector = get_connector(datasource)
    target_info = connector.get_query_target()
    discovered_tables = await connector.discover_schema()

    restricted_tables = target_info.get("restricted_tables")
    restricted_tbl = target_info.get("restricted_table")
    table_lookup = {(t["schema_name"], t["table_name"]): t for t in discovered_tables}

    right_meta = table_lookup.get((candidate_join.schema_name, candidate_join.table_name))
    if not right_meta:
        raise ValueError(
            f"Birleştirilecek tablo bulunamadı veya erişim izni yok: "
            f"{candidate_join.schema_name}.{candidate_join.table_name}"
        )
    _ensure_table_allowed(candidate_join.table_name, restricted_tables, restricted_tbl)

    right_col_meta = next(
        (c for c in right_meta["columns"] if c["name"] == candidate_join.right_column),
        None,
    )
    if not right_col_meta:
        raise ValueError(
            f"'{candidate_join.table_name}' tablosunda '{candidate_join.right_column}' sütunu bulunamadı."
        )

    base_meta = table_lookup.get((schema_name, table_name))
    if not base_meta or not base_meta["columns"]:
        raise ValueError(f"Ana tablo bulunamadı veya sütun içermiyor: {schema_name}.{table_name}")
    dummy_metric = base_meta["columns"][0]["name"]

    helper_cfg = QueryConfig(
        schema_name=schema_name,
        table_name=table_name,
        metric_column=dummy_metric,
        aggregation="COUNT",
        joins=active_joins,
    )
    existing_from_sql, col_registry, _ = _build_from_and_registry(
        helper_cfg, discovered_tables, target_info
    )

    left_entry = col_registry.get(candidate_join.left_column)
    if not left_entry:
        raise ValueError(f"Geçersiz sol birleştirme sütunu: {candidate_join.left_column}")

    same_type = left_entry["type"] == right_col_meta["normalized_type"]
    left_key_expr = left_entry["sql"] if same_type else f"CAST({left_entry['sql']} AS TEXT)"
    right_col_sql = _quote_ident(candidate_join.right_column)
    right_key_expr = right_col_sql if same_type else f"CAST({right_col_sql} AS TEXT)"

    right_table_sql = (
        f"{_quote_ident(candidate_join.schema_name)}.{_quote_ident(candidate_join.table_name)}"
    )

    stats_sql = f"""
    WITH left_src AS (
        SELECT {left_key_expr} AS k
        {existing_from_sql}
    ),
    left_agg AS (
        SELECT k, COUNT(*)::BIGINT AS cnt
        FROM left_src
        WHERE k IS NOT NULL
        GROUP BY k
    ),
    left_totals AS (
        SELECT
            COUNT(*)::BIGINT AS total_rows,
            COUNT(k)::BIGINT AS non_null_rows
        FROM left_src
    ),
    right_src AS (
        SELECT {right_key_expr} AS k
        FROM {right_table_sql}
    ),
    right_agg AS (
        SELECT k, COUNT(*)::BIGINT AS cnt
        FROM right_src
        WHERE k IS NOT NULL
        GROUP BY k
    ),
    right_totals AS (
        SELECT
            COUNT(*)::BIGINT AS total_rows,
            COUNT(k)::BIGINT AS non_null_rows
        FROM right_src
    ),
    matched_agg AS (
        SELECT
            COALESCE(SUM(l.cnt), 0)::BIGINT AS matched_left_rows,
            COALESCE(SUM(r.cnt), 0)::BIGINT AS matched_right_rows,
            COALESCE(SUM(l.cnt::NUMERIC * r.cnt::NUMERIC), 0) AS inner_joined_rows,
            COUNT(*)::BIGINT AS matched_distinct_keys,
            COALESCE(MAX(r.cnt), 0)::BIGINT AS max_right_fanout
        FROM left_agg l
        INNER JOIN right_agg r ON l.k = r.k
    )
    SELECT
        lt.total_rows AS left_total_rows,
        lt.non_null_rows AS left_non_null_rows,
        (SELECT COUNT(*)::BIGINT FROM left_agg) AS left_distinct_keys,
        rt.total_rows AS right_total_rows,
        rt.non_null_rows AS right_non_null_rows,
        (SELECT COUNT(*)::BIGINT FROM right_agg) AS right_distinct_keys,
        ma.matched_left_rows,
        ma.matched_right_rows,
        ma.inner_joined_rows,
        ma.matched_distinct_keys,
        ma.max_right_fanout
    FROM left_totals lt
    CROSS JOIN right_totals rt
    CROSS JOIN matched_agg ma
    """

    r_alias_col = (
        f"r.{right_col_sql}"
        if same_type
        else f"CAST(r.{right_col_sql} AS TEXT)"
    )
    unmatched_sql = f"""
    SELECT DISTINCT CAST({left_entry['sql']} AS TEXT) AS sample_val
    {existing_from_sql}
    WHERE {left_entry['sql']} IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM {right_table_sql} r
          WHERE {r_alias_col} = {left_key_expr}
      )
    LIMIT 5
    """

    conn = await asyncpg.connect(dsn=target_info["dsn"], timeout=8)
    try:
        async with conn.transaction(readonly=True):
            await _apply_readonly_timeouts(conn, JOIN_ANALYSIS_TIMEOUT_SECONDS)
            row = await conn.fetchrow(stats_sql, timeout=JOIN_ANALYSIS_TIMEOUT_SECONDS)
            left_total = int(row["left_total_rows"] or 0)
            left_non_null = int(row["left_non_null_rows"] or 0)
            left_distinct = int(row["left_distinct_keys"] or 0)

            right_total = int(row["right_total_rows"] or 0)
            right_non_null = int(row["right_non_null_rows"] or 0)
            right_distinct = int(row["right_distinct_keys"] or 0)

            matched_left = int(row["matched_left_rows"] or 0)
            matched_right = int(row["matched_right_rows"] or 0)
            inner_rows = int(row["inner_joined_rows"] or 0)
            matched_keys = int(row["matched_distinct_keys"] or 0)
            max_right_fanout = int(row["max_right_fanout"] or 0)

            sample_unmatched: list[str] = []
            if left_non_null > matched_left and right_total > 0:
                unmatched_recs = await conn.fetch(
                    unmatched_sql, timeout=JOIN_ANALYSIS_TIMEOUT_SECONDS
                )
                sample_unmatched = [
                    str(r["sample_val"]) for r in unmatched_recs if r["sample_val"] is not None
                ]
    except (TimeoutError, asyncio.TimeoutError, asyncpg.QueryCanceledError) as exc:
        raise ValueError(
            f"JOIN kardinalite analizi zaman aşımına uğradı ({int(JOIN_ANALYSIS_TIMEOUT_SECONDS)} sn). "
            "Tablolar çok büyük olabilir; eşleştirme sütunlarını kontrol edip tekrar deneyin."
        ) from exc
    finally:
        await conn.close()

    if j_type == "INNER":
        estimated_rows = inner_rows
    elif j_type == "RIGHT":
        estimated_rows = inner_rows + max(0, right_total - matched_right)
    else:
        estimated_rows = inner_rows + max(0, left_total - matched_left)

    left_is_unique = left_non_null > 0 and left_distinct == left_non_null
    right_is_unique = right_non_null > 0 and right_distinct == right_non_null

    if left_total == 0 or right_total == 0:
        cardinality = "EMPTY"
    elif left_is_unique and right_is_unique:
        cardinality = "1:1"
    elif (not left_is_unique) and right_is_unique:
        cardinality = "N:1"
    elif left_is_unique and (not right_is_unique):
        cardinality = "1:N"
    else:
        cardinality = "N:N"

    left_match_rate = round((matched_left / left_total) * 100, 1) if left_total > 0 else 0.0
    right_match_rate = round((matched_right / right_total) * 100, 1) if right_total > 0 else 0.0

    # Eşleşen her sol satırın ortalama kaç satıra çoğaldığı (1.00 = çoğalma yok)
    expansion_ratio = round(inner_rows / matched_left, 2) if matched_left > 0 else 1.0
    # Ana tabloya kıyasla net satır değişimi
    net_row_ratio = round(estimated_rows / left_total, 2) if left_total > 0 else 0.0

    has_fanout = expansion_ratio > 1.0 or max_right_fanout > 1

    if left_total == 0 or right_total == 0:
        risk_level = "warning"
        risk_title = "Tablolardan biri boş"
        risk_message = "Birleştirilecek tablolardan birinde kayıt bulunmuyor; sonuç kümesi eksik kalabilir."
    elif matched_keys == 0:
        risk_level = "danger"
        risk_title = "Hiç eşleşen anahtar bulunamadı (%0)"
        risk_message = (
            "Seçilen sütunlarda ortak değer yok. Büyük/küçük harf, baştaki/sondaki boşluklar "
            "veya farklı kod formatları nedeniyle eşleşme sağlanamıyor."
        )
    elif cardinality == "N:N" or expansion_ratio >= 1.5:
        risk_level = "danger"
        risk_title = f"Yüksek Satır Çoğalması ({cardinality} • {expansion_ratio}x)"
        risk_message = (
            f"Bağlanan tabloda aynı anahtar en fazla {max_right_fanout} kez tekrarlanıyor. "
            f"Eşleşen satırlar ortalama {expansion_ratio} katına çıkacağı için Toplam (SUM) ve "
            "Kayıt Sayısı (COUNT) ölçüleri olduğundan yüksek hesaplanacaktır."
        )
    elif has_fanout or cardinality == "1:N":
        risk_level = "warning"
        risk_title = f"Kısmi Satır Çoğalması ({cardinality} • {expansion_ratio}x)"
        risk_message = (
            f"Sağ tabloda birden fazla satırla eşleşen anahtarlar var (maks. {max_right_fanout} tekrar). "
            "Toplam (SUM) yerine Ortalama (AVG) kullanmanız veya sağ tabloyu tekilleştirmeniz önerilir."
        )
    elif left_match_rate < 50.0:
        risk_level = "warning"
        risk_title = f"Düşük Eşleşme Oranı (%{left_match_rate})"
        risk_message = (
            f"Ana tablodaki {left_total:,} satırın yalnızca {matched_left:,} adedi sağ tabloda karşılık buldu. "
            + (
                "INNER JOIN seçili olduğu için eşleşmeyen kayıtlar rapordan elenecek."
                if j_type == "INNER"
                else "LEFT JOIN seçili olduğu için eşleşmeyen satırlarda sağ tablo alanları boş (NULL) görünecek."
            )
        )
    else:
        risk_level = "safe"
        risk_title = f"Güvenli İlişki ({cardinality} • %{left_match_rate} Eşleşme)"
        risk_message = (
            "Bağlanan tabloda anahtar değerler benzersiz; satır çoğalması (fan-out) olmadan "
            "Toplam (SUM), Ortalama (AVG) ve Kayıt Sayısı (COUNT) güvenle hesaplanabilir."
        )

    analysis_payload = {
        "join_type": j_type,
        "cardinality": cardinality,
        "risk_level": risk_level,
        "risk_title": risk_title,
        "risk_message": risk_message,
        "has_fanout": has_fanout,
        "left_total_rows": left_total,
        "left_non_null_rows": left_non_null,
        "left_distinct_keys": left_distinct,
        "left_is_unique": left_is_unique,
        "right_total_rows": right_total,
        "right_non_null_rows": right_non_null,
        "right_distinct_keys": right_distinct,
        "right_is_unique": right_is_unique,
        "matched_left_rows": matched_left,
        "matched_right_rows": matched_right,
        "matched_distinct_keys": matched_keys,
        "left_match_rate_pct": left_match_rate,
        "right_match_rate_pct": right_match_rate,
        "estimated_output_rows": estimated_rows,
        "expansion_ratio": expansion_ratio,
        "net_row_ratio": net_row_ratio,
        "max_right_fanout": max_right_fanout,
        "sample_unmatched_keys": sample_unmatched,
        "cached": False,
    }

    try:
        await redis_client.setex(
            cache_key,
            JOIN_ANALYSIS_CACHE_TTL_SECONDS,
            json.dumps(analysis_payload, default=str),
        )
    except Exception:
        pass

    return analysis_payload


def _normalize_cross_filters(
    cross_filters: Optional[list[dict[str, Any]]],
) -> list[dict[str, Any]]:
    """Çapraz filtre listesini önbellek ve sorgu için deterministik (column, value) biçimine indirger."""
    if not cross_filters:
        return []
    normalized: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for item in cross_filters:
        if not isinstance(item, dict):
            continue
        col = str(item.get("column") or "").strip()
        val = item.get("value")
        if not col or val is None or (isinstance(val, str) and val.strip() == ""):
            continue
        key = (col, str(val))
        if key in seen:
            continue
        seen.add(key)
        normalized.append({"column": col, "value": val})
    normalized.sort(key=lambda x: (x["column"], str(x["value"])))
    return normalized


def _strip_column_prefix(col_name: str) -> str:
    """Tablo/JOIN önekini (ör. j1.ilce, base.ilce veya j1__ilce) temizleyerek sade sütun adını döndürür."""
    raw = str(col_name or "").strip()
    if "." in raw:
        _, tail = raw.split(".", 1)
        if tail.strip():
            return tail.strip()
    m_dunder = re.match(r"^(?:base|j\d+)__(.+)$", raw)
    if m_dunder and m_dunder.group(1).strip():
        return m_dunder.group(1).strip()
    return raw


def _same_column_ref(col_a: Optional[str], col_b: Optional[str]) -> bool:
    """İki sütun referansının (önekli veya öneksiz) aynı sütuna işaret edip etmediğini kontrol eder."""
    if not col_a or not col_b:
        return False
    if col_a == col_b:
        return True
    return _strip_column_prefix(col_a) == _strip_column_prefix(col_b)


def _find_registry_entry(
    col: str,
    col_registry: dict[str, dict[str, Any]],
) -> Optional[dict[str, Any]]:
    """Doğrudan eşleşme bulunamazsa önek temizleme veya base./j1..jN JOIN öneki yedekleriyle eşleştirir."""
    if col in col_registry:
        return col_registry[col]
    stripped = _strip_column_prefix(col)
    if stripped in col_registry:
        return col_registry[stripped]
    candidates = [f"base.{stripped}"] + [f"j{i}.{stripped}" for i in range(1, MAX_JOINS + 1)]
    for candidate in candidates:
        if candidate in col_registry:
            return col_registry[candidate]
    return None


def _resolve_applicable_cross_filters(
    cross_filters: Optional[list[dict[str, Any]]],
    col_registry: dict[str, dict[str, Any]],
) -> tuple[list[FilterCondition], list[dict[str, Any]]]:
    """Sorgulanan tabloda (veya JOIN tablolarında) var olan, veri tipi uyumlu çapraz filtreleri ayıklar."""
    conditions: list[FilterCondition] = []
    applied_meta: list[dict[str, Any]] = []

    for cf in _normalize_cross_filters(cross_filters):
        col = cf["column"]
        val = cf["value"]
        entry = _find_registry_entry(col, col_registry)
        if not entry:
            continue

        resolved_col_key = entry.get("ref") or col
        if entry["type"] == "date":
            bounds = _resolve_date_bucket_bounds(val)
            if bounds is not None:
                start_d, end_excl_d = bounds
                conditions.append(FilterCondition(column=resolved_col_key, operator="gte", value=start_d.isoformat()))
                conditions.append(FilterCondition(column=resolved_col_key, operator="lt", value=end_excl_d.isoformat()))
                applied_meta.append({"column": col, "value": val})
                continue

        try:
            _coerce_param_value(val, entry["type"])
        except (ValueError, TypeError, InvalidOperation):
            continue
        conditions.append(FilterCondition(column=resolved_col_key, operator="eq", value=val))
        applied_meta.append({"column": col, "value": val})

    return conditions, applied_meta


def _build_where_clause(
    filters: list[FilterCondition],
    col_registry: dict[str, dict[str, Any]],
) -> tuple[str, list[Any]]:
    where_clauses: list[str] = []
    params: list[Any] = []

    for flt in filters:
        entry = col_registry.get(flt.column)
        if not entry:
            raise ValueError(f"Geçersiz filtre sütunu: {flt.column}")
        col_type = entry["type"]
        safe_col = entry["sql"]

        if flt.operator == "between":
            if flt.value is None or flt.value_end is None:
                raise ValueError("Aralık (between) filtresi için iki değer gereklidir.")
            p1 = _coerce_param_value(flt.value, col_type)
            p2 = _coerce_param_value(flt.value_end, col_type)
            params.extend([p1, p2])
            where_clauses.append(f"{safe_col} BETWEEN ${len(params) - 1} AND ${len(params)}")
        else:
            if flt.operator not in ALLOWED_OPS:
                raise ValueError(f"Geçersiz filtre operatörü: {flt.operator}")
            p1 = _coerce_param_value(flt.value, col_type)
            params.append(p1)
            where_clauses.append(f"{safe_col} {ALLOWED_OPS[flt.operator]} ${len(params)}")

    where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""
    return where_sql, params


def _resolve_previous_period_filters(
    config: QueryConfig,
    global_date_from: Optional[str],
    global_date_to: Optional[str],
    extra_cross_filters: Optional[list[FilterCondition]] = None,
) -> tuple[Optional[list[FilterCondition]], Optional[str], Optional[str]]:
    if not config.date_column:
        return None, None, "Kıyaslama için raporda tarih sütunu tanımlanmalıdır."

    base_filters = list(config.filters)
    if extra_cross_filters:
        base_filters.extend(
            cf for cf in extra_cross_filters if not _same_column_ref(cf.column, config.date_column)
        )

    d_start: Optional[dt.date] = None
    d_end: Optional[dt.date] = None

    if global_date_from or global_date_to:
        d_start = _parse_iso_date(global_date_from)
        d_end = _parse_iso_date(global_date_to) or dt.date.today()
        if not d_start:
            return None, None, "Önceki dönem hesabı için başlangıç tarihi gereklidir."
    else:
        between_idx = next(
            (
                idx
                for idx, f in enumerate(base_filters)
                if f.column == config.date_column and f.operator == "between"
            ),
            None,
        )
        if between_idx is None:
            return None, None, "Panelden tarih aralığı seçildiğinde önceki dönemle kıyaslanır."
        target_flt = base_filters.pop(between_idx)
        d_start = _parse_iso_date(target_flt.value)
        d_end = _parse_iso_date(target_flt.value_end)
        if not d_start or not d_end:
            return None, None, "Tarih filtresi geçerli ISO tarih formatında olmalıdır."

    if d_end < d_start:
        return None, None, "Geçersiz tarih aralığı."

    span_days = (d_end - d_start).days + 1
    prev_end = d_start - dt.timedelta(days=1)
    prev_start = prev_end - dt.timedelta(days=span_days - 1)

    prev_filters = base_filters + [
        FilterCondition(
            column=config.date_column,
            operator="between",
            value=prev_start.isoformat(),
            value_end=prev_end.isoformat(),
        )
    ]
    label = f"{prev_start.strftime('%d.%m.%Y')} - {prev_end.strftime('%d.%m.%Y')}"
    return prev_filters, label, None


def _pivot_series_records(
    raw_rows: list[dict[str, Any]],
    config: QueryConfig,
    safe_limit: int,
    is_calculated_primary: bool = False,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    (dimension_value, series_value, metric_value) üçlülerini Decimal hassasiyetini
    koruyarak Recharts uyumlu geniş satırlara dönüştürür.
    """
    if not raw_rows:
        return [], []

    series_totals: dict[str, Decimal] = {}
    dim_buckets: dict[Any, dict[str, Decimal]] = {}

    for rec in raw_rows:
        dv = rec.get("dimension_value")
        sv_raw = rec.get("series_value")
        sv = "Belirtilmemiş" if sv_raw is None or str(sv_raw).strip() == "" else str(sv_raw)
        mv = _to_decimal(rec.get("metric_value"), Decimal("0"))

        series_totals[sv] = series_totals.get(sv, Decimal("0")) + mv
        bucket = dim_buckets.setdefault(dv, {})
        bucket[sv] = mv

    sorted_series = sorted(series_totals.keys(), key=lambda k: series_totals[k], reverse=True)
    can_collapse_other = (not is_calculated_primary) and config.aggregation in ("SUM", "COUNT")
    has_other = len(sorted_series) > MAX_SERIES_BUCKETS and can_collapse_other

    if has_other:
        top_series = sorted_series[: MAX_SERIES_BUCKETS - 1]
        other_set = set(sorted_series[MAX_SERIES_BUCKETS - 1 :])
        other_label = f"Diğer ({len(other_set)})"
        final_series_labels = top_series + [other_label]
    else:
        top_series = sorted_series[:MAX_SERIES_BUCKETS]
        other_set = set()
        other_label = ""
        final_series_labels = top_series

    dim_totals: dict[Any, Decimal] = {}
    normalized_buckets: dict[Any, dict[str, Decimal]] = {}

    for dv, bucket in dim_buckets.items():
        clean_b: dict[str, Decimal] = {}
        active_vals: list[Decimal] = []

        for s_lbl in top_series:
            if s_lbl in bucket:
                clean_b[s_lbl] = _round_decimal(bucket[s_lbl], 4)
                active_vals.append(bucket[s_lbl])

        if has_other:
            other_sum = sum((bucket[k] for k in other_set if k in bucket), Decimal("0"))
            if other_sum != Decimal("0"):
                clean_b[other_label] = _round_decimal(other_sum, 4)
                active_vals.append(other_sum)

        if not active_vals:
            dim_totals[dv] = Decimal("0")
        elif is_calculated_primary or config.aggregation == "AVG":
            dim_totals[dv] = sum(active_vals, Decimal("0")) / Decimal(len(active_vals))
        elif config.aggregation == "MIN":
            dim_totals[dv] = min(active_vals)
        elif config.aggregation == "MAX":
            dim_totals[dv] = max(active_vals)
        else:
            dim_totals[dv] = sum(active_vals, Decimal("0"))

        normalized_buckets[dv] = clean_b

    dim_keys = list(normalized_buckets.keys())
    reverse_dir = config.sort_dir != "ASC"

    if config.sort_by == "dimension":
        non_null_keys = [d for d in dim_keys if d is not None]
        all_numeric = bool(non_null_keys) and all(
            isinstance(d, (int, float, Decimal)) and not isinstance(d, bool) for d in non_null_keys
        )
        if all_numeric:
            dim_keys.sort(key=lambda d: (d is None, d if d is not None else 0), reverse=reverse_dir)
        else:
            dim_keys.sort(
                key=lambda d: (d is None, str(d) if d is not None else ""),
                reverse=reverse_dir,
            )
    else:
        dim_keys.sort(key=lambda d: dim_totals.get(d, Decimal("0")), reverse=reverse_dir)

    dim_keys = dim_keys[:safe_limit]

    pivoted_rows: list[dict[str, Any]] = []
    for dv in dim_keys:
        bucket = normalized_buckets[dv]
        total_dec = _round_decimal(dim_totals.get(dv, Decimal("0")), 4)
        row: dict[str, Any] = {
            "dimension_value": dv,
            "metric_value": _decimal_to_json_number(total_dec),
        }
        for idx, s_lbl in enumerate(final_series_labels):
            cell_dec = bucket.get(s_lbl, Decimal("0"))
            row[f"s_{idx}"] = _decimal_to_json_number(cell_dec)
        pivoted_rows.append(row)

    series_meta = [
        {
            "key": f"s_{idx}",
            "label": s_lbl,
            "is_dimension_series": True,
        }
        for idx, s_lbl in enumerate(final_series_labels)
    ]
    return pivoted_rows, series_meta


def build_cache_key(
    datasource_id: int,
    config: QueryConfig,
    global_date_from: Optional[str] = None,
    global_date_to: Optional[str] = None,
    department_id: Optional[int] = None,
    user_role: Optional[str] = None,
    allowed_department_ids: Optional[set[int]] = None,
    datasource_department_id: Optional[int] = None,
    cross_filters: Optional[list[dict[str, Any]]] = None,
) -> str:
    dept_segment = f"dept_{department_id}" if department_id is not None else "dept_global"
    role_segment = (user_role or "anonymous").strip().lower()
    scope_list = sorted(allowed_department_ids) if allowed_department_ids is not None else None
    payload = {
        "config": config.model_dump(),
        "global_date_from": global_date_from,
        "global_date_to": global_date_to,
        "cross_filters": _normalize_cross_filters(cross_filters),
        "department_id": department_id,
        "datasource_department_id": datasource_department_id,
        "allowed_department_ids": scope_list,
        "user_role": role_segment,
    }
    canonical = json.dumps(payload, sort_keys=True, default=str)
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return f"query_cache:ds_{datasource_id}:{dept_segment}:role_{role_segment}:{digest}"


async def execute_dynamic_query(
    datasource: DataSource,
    config: QueryConfig,
    global_date_from: Optional[str] = None,
    global_date_to: Optional[str] = None,
    force_refresh: bool = False,
    user: Optional[User] = None,
    department_id: Optional[int] = None,
    user_role: Optional[str] = None,
    allowed_department_ids: Optional[set[int]] = None,
    cross_filters: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    start_time = time.perf_counter()

    _ensure_datasource_access(datasource, user, allowed_department_ids)

    effective_dept_id = user.department_id if user is not None else department_id
    effective_role = user.role if user is not None else user_role

    cache_key = build_cache_key(
        datasource.id,
        config,
        global_date_from=global_date_from,
        global_date_to=global_date_to,
        department_id=effective_dept_id,
        user_role=effective_role,
        allowed_department_ids=allowed_department_ids,
        datasource_department_id=datasource.department_id,
        cross_filters=cross_filters,
    )

    if not force_refresh:
        try:
            cached_raw = await redis_client.get(cache_key)
            if cached_raw:
                cached_data = json.loads(cached_raw)
                cached_data["cached"] = True
                cached_data["execution_ms"] = round((time.perf_counter() - start_time) * 1000, 2)
                return cached_data
        except Exception:
            pass

    connector = get_connector(datasource)
    target_info = connector.get_query_target()
    discovered_tables = await connector.discover_schema()

    from_sql, col_registry, _ = _build_from_and_registry(config, discovered_tables, target_info)

    calc_specs = (config.calculated_metrics or [])[:MAX_CALCULATED_METRICS]
    primary_calc: Optional[CalculatedMetricSpec] = None
    extra_calcs: list[CalculatedMetricSpec] = []
    for cs in calc_specs:
        if cs.use_as_primary and primary_calc is None:
            primary_calc = cs
        else:
            extra_calcs.append(cs)

    if primary_calc is not None:
        primary_metric_sql = _build_calculated_metric_sql(primary_calc, col_registry)
        primary_metric_label = primary_calc.label.strip()
    else:
        primary_metric_sql = _build_agg_sql(config.metric_column, config.aggregation, col_registry)
        primary_metric_label = f"{config.aggregation}({_strip_column_prefix(config.metric_column)})"

    agg_expr = f"{primary_metric_sql} AS metric_value"

    dim_entry: Optional[dict[str, Any]] = None
    if config.dimension_column:
        dim_entry = _resolve_col(config.dimension_column, col_registry, label="boyut sütunu")

    if config.date_column:
        _resolve_col(config.date_column, col_registry, label="tarih sütunu")

    active_date_granularity: Optional[str] = None
    if dim_entry and config.date_granularity and dim_entry["type"] == "date":
        if config.date_granularity not in ALLOWED_DATE_GRANULARITIES:
            raise ValueError(f"Geçersiz zaman gruplama düzeyi: {config.date_granularity}")
        active_date_granularity = config.date_granularity

    active_series_col: Optional[str] = None
    series_entry: Optional[dict[str, Any]] = None
    if (
        config.series_column
        and config.dimension_column
        and config.series_column != config.dimension_column
    ):
        series_entry = _resolve_col(config.series_column, col_registry, label="seri kırılım sütunu")
        active_series_col = config.series_column

    active_extra_metrics = []
    active_extra_calcs: list[tuple[CalculatedMetricSpec, str]] = []
    if not active_series_col:
        for em in (config.extra_metrics or [])[:MAX_EXTRA_METRICS]:
            em_sql = _build_agg_sql(em.column, em.aggregation, col_registry)
            active_extra_metrics.append((em, em_sql))
        for cs in extra_calcs:
            cs_sql = _build_calculated_metric_sql(cs, col_registry)
            active_extra_calcs.append((cs, cs_sql))

    cf_conditions, applied_cf_meta = _resolve_applicable_cross_filters(cross_filters, col_registry)
    effective_filters: list[FilterCondition] = list(config.filters) + cf_conditions

    if config.date_column and (global_date_from or global_date_to):
        if global_date_from and global_date_to:
            effective_filters.append(
                FilterCondition(
                    column=config.date_column,
                    operator="between",
                    value=global_date_from,
                    value_end=global_date_to,
                )
            )
        elif global_date_from:
            effective_filters.append(
                FilterCondition(column=config.date_column, operator="gte", value=global_date_from)
            )
        elif global_date_to:
            effective_filters.append(
                FilterCondition(column=config.date_column, operator="lte", value=global_date_to)
            )

    where_sql, params = _build_where_clause(effective_filters, col_registry)
    safe_limit = max(1, min(int(config.limit), 5000))

    series_meta: Optional[list[dict[str, Any]]] = None
    dim_expr = (
        _build_date_dimension_expr(dim_entry["sql"], active_date_granularity)
        if dim_entry
        else None
    )

    if active_series_col and series_entry and dim_expr:
        final_sql = (
            f"SELECT {dim_expr} AS dimension_value, {series_entry['sql']} AS series_value, {agg_expr} "
            f"{from_sql} {where_sql} "
            f"GROUP BY {dim_expr}, {series_entry['sql']} LIMIT 5000"
        ).strip()
    else:
        extra_select_parts: list[str] = []
        for idx, (_, em_sql) in enumerate(active_extra_metrics, start=1):
            extra_select_parts.append(f"{em_sql} AS metric_{idx}")
        for idx, (_, cs_sql) in enumerate(active_extra_calcs, start=1):
            extra_select_parts.append(f"{cs_sql} AS calc_{idx}")

        all_metric_exprs = ", ".join([agg_expr] + extra_select_parts)

        if dim_expr:
            select_clause = f"SELECT {dim_expr} AS dimension_value, {all_metric_exprs}"
            group_by_clause = f"GROUP BY {dim_expr}"
        else:
            select_clause = f"SELECT {all_metric_exprs}"
            group_by_clause = ""

        order_sql = ""
        if dim_expr:
            direction = "ASC" if config.sort_dir == "ASC" else "DESC"
            if config.sort_by == "dimension":
                order_sql = f"ORDER BY dimension_value {direction} NULLS LAST"
            elif config.sort_by == "metric" or not config.sort_by:
                order_sql = f"ORDER BY metric_value {direction} NULLS LAST"
            elif config.sort_by in col_registry:
                order_sql = f"ORDER BY {col_registry[config.sort_by]['sql']} {direction} NULLS LAST"
            else:
                raise ValueError(f"Geçersiz sıralama sütunu: {config.sort_by}")

        limit_sql = f"LIMIT {safe_limit}" if dim_expr else ""
        final_sql = (
            f"{select_clause} {from_sql} "
            f"{where_sql} {group_by_clause} {order_sql} {limit_sql}"
        ).strip()

        if active_extra_metrics or active_extra_calcs:
            series_meta = [
                {
                    "key": "metric_value",
                    "label": primary_metric_label,
                    "column": config.metric_column if primary_calc is None else None,
                    "aggregation": config.aggregation if primary_calc is None else "CALC",
                    "is_dimension_series": False,
                    "is_calculated": primary_calc is not None,
                }
            ]
            for idx, (em, _) in enumerate(active_extra_metrics, start=1):
                series_meta.append(
                    {
                        "key": f"metric_{idx}",
                        "label": (
                            em.label.strip()
                            if em.label and em.label.strip()
                            else f"{em.aggregation}({_strip_column_prefix(em.column)})"
                        ),
                        "column": em.column,
                        "aggregation": em.aggregation,
                        "is_dimension_series": False,
                        "is_calculated": False,
                    }
                )
            for idx, (cs, _) in enumerate(active_extra_calcs, start=1):
                series_meta.append(
                    {
                        "key": f"calc_{idx}",
                        "label": cs.label.strip(),
                        "column": None,
                        "aggregation": "CALC",
                        "is_dimension_series": False,
                        "is_calculated": True,
                    }
                )

    prev_sql: Optional[str] = None
    prev_params: list[Any] = []
    prev_period_label: Optional[str] = None
    comparison_note: Optional[str] = None

    if not config.dimension_column and config.kpi_compare_period:
        prev_filters, prev_period_label, comparison_note = _resolve_previous_period_filters(
            config,
            global_date_from,
            global_date_to,
            extra_cross_filters=cf_conditions,
        )
        if prev_filters is not None:
            prev_where_sql, prev_params = _build_where_clause(prev_filters, col_registry)
            prev_sql = f"SELECT {agg_expr} {from_sql} {prev_where_sql}".strip()

    prev_dec: Optional[Decimal] = None
    curr_dec_raw: Optional[Decimal] = None
    conn = await asyncpg.connect(dsn=target_info["dsn"], timeout=10)
    try:
        async with conn.transaction(readonly=True):
            await _apply_readonly_timeouts(conn, QUERY_TIMEOUT_SECONDS)
            records = await conn.fetch(final_sql, *params, timeout=QUERY_TIMEOUT_SECONDS)
            if not config.dimension_column and records:
                curr_dec_raw = _to_decimal(records[0]["metric_value"], Decimal("0"))
            if prev_sql:
                prev_rec = await conn.fetchrow(prev_sql, *prev_params, timeout=QUERY_TIMEOUT_SECONDS)
                if prev_rec is not None and prev_rec["metric_value"] is not None:
                    prev_dec = _to_decimal(prev_rec["metric_value"], Decimal("0"))
                else:
                    prev_dec = Decimal("0")
    except (TimeoutError, asyncio.TimeoutError, asyncpg.QueryCanceledError) as exc:
        raise ValueError(
            f"Sorgu zaman aşımına uğradı ({int(QUERY_TIMEOUT_SECONDS)} sn). "
            "Filtre ekleyerek, kayıt sınırını düşürerek veya JOIN sayısını azaltarak tekrar deneyin."
        ) from exc
    finally:
        await conn.close()

    raw_rows = [
        {k: _serialize_row_value(v) for k, v in dict(rec).items()}
        for rec in records
    ]

    if active_series_col:
        rows, series_meta = _pivot_series_records(
            raw_rows,
            config,
            safe_limit,
            is_calculated_primary=primary_calc is not None,
        )
    else:
        rows = raw_rows

    result_payload: dict[str, Any] = {
        "rows": rows,
        "row_count": len(rows),
        "dimension_label": config.dimension_column,
        "date_granularity": active_date_granularity,
        "metric_label": primary_metric_label,
        "series": series_meta,
        "series_column": active_series_col,
        "stacked": bool(config.stacked) if series_meta else False,
        "joins_count": len((config.joins or [])[:MAX_JOINS]),
        "applied_cross_filters": applied_cf_meta,
        "cached": False,
        "execution_ms": round((time.perf_counter() - start_time) * 1000, 2),
    }

    if not config.dimension_column and (
        config.kpi_target is not None or config.kpi_unit or config.kpi_compare_period
    ):
        curr_dec = curr_dec_raw if curr_dec_raw is not None else Decimal("0")

        target_progress_pct: Optional[float] = None
        target_met: Optional[bool] = None
        if config.kpi_target is not None:
            target_dec = _to_decimal(config.kpi_target, Decimal("0"))
            if target_dec != Decimal("0"):
                pct_dec = _round_decimal((curr_dec / target_dec) * Decimal("100"), 1)
                target_progress_pct = float(pct_dec)
            target_met = (
                curr_dec <= target_dec
                if config.kpi_direction == "lower_is_better"
                else curr_dec >= target_dec
            )

        delta_value: Optional[int | float] = None
        delta_pct: Optional[float] = None
        if prev_dec is not None:
            delta_dec = _round_decimal(curr_dec - prev_dec, 2)
            delta_value = _decimal_to_json_number(delta_dec)
            if prev_dec != Decimal("0"):
                dpct_dec = _round_decimal(((curr_dec - prev_dec) / abs(prev_dec)) * Decimal("100"), 1)
                delta_pct = float(dpct_dec)

        result_payload["kpi_meta"] = {
            "target": config.kpi_target,
            "unit": config.kpi_unit,
            "direction": config.kpi_direction,
            "compare_period": config.kpi_compare_period,
            "target_progress_pct": target_progress_pct,
            "target_met": target_met,
            "previous_value": _decimal_to_json_number(prev_dec) if prev_dec is not None else None,
            "delta_value": delta_value,
            "delta_pct": delta_pct,
            "prev_period_label": prev_period_label,
            "comparison_note": comparison_note,
        }

    try:
        await redis_client.setex(cache_key, CACHE_TTL_SECONDS, json.dumps(result_payload, default=str))
    except Exception:
        pass
    return result_payload


async def execute_drilldown_query(
    datasource: DataSource,
    config: QueryConfig,
    dimension_value: Any,
    global_date_from: Optional[str] = None,
    global_date_to: Optional[str] = None,
    limit: int = 250,
    user: Optional[User] = None,
    allowed_department_ids: Optional[set[int]] = None,
    cross_filters: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Grafik dilimine tıklandığında ilgili kategoriye veya zaman dilimine ait alt satırları getirir (JOIN destekli)."""
    _ensure_datasource_access(datasource, user, allowed_department_ids)

    if not config.dimension_column:
        raise ValueError("Bu raporda boyut sütunu tanımlı olmadığı için detaya inilemiyor.")

    connector = get_connector(datasource)
    target_info = connector.get_query_target()
    discovered_tables = await connector.discover_schema()

    from_sql, col_registry, drilldown_columns = _build_from_and_registry(
        config, discovered_tables, target_info
    )

    dim_entry = _resolve_col(config.dimension_column, col_registry, label="boyut sütunu")

    cf_conditions, _ = _resolve_applicable_cross_filters(cross_filters, col_registry)
    effective_filters: list[FilterCondition] = list(config.filters) + [
        cf for cf in cf_conditions if not _same_column_ref(cf.column, config.dimension_column)
    ]

    if config.date_column and config.date_column in col_registry and (global_date_from or global_date_to):
        if global_date_from and global_date_to:
            effective_filters.append(
                FilterCondition(
                    column=config.date_column,
                    operator="between",
                    value=global_date_from,
                    value_end=global_date_to,
                )
            )
        elif global_date_from:
            effective_filters.append(
                FilterCondition(column=config.date_column, operator="gte", value=global_date_from)
            )
        elif global_date_to:
            effective_filters.append(
                FilterCondition(column=config.date_column, operator="lte", value=global_date_to)
            )

    active_granularity = (
        config.date_granularity
        if dim_entry["type"] == "date" and config.date_granularity in ALLOWED_DATE_GRANULARITIES
        else None
    )

    is_null_dim = dimension_value is None or (isinstance(dimension_value, str) and dimension_value.strip() == "")
    if not is_null_dim:
        bounds = (
            _resolve_date_bucket_bounds(dimension_value, active_granularity)
            if dim_entry["type"] == "date"
            else None
        )
        if bounds is not None:
            start_d, end_excl_d = bounds
            effective_filters.append(
                FilterCondition(
                    column=config.dimension_column,
                    operator="gte",
                    value=start_d.isoformat(),
                )
            )
            effective_filters.append(
                FilterCondition(
                    column=config.dimension_column,
                    operator="lt",
                    value=end_excl_d.isoformat(),
                )
            )
        else:
            effective_filters.append(
                FilterCondition(
                    column=config.dimension_column,
                    operator="eq",
                    value=dimension_value,
                )
            )

    where_sql, params = _build_where_clause(effective_filters, col_registry)
    if is_null_dim:
        null_cond = f"{dim_entry['sql']} IS NULL"
        where_sql = f"{where_sql} AND {null_cond}" if where_sql else f"WHERE {null_cond}"

    if config.date_column and config.date_column in col_registry:
        order_sql = f"ORDER BY {col_registry[config.date_column]['sql']} DESC NULLS LAST"
    elif config.metric_column in col_registry:
        order_sql = f"ORDER BY {col_registry[config.metric_column]['sql']} DESC NULLS LAST"
    else:
        order_sql = ""

    safe_limit = max(1, min(int(limit), 5000))
    select_cols_sql = ", ".join(
        f"{dc['sql']} AS {_quote_ident(dc['output_name'])}" for dc in drilldown_columns
    )
    count_sql = f"SELECT COUNT(*) AS total_count {from_sql} {where_sql}".strip()
    rows_sql = f"SELECT {select_cols_sql} {from_sql} {where_sql} {order_sql} LIMIT {safe_limit}".strip()

    conn = await asyncpg.connect(dsn=target_info["dsn"], timeout=10)
    try:
        async with conn.transaction(readonly=True):
            await _apply_readonly_timeouts(conn, QUERY_TIMEOUT_SECONDS)
            total_rec = await conn.fetchrow(count_sql, *params, timeout=QUERY_TIMEOUT_SECONDS)
            total_count = int(total_rec["total_count"]) if total_rec else 0
            records = await conn.fetch(rows_sql, *params, timeout=QUERY_TIMEOUT_SECONDS)
    except (TimeoutError, asyncio.TimeoutError, asyncpg.QueryCanceledError) as exc:
        raise ValueError(
            f"Detay sorgusu zaman aşımına uğradı ({int(QUERY_TIMEOUT_SECONDS)} sn). "
            "Daha dar bir filtre aralığı seçerek tekrar deneyin."
        ) from exc
    finally:
        await conn.close()

    rows = [
        {k: _serialize_row_value(v) for k, v in dict(rec).items()}
        for rec in records
    ]

    return {
        "columns": [
            {"name": dc["output_name"], "normalized_type": dc["normalized_type"]}
            for dc in drilldown_columns
        ],
        "rows": rows,
        "row_count": len(rows),
        "total_count": total_count,
        "dimension_column": config.dimension_column,
        "dimension_value": dimension_value,
        "date_granularity": active_granularity,
    }


async def execute_table_preview(
    datasource: DataSource,
    schema_name: str,
    table_name: str,
    limit: int = 20,
    user: Optional[User] = None,
    allowed_department_ids: Optional[set[int]] = None,
) -> dict[str, Any]:
    """Rapor Tasarımcısı'ndaki canlı veri önizleme tablosu için seçili sayfanın/tablonun ilk satırlarını döner."""
    _ensure_datasource_access(datasource, user, allowed_department_ids)

    connector = get_connector(datasource)
    target_info = connector.get_query_target()
    discovered_tables = await connector.discover_schema()
    target_table_meta = next(
        (
            t
            for t in discovered_tables
            if t["table_name"] == table_name and t["schema_name"] == schema_name
        ),
        None,
    )
    if not target_table_meta:
        raise ValueError(f"Tablo bulunamadı veya erişim izni yok: {schema_name}.{table_name}")

    _ensure_table_allowed(
        table_name,
        target_info.get("restricted_tables"),
        target_info.get("restricted_table"),
    )

    safe_limit = max(1, min(int(limit), 100))
    safe_schema = _quote_ident(schema_name)
    safe_table = _quote_ident(table_name)

    conn = await asyncpg.connect(dsn=target_info["dsn"], timeout=10)
    try:
        async with conn.transaction(readonly=True):
            await _apply_readonly_timeouts(conn, QUERY_TIMEOUT_SECONDS)
            total_rec = await conn.fetchrow(
                f"SELECT COUNT(*) AS total_count FROM {safe_schema}.{safe_table}",
                timeout=QUERY_TIMEOUT_SECONDS,
            )
            total_count = int(total_rec["total_count"]) if total_rec else 0
            records = await conn.fetch(
                f"SELECT * FROM {safe_schema}.{safe_table} LIMIT {safe_limit}",
                timeout=QUERY_TIMEOUT_SECONDS,
            )
    except (TimeoutError, asyncio.TimeoutError, asyncpg.QueryCanceledError) as exc:
        raise ValueError(
            f"Tablo önizlemesi zaman aşımına uğradı ({int(QUERY_TIMEOUT_SECONDS)} sn)."
        ) from exc
    finally:
        await conn.close()

    rows = [
        {k: _serialize_row_value(v) for k, v in dict(rec).items()}
        for rec in records
    ]
    return {
        "schema_name": schema_name,
        "table_name": table_name,
        "display_name": target_table_meta.get("display_name") or table_name,
        "columns": target_table_meta["columns"],
        "rows": rows,
        "total_count": total_count,
    }


async def execute_distinct_values(
    datasource: DataSource,
    schema_name: str,
    table_name: str,
    column_name: str,
    search: Optional[str] = None,
    limit: int = 40,
    user: Optional[User] = None,
    allowed_department_ids: Optional[set[int]] = None,
) -> list[Any]:
    """Filtre kutusunda kullanıcıya önerilecek benzersiz sütun değerlerini döner."""
    _ensure_datasource_access(datasource, user, allowed_department_ids)

    connector = get_connector(datasource)
    target_info = connector.get_query_target()
    discovered_tables = await connector.discover_schema()
    target_table_meta = next(
        (
            t
            for t in discovered_tables
            if t["table_name"] == table_name and t["schema_name"] == schema_name
        ),
        None,
    )
    if not target_table_meta:
        raise ValueError(f"Tablo bulunamadı: {schema_name}.{table_name}")

    _ensure_table_allowed(
        table_name,
        target_info.get("restricted_tables"),
        target_info.get("restricted_table"),
    )

    col_names = {c["name"] for c in target_table_meta["columns"]}
    if column_name not in col_names:
        raise ValueError(f"Geçersiz sütun: {column_name}")

    safe_limit = max(1, min(int(limit), 100))
    safe_schema = _quote_ident(schema_name)
    safe_table = _quote_ident(table_name)
    safe_col = _quote_ident(column_name)

    params: list[Any] = []
    where_sql = f"WHERE {safe_col} IS NOT NULL"
    if search and search.strip():
        params.append(f"%{search.strip()}%")
        where_sql += f" AND CAST({safe_col} AS TEXT) ILIKE $1"

    sql = (
        f"SELECT DISTINCT {safe_col} AS val "
        f"FROM {safe_schema}.{safe_table} {where_sql} "
        f"ORDER BY val ASC LIMIT {safe_limit}"
    )

    conn = await asyncpg.connect(dsn=target_info["dsn"], timeout=8)
    try:
        async with conn.transaction(readonly=True):
            await _apply_readonly_timeouts(conn, QUERY_TIMEOUT_SECONDS)
            records = await conn.fetch(sql, *params, timeout=QUERY_TIMEOUT_SECONDS)
    except (TimeoutError, asyncio.TimeoutError, asyncpg.QueryCanceledError) as exc:
        raise ValueError(
            f"Benzersiz değerler yüklenirken zaman aşımı oluştu ({int(QUERY_TIMEOUT_SECONDS)} sn)."
        ) from exc
    finally:
        await conn.close()

    return [_serialize_row_value(r["val"]) for r in records if r["val"] is not None]