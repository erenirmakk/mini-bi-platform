import datetime as dt
import hashlib
import json
import time
from decimal import Decimal
from typing import Any, Optional

import asyncpg

from app.connectors import get_connector
from app.database import redis_client
from app.models import DataSource, User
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
QUERY_TIMEOUT_SECONDS = 15.0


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
        num = float(raw_val)
        return int(num) if num.is_integer() and "." not in str(raw_val) else num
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


def _build_where_clause(
    filters: list[FilterCondition],
    col_types: dict[str, str],
) -> tuple[str, list[Any]]:
    where_clauses: list[str] = []
    params: list[Any] = []

    for flt in filters:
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
    return where_sql, params


def _resolve_previous_period_filters(
    config: QueryConfig,
    global_date_from: Optional[str],
    global_date_to: Optional[str],
) -> tuple[Optional[list[FilterCondition]], Optional[str], Optional[str]]:
    """
    Önceki dönem kıyaslaması için (önceki_filtreler, dönem_etiketi, bilgi_notu) döner.
    Aktif tarih aralığı yoksa kıyaslama yapılmaz ve kullanıcıya açıklayıcı not döner.
    """
    if not config.date_column:
        return None, None, "Kıyaslama için raporda tarih sütunu tanımlanmalıdır."

    base_filters = list(config.filters)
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


