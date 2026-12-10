import datetime as dt
import hashlib
import json
import re
import time
from decimal import Decimal
from typing import Any, Optional

import asyncpg

from app.connectors import get_connector
from app.database import redis_client
from app.models import DataSource, User
from app.report_schemas import FilterCondition, QueryConfig

ALLOWED_AGGS = {"SUM", "COUNT", "AVG", "MIN", "MAX"}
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
QUERY_TIMEOUT_SECONDS = 15.0
MAX_EXTRA_METRICS = 4
MAX_SERIES_BUCKETS = 8

_RE_YEAR = re.compile(r"^(\d{4})$")
_RE_YEAR_MONTH = re.compile(r"^(\d{4})-(\d{2})$")
_RE_YEAR_QUARTER = re.compile(r"^(\d{4})-Q([1-4])$", re.IGNORECASE)
_RE_YEAR_WEEK = re.compile(r"^(\d{4})-W(\d{2})$", re.IGNORECASE)
_RE_ISO_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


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


def _build_date_dimension_expr(col_name: str, granularity: Optional[str]) -> str:
    """Tarih boyut sütunu için güvenli PostgreSQL DATE_TRUNC/TO_CHAR ifadesi üretir."""
    safe_col = f'"{col_name}"'
    if granularity == "day":
        return f"TO_CHAR(DATE_TRUNC('day', {safe_col}), 'YYYY-MM-DD')"
    if granularity == "week":
        return f"TO_CHAR(DATE_TRUNC('week', {safe_col}), 'IYYY-\"W\"IW')"
    if granularity == "month":
        return f"TO_CHAR(DATE_TRUNC('month', {safe_col}), 'YYYY-MM')"
    if granularity == "quarter":
        return f"TO_CHAR(DATE_TRUNC('quarter', {safe_col}), 'YYYY-\"Q\"Q')"
    if granularity == "year":
        return f"TO_CHAR(DATE_TRUNC('year', {safe_col}), 'YYYY')"
    return safe_col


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


