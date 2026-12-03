import datetime as dt
import hashlib
import json
import time
from decimal import Decimal
from typing import Any, Optional

import asyncpg

from app.connectors import get_connector
from app.database import redis_client
from app.models import DataSource
from app.report_schemas import FilterCondition, QueryConfig

ALLOWED_AGGS = {"SUM", "COUNT", "AVG", "MIN", "MAX"}
ALLOWED_OPS = {
    "eq": "=",
    "neq": "!=",
    "gt": ">",
    "gte": ">=",
    "lt": "<",
    "lte": "<=",
}
CACHE_TTL_SECONDS = 300  # 5 dakika


def _coerce_param_value(raw_val: Any, normalized_type: str) -> Any:
    """Kullanıcıdan gelen filtre değerini asyncpg'nin beklediği Python veri tipine dönüştürür."""
    if raw_val is None:
        return None
    if normalized_type == "number":
        return float(raw_val) if "." in str(raw_val) else int(raw_val)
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
    """Decimal ve tarih nesnelerini JSON uyumlu değerlere çevirir."""
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, (dt.datetime, dt.date)):
        return val.isoformat()
    return val


def build_cache_key(
    datasource_id: int,
    config: QueryConfig,
    global_date_from: Optional[str] = None,
    global_date_to: Optional[str] = None,
) -> str:
    payload = {
        "config": config.model_dump(),
        "global_date_from": global_date_from,
        "global_date_to": global_date_to,
    }
    canonical = json.dumps(payload, sort_keys=True, default=str)
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return f"query_cache:ds_{datasource_id}:{digest}"


async def execute_dynamic_query(
    datasource: DataSource,
    config: QueryConfig,
    global_date_from: Optional[str] = None,
    global_date_to: Optional[str] = None,
    force_refresh: bool = False,
) -> dict[str, Any]:
    start_time = time.perf_counter()
    cache_key = build_cache_key(datasource.id, config, global_date_from, global_date_to)

    # 1. Önbellek kontrolü (Cache-Aside)
    if not force_refresh:
        cached_raw = await redis_client.get(cache_key)
        if cached_raw:
            cached_data = json.loads(cached_raw)
            cached_data["cached"] = True
            cached_data["execution_ms"] = round((time.perf_counter() - start_time) * 1000, 2)
            return cached_data

    connector = get_connector(datasource)
    target_info = connector.get_query_target()

    # 2. Beyaz liste doğrulaması için gerçek şemayı keşfet
    discovered_tables = await connector.discover_schema()
    target_table_meta = next(
        (
            t
            for t in discovered_tables
            if t["table_name"] == config.table_name and t["schema_name"] == config.schema_name
        ),
        None,
    )
    if not target_table_meta:
        raise ValueError(f"Tablo bulunamadı veya erişim izni yok: {config.schema_name}.{config.table_name}")

    # Dosya/API kaynaklarında yalnızca kendi tablosuna erişime izin ver
    restricted_tbl = target_info.get("restricted_table")
    if restricted_tbl and config.table_name != restricted_tbl:
        raise ValueError("Bu veri kaynağı yalnızca kendi tablosunu sorgulayabilir.")

    col_types: dict[str, str] = {c["name"]: c["normalized_type"] for c in target_table_meta["columns"]}

    # Ölçü ve boyut sütunlarını doğrula
    if config.aggregation not in ALLOWED_AGGS:
        raise ValueError(f"Geçersiz toplama fonksiyonu: {config.aggregation}")
    if config.metric_column not in col_types:
        raise ValueError(f"Geçersiz ölçü sütunu: {config.metric_column}")
    if config.aggregation != "COUNT" and col_types[config.metric_column] != "number":
        raise ValueError(f"'{config.metric_column}' sayısal olmadığı için {config.aggregation} uygulanamaz.")

    if config.dimension_column and config.dimension_column not in col_types:
        raise ValueError(f"Geçersiz boyut sütunu: {config.dimension_column}")

    # 3. Güvenli SQL parçalarını oluştur
    safe_schema = f'"{config.schema_name}"'
    safe_table = f'"{config.table_name}"'
    agg_expr = f'{config.aggregation}("{config.metric_column}") AS metric_value'

    if config.dimension_column:
        safe_dim = f'"{config.dimension_column}"'
        select_clause = f"SELECT {safe_dim} AS dimension_value, {agg_expr}"
        group_by_clause = f"GROUP BY {safe_dim}"
    else:
        select_clause = f"SELECT {agg_expr}"
        group_by_clause = ""

    # 4. Parametreli WHERE koşulları ($1, $2, ...)
    where_clauses: list[str] = []
    params: list[Any] = []

    effective_filters: list[FilterCondition] = list(config.filters)

    # Dashboard genel tarih filtresi varsa ve raporda date_column tanımlıysa ekle
    if config.date_column and (global_date_from or global_date_to):
        if config.date_column not in col_types:
            raise ValueError(f"Geçersiz tarih sütunu: {config.date_column}")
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

    for flt in effective_filters:
        if flt.column not in col_types:
            raise ValueError(f"Geçersiz filtre sütunu: {flt.column}")
        col_type = col_types[flt.column]
        safe_col = f'"{flt.column}"'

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

    # 5. Sıralama (ORDER BY) doğrulaması
    order_sql = ""
    if config.dimension_column:
        direction = "ASC" if config.sort_dir == "ASC" else "DESC"
        if config.sort_by == "dimension":
            order_sql = f"ORDER BY dimension_value {direction}"
        elif config.sort_by == "metric" or not config.sort_by:
            order_sql = f"ORDER BY metric_value {direction}"
        elif config.sort_by in col_types:
            order_sql = f'ORDER BY "{config.sort_by}" {direction}'
        else:
            raise ValueError(f"Geçersiz sıralama sütunu: {config.sort_by}")

    limit_sql = f"LIMIT {int(config.limit)}" if config.dimension_column else ""
    final_sql = f"{select_clause} FROM {safe_schema}.{safe_table} {where_sql} {group_by_clause} {order_sql} {limit_sql}".strip()

    # 6. Salt-okunur veritabanı bağlantısı üzerinden sorguyu çalıştır
    conn = await asyncpg.connect(dsn=target_info["dsn"], timeout=10)
    try:
        records = await conn.fetch(final_sql, *params)
    finally:
        await conn.close()

    rows = [
        {k: _serialize_row_value(v) for k, v in dict(rec).items()}
        for rec in records
    ]

    result_payload = {
        "rows": rows,
        "row_count": len(rows),
        "dimension_label": config.dimension_column,
        "metric_label": f"{config.aggregation}({config.metric_column})",
        "cached": False,
        "execution_ms": round((time.perf_counter() - start_time) * 1000, 2),
    }

    # Sonucu Redis önbelleğine yaz
    await redis_client.setex(cache_key, CACHE_TTL_SECONDS, json.dumps(result_payload, default=str))
    return result_payload