def build_cache_key(
    datasource_id: int,
    config: QueryConfig,
    global_date_from: Optional[str] = None,
    global_date_to: Optional[str] = None,
    department_id: Optional[int] = None,
    user_role: Optional[str] = None,
    allowed_department_ids: Optional[set[int]] = None,
    datasource_department_id: Optional[int] = None,
) -> str:
    dept_segment = f"dept_{department_id}" if department_id is not None else "dept_global"
    role_segment = (user_role or "anonymous").strip().lower()
    scope_list = sorted(allowed_department_ids) if allowed_department_ids is not None else None
    payload = {
        "config": config.model_dump(),
        "global_date_from": global_date_from,
        "global_date_to": global_date_to,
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

    restricted_tables = target_info.get("restricted_tables")
    restricted_tbl = target_info.get("restricted_table")
    if restricted_tables is not None:
        if config.table_name not in restricted_tables:
            raise ValueError("Bu veri kaynağı yalnızca kendi tablolarını sorgulayabilir.")
    elif restricted_tbl and config.table_name != restricted_tbl:
        raise ValueError("Bu veri kaynağı yalnızca kendi tablosunu sorgulayabilir.")

    col_types: dict[str, str] = {c["name"]: c["normalized_type"] for c in target_table_meta["columns"]}

    if config.aggregation not in ALLOWED_AGGS:
        raise ValueError(f"Geçersiz toplama fonksiyonu: {config.aggregation}")
    if config.metric_column not in col_types:
        raise ValueError(f"Geçersiz ölçü sütunu: {config.metric_column}")
    if config.aggregation != "COUNT" and col_types[config.metric_column] != "number":
        raise ValueError(f"'{config.metric_column}' sayısal olmadığı için {config.aggregation} uygulanamaz.")

    if config.dimension_column and config.dimension_column not in col_types:
        raise ValueError(f"Geçersiz boyut sütunu: {config.dimension_column}")
    if config.date_column and config.date_column not in col_types:
        raise ValueError(f"Geçersiz tarih sütunu: {config.date_column}")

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

    effective_filters: list[FilterCondition] = list(config.filters)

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

    where_sql, params = _build_where_clause(effective_filters, col_types)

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

    safe_limit = max(1, min(int(config.limit), 5000))
    limit_sql = f"LIMIT {safe_limit}" if config.dimension_column else ""
    final_sql = f"{select_clause} FROM {safe_schema}.{safe_table} {where_sql} {group_by_clause} {order_sql} {limit_sql}".strip()

    prev_sql: Optional[str] = None
    prev_params: list[Any] = []
    prev_period_label: Optional[str] = None
    comparison_note: Optional[str] = None

    if not config.dimension_column and config.kpi_compare_period:
        prev_filters, prev_period_label, comparison_note = _resolve_previous_period_filters(
            config, global_date_from, global_date_to
        )
        if prev_filters is not None:
            prev_where_sql, prev_params = _build_where_clause(prev_filters, col_types)
            prev_sql = f"SELECT {agg_expr} FROM {safe_schema}.{safe_table} {prev_where_sql}".strip()

    prev_value: Optional[float] = None
    conn = await asyncpg.connect(dsn=target_info["dsn"], timeout=10)
    try:
        async with conn.transaction(readonly=True):
            records = await conn.fetch(final_sql, *params, timeout=QUERY_TIMEOUT_SECONDS)
            if prev_sql:
                prev_rec = await conn.fetchrow(prev_sql, *prev_params, timeout=QUERY_TIMEOUT_SECONDS)
                if prev_rec is not None and prev_rec["metric_value"] is not None:
                    prev_value = float(_serialize_row_value(prev_rec["metric_value"]))
                else:
                    prev_value = 0.0
    finally:
        await conn.close()

    rows = [
        {k: _serialize_row_value(v) for k, v in dict(rec).items()}
        for rec in records
    ]

    result_payload: dict[str, Any] = {
        "rows": rows,
        "row_count": len(rows),
        "dimension_label": config.dimension_column,
        "metric_label": f"{config.aggregation}({config.metric_column})",
        "cached": False,
        "execution_ms": round((time.perf_counter() - start_time) * 1000, 2),
    }

    if not config.dimension_column and (
        config.kpi_target is not None or config.kpi_unit or config.kpi_compare_period
    ):
        raw_curr = rows[0].get("metric_value") if rows else None
        curr_val = float(raw_curr) if raw_curr is not None else 0.0

        target_progress_pct: Optional[float] = None
        target_met: Optional[bool] = None
        if config.kpi_target is not None:
            if config.kpi_target != 0:
                target_progress_pct = round((curr_val / config.kpi_target) * 100, 1)
            target_met = (
                curr_val <= config.kpi_target
                if config.kpi_direction == "lower_is_better"
                else curr_val >= config.kpi_target
            )

        delta_value: Optional[float] = None
        delta_pct: Optional[float] = None
        if prev_value is not None:
            delta_value = round(curr_val - prev_value, 2)
            if prev_value != 0:
                delta_pct = round(((curr_val - prev_value) / abs(prev_value)) * 100, 1)

        result_payload["kpi_meta"] = {
            "target": config.kpi_target,
            "unit": config.kpi_unit,
            "direction": config.kpi_direction,
            "compare_period": config.kpi_compare_period,
            "target_progress_pct": target_progress_pct,
            "target_met": target_met,
            "previous_value": prev_value,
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
) -> dict[str, Any]:
    """Grafik dilimine tıklandığında ilgili kategoriye ait alt satırları tüm sütunlarıyla getirir."""
    _ensure_datasource_access(datasource, user, allowed_department_ids)

    if not config.dimension_column:
        raise ValueError("Bu raporda boyut sütunu tanımlı olmadığı için detaya inilemiyor.")

    connector = get_connector(datasource)
    target_info = connector.get_query_target()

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

    restricted_tables = target_info.get("restricted_tables")
    restricted_tbl = target_info.get("restricted_table")
    if restricted_tables is not None:
        if config.table_name not in restricted_tables:
            raise ValueError("Bu veri kaynağı yalnızca kendi tablolarını sorgulayabilir.")
    elif restricted_tbl and config.table_name != restricted_tbl:
        raise ValueError("Bu veri kaynağı yalnızca kendi tablosunu sorgulayabilir.")

    col_types: dict[str, str] = {c["name"]: c["normalized_type"] for c in target_table_meta["columns"]}
    if config.dimension_column not in col_types:
        raise ValueError(f"Geçersiz boyut sütunu: {config.dimension_column}")

    effective_filters: list[FilterCondition] = list(config.filters)

    if config.date_column and config.date_column in col_types and (global_date_from or global_date_to):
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

    is_null_dim = dimension_value is None or (isinstance(dimension_value, str) and dimension_value.strip() == "")
    if not is_null_dim:
        effective_filters.append(
            FilterCondition(
                column=config.dimension_column,
                operator="eq",
                value=dimension_value,
            )
        )

    where_sql, params = _build_where_clause(effective_filters, col_types)
    if is_null_dim:
        null_cond = f'"{config.dimension_column}" IS NULL'
        where_sql = f"{where_sql} AND {null_cond}" if where_sql else f"WHERE {null_cond}"

    safe_schema = f'"{config.schema_name}"'
    safe_table = f'"{config.table_name}"'

    if config.date_column and config.date_column in col_types:
        order_sql = f'ORDER BY "{config.date_column}" DESC NULLS LAST'
    elif config.metric_column in col_types:
        order_sql = f'ORDER BY "{config.metric_column}" DESC NULLS LAST'
    else:
        order_sql = ""

    safe_limit = max(1, min(int(limit), 5000))
    count_sql = f"SELECT COUNT(*) AS total_count FROM {safe_schema}.{safe_table} {where_sql}".strip()
    rows_sql = f"SELECT * FROM {safe_schema}.{safe_table} {where_sql} {order_sql} LIMIT {safe_limit}".strip()

    conn = await asyncpg.connect(dsn=target_info["dsn"], timeout=10)
    try:
        async with conn.transaction(readonly=True):
            total_rec = await conn.fetchrow(count_sql, *params, timeout=QUERY_TIMEOUT_SECONDS)
            total_count = int(total_rec["total_count"]) if total_rec else 0
            records = await conn.fetch(rows_sql, *params, timeout=QUERY_TIMEOUT_SECONDS)
    finally:
        await conn.close()

    rows = [
        {k: _serialize_row_value(v) for k, v in dict(rec).items()}
        for rec in records
    ]

    return {
        "columns": [
            {"name": c["name"], "normalized_type": c["normalized_type"]}
            for c in target_table_meta["columns"]
        ],
        "rows": rows,
        "row_count": len(rows),
        "total_count": total_count,
        "dimension_column": config.dimension_column,
        "dimension_value": dimension_value,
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

    restricted_tables = target_info.get("restricted_tables")
    if restricted_tables is not None and table_name not in restricted_tables:
        raise ValueError("Bu veri kaynağı yalnızca kendi tablolarını sorgulayabilir.")

    safe_limit = max(1, min(int(limit), 100))
    safe_schema = f'"{schema_name}"'
    safe_table = f'"{table_name}"'

    conn = await asyncpg.connect(dsn=target_info["dsn"], timeout=10)
    try:
        async with conn.transaction(readonly=True):
            total_rec = await conn.fetchrow(
                f"SELECT COUNT(*) AS total_count FROM {safe_schema}.{safe_table}",
                timeout=QUERY_TIMEOUT_SECONDS,
            )
            total_count = int(total_rec["total_count"]) if total_rec else 0
            records = await conn.fetch(
                f"SELECT * FROM {safe_schema}.{safe_table} LIMIT {safe_limit}",
                timeout=QUERY_TIMEOUT_SECONDS,
            )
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

    restricted_tables = target_info.get("restricted_tables")
    if restricted_tables is not None and table_name not in restricted_tables:
        raise ValueError("Bu veri kaynağı yalnızca kendi tablolarını sorgulayabilir.")

    col_names = {c["name"] for c in target_table_meta["columns"]}
    if column_name not in col_names:
        raise ValueError(f"Geçersiz sütun: {column_name}")

    safe_limit = max(1, min(int(limit), 100))
    safe_schema = f'"{schema_name}"'
    safe_table = f'"{table_name}"'
    safe_col = f'"{column_name}"'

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
            records = await conn.fetch(sql, *params, timeout=QUERY_TIMEOUT_SECONDS)
    finally:
        await conn.close()

    return [_serialize_row_value(r["val"]) for r in records if r["val"] is not None]