def _resolve_applicable_cross_filters(
    cross_filters: Optional[list[dict[str, Any]]],
    col_types: dict[str, str],
) -> tuple[list[FilterCondition], list[dict[str, Any]]]:
    """Sorgulanan tabloda gerçekten var olan ve veri tipi uyumlu çapraz filtreleri ayıklar."""
    conditions: list[FilterCondition] = []
    applied_meta: list[dict[str, Any]] = []

    for cf in _normalize_cross_filters(cross_filters):
        col = cf["column"]
        val = cf["value"]
        if col not in col_types:
            continue

        if col_types[col] == "date":
            bounds = _resolve_date_bucket_bounds(val)
            if bounds is not None:
                start_d, end_excl_d = bounds
                conditions.append(FilterCondition(column=col, operator="gte", value=start_d.isoformat()))
                conditions.append(FilterCondition(column=col, operator="lt", value=end_excl_d.isoformat()))
                applied_meta.append({"column": col, "value": val})
                continue

        try:
            _coerce_param_value(val, col_types[col])
        except (ValueError, TypeError):
            continue
        conditions.append(FilterCondition(column=col, operator="eq", value=val))
        applied_meta.append({"column": col, "value": val})

    return conditions, applied_meta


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
    extra_cross_filters: Optional[list[FilterCondition]] = None,
) -> tuple[Optional[list[FilterCondition]], Optional[str], Optional[str]]:
    if not config.date_column:
        return None, None, "Kıyaslama için raporda tarih sütunu tanımlanmalıdır."

    base_filters = list(config.filters)
    if extra_cross_filters:
        base_filters.extend(
            cf for cf in extra_cross_filters if cf.column != config.date_column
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
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    (dimension_value, series_value, metric_value) üçlülerini Recharts uyumlu
    geniş satırlara ({dimension_value, s_0, s_1, ..., metric_value}) dönüştürür.
    """
    if not raw_rows:
        return [], []

    series_totals: dict[str, float] = {}
    dim_buckets: dict[Any, dict[str, float]] = {}

    for rec in raw_rows:
        dv = rec.get("dimension_value")
        sv_raw = rec.get("series_value")
        sv = "Belirtilmemiş" if sv_raw is None or str(sv_raw).strip() == "" else str(sv_raw)
        mv_raw = rec.get("metric_value")
        mv = float(mv_raw) if mv_raw is not None else 0.0

        series_totals[sv] = series_totals.get(sv, 0.0) + mv
        bucket = dim_buckets.setdefault(dv, {})
        bucket[sv] = mv

    sorted_series = sorted(series_totals.keys(), key=lambda k: series_totals[k], reverse=True)
    can_collapse_other = config.aggregation in ("SUM", "COUNT")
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

    dim_totals: dict[Any, float] = {}
    normalized_buckets: dict[Any, dict[str, float]] = {}

    for dv, bucket in dim_buckets.items():
        clean_b: dict[str, float] = {}
        active_vals: list[float] = []

        for s_lbl in top_series:
            if s_lbl in bucket:
                clean_b[s_lbl] = round(bucket[s_lbl], 4)
                active_vals.append(bucket[s_lbl])

        if has_other:
            other_sum = sum(bucket[k] for k in other_set if k in bucket)
            if other_sum != 0:
                clean_b[other_label] = round(other_sum, 4)
                active_vals.append(other_sum)

        if not active_vals:
            dim_totals[dv] = 0.0
        elif config.aggregation == "AVG":
            dim_totals[dv] = sum(active_vals) / len(active_vals)
        elif config.aggregation == "MIN":
            dim_totals[dv] = min(active_vals)
        elif config.aggregation == "MAX":
            dim_totals[dv] = max(active_vals)
        else:
            dim_totals[dv] = sum(active_vals)

        normalized_buckets[dv] = clean_b

    dim_keys = list(normalized_buckets.keys())
    reverse_dir = config.sort_dir != "ASC"

    if config.sort_by == "dimension":
        non_null_keys = [d for d in dim_keys if d is not None]
        all_numeric = bool(non_null_keys) and all(
            isinstance(d, (int, float)) and not isinstance(d, bool) for d in non_null_keys
        )
        if all_numeric:
            dim_keys.sort(key=lambda d: (d is None, d if d is not None else 0), reverse=reverse_dir)
        else:
            dim_keys.sort(
                key=lambda d: (d is None, str(d) if d is not None else ""),
                reverse=reverse_dir,
            )
    else:
        dim_keys.sort(key=lambda d: dim_totals.get(d, 0.0), reverse=reverse_dir)

    dim_keys = dim_keys[:safe_limit]

    pivoted_rows: list[dict[str, Any]] = []
    for dv in dim_keys:
        bucket = normalized_buckets[dv]
        row: dict[str, Any] = {
            "dimension_value": dv,
            "metric_value": round(dim_totals.get(dv, 0.0), 4),
        }
        for idx, s_lbl in enumerate(final_series_labels):
            row[f"s_{idx}"] = bucket.get(s_lbl, 0)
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

    active_date_granularity: Optional[str] = None
    if (
        config.dimension_column
        and config.date_granularity
        and col_types.get(config.dimension_column) == "date"
    ):
        if config.date_granularity not in ALLOWED_DATE_GRANULARITIES:
            raise ValueError(f"Geçersiz zaman gruplama düzeyi: {config.date_granularity}")
        active_date_granularity = config.date_granularity

    active_series_col: Optional[str] = None
    if (
        config.series_column
        and config.dimension_column
        and config.series_column != config.dimension_column
    ):
        if config.series_column not in col_types:
            raise ValueError(f"Geçersiz seri kırılım sütunu: {config.series_column}")
        active_series_col = config.series_column

    active_extra_metrics = []
    if not active_series_col and config.extra_metrics:
        for em in config.extra_metrics[:MAX_EXTRA_METRICS]:
            if em.aggregation not in ALLOWED_AGGS:
                raise ValueError(f"Geçersiz toplama fonksiyonu: {em.aggregation}")
            if em.column not in col_types:
                raise ValueError(f"Geçersiz ek ölçü sütunu: {em.column}")
            if em.aggregation != "COUNT" and col_types[em.column] != "number":
                raise ValueError(
                    f"'{em.column}' sayısal olmadığı için {em.aggregation} uygulanamaz."
                )
            active_extra_metrics.append(em)

    safe_schema = f'"{config.schema_name}"'
    safe_table = f'"{config.table_name}"'
    agg_expr = f'{config.aggregation}("{config.metric_column}") AS metric_value'

    cf_conditions, applied_cf_meta = _resolve_applicable_cross_filters(cross_filters, col_types)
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

    where_sql, params = _build_where_clause(effective_filters, col_types)
    safe_limit = max(1, min(int(config.limit), 5000))

    series_meta: Optional[list[dict[str, Any]]] = None
    dim_expr = (
        _build_date_dimension_expr(config.dimension_column, active_date_granularity)
        if config.dimension_column
        else None
    )

    if active_series_col and dim_expr:
        safe_ser = f'"{active_series_col}"'
        final_sql = (
            f"SELECT {dim_expr} AS dimension_value, {safe_ser} AS series_value, {agg_expr} "
            f"FROM {safe_schema}.{safe_table} {where_sql} "
            f"GROUP BY {dim_expr}, {safe_ser} LIMIT 5000"
        ).strip()
    else:
        extra_select_parts = [
            f'{em.aggregation}("{em.column}") AS metric_{idx}'
            for idx, em in enumerate(active_extra_metrics, start=1)
        ]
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
            elif config.sort_by in col_types:
                order_sql = f'ORDER BY "{config.sort_by}" {direction} NULLS LAST'
            else:
                raise ValueError(f"Geçersiz sıralama sütunu: {config.sort_by}")

        limit_sql = f"LIMIT {safe_limit}" if dim_expr else ""
        final_sql = (
            f"{select_clause} FROM {safe_schema}.{safe_table} "
            f"{where_sql} {group_by_clause} {order_sql} {limit_sql}"
        ).strip()

        if active_extra_metrics:
            series_meta = [
                {
                    "key": "metric_value",
                    "label": f"{config.aggregation}({config.metric_column})",
                    "column": config.metric_column,
                    "aggregation": config.aggregation,
                    "is_dimension_series": False,
                }
            ] + [
                {
                    "key": f"metric_{idx}",
                    "label": (
                        em.label.strip()
                        if em.label and em.label.strip()
                        else f"{em.aggregation}({em.column})"
                    ),
                    "column": em.column,
                    "aggregation": em.aggregation,
                    "is_dimension_series": False,
                }
                for idx, em in enumerate(active_extra_metrics, start=1)
            ]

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

    raw_rows = [
        {k: _serialize_row_value(v) for k, v in dict(rec).items()}
        for rec in records
    ]

    if active_series_col:
        rows, series_meta = _pivot_series_records(raw_rows, config, safe_limit)
    else:
        rows = raw_rows

    result_payload: dict[str, Any] = {
        "rows": rows,
        "row_count": len(rows),
        "dimension_label": config.dimension_column,
        "date_granularity": active_date_granularity,
        "metric_label": f"{config.aggregation}({config.metric_column})",
        "series": series_meta,
        "series_column": active_series_col,
        "stacked": bool(config.stacked) if series_meta else False,
        "applied_cross_filters": applied_cf_meta,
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
    cross_filters: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Grafik dilimine tıklandığında ilgili kategoriye veya zaman dilimine ait alt satırları getirir."""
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

    cf_conditions, _ = _resolve_applicable_cross_filters(cross_filters, col_types)
    effective_filters: list[FilterCondition] = list(config.filters) + [
        cf for cf in cf_conditions if cf.column != config.dimension_column
    ]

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

    active_granularity = (
        config.date_granularity
        if col_types[config.dimension_column] == "date" and config.date_granularity in ALLOWED_DATE_GRANULARITIES
        else None
    )

    is_null_dim = dimension_value is None or (isinstance(dimension_value, str) and dimension_value.strip() == "")
    if not is_null_dim:
        bounds = (
            _resolve_date_bucket_bounds(dimension_value, active_granularity)
            if col_types[config.dimension_column] == "date"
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