import logging
from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import AsyncSessionLocal
from app.models import AlertNotification, AlertRule, DataSource, Report
from app.query_engine import execute_dynamic_query
from app.report_schemas import QueryConfig

logger = logging.getLogger("vars.alerts")

OPERATOR_SYMBOLS = {
    "gt": ">",
    "gte": ">=",
    "lt": "<",
    "lte": "<=",
}

OPERATOR_LABELS = {
    "gt": "büyüktür (>)",
    "gte": "büyük veya eşittir (≥)",
    "lt": "küçüktür (<)",
    "lte": "küçük veya eşittir (≤)",
}


def _check_condition(value: float, condition: str, threshold: float) -> bool:
    if condition == "gt":
        return value > threshold
    if condition == "gte":
        return value >= threshold
    if condition == "lt":
        return value < threshold
    if condition == "lte":
        return value <= threshold
    return False


def _format_tr_number(val: float) -> str:
    if float(val).is_integer():
        return f"{int(val):,}".replace(",", ".")
    formatted = f"{val:,.2f}"
    return formatted.replace(",", "X").replace(".", ",").replace("X", ".")


async def evaluate_single_rule(
    db: AsyncSession,
    rule: AlertRule,
    force_refresh: bool = True,
    ignore_cooldown: bool = False,
) -> Optional[AlertNotification]:
    """Tek bir alarm kuralını çalıştırır, eşik aşıldıysa bildirim kaydı üretir."""
    report = rule.report or await db.get(Report, rule.report_id)
    if not report:
        return None

    ds = await db.get(DataSource, report.datasource_id)
    if not ds:
        return None

    config = QueryConfig(**report.query_config)
    result = await execute_dynamic_query(ds, config, force_refresh=force_refresh)
    rows = result.get("rows") or []

    now = datetime.utcnow()
    rule.last_evaluated_at = now

    if not rows:
        return None

    # Hem tekil KPI hem de kategori bazlı grafik satırlarını değerlendir
    breached_candidates: list[tuple[float, Optional[str]]] = []
    all_values: list[float] = []

    for r in rows:
        raw_val = r.get("metric_value")
        if raw_val is None:
            continue
        try:
            num_val = float(raw_val)
        except (TypeError, ValueError):
            continue

        all_values.append(num_val)
        dim_val = r.get("dimension_value")
        dim_str = str(dim_val) if dim_val not in (None, "") else None

        if _check_condition(num_val, rule.condition, rule.threshold):
            breached_candidates.append((num_val, dim_str))

    if all_values:
        # En kritik uç değeri kural üzerinde sakla
        if rule.condition in ("gt", "gte"):
            rule.last_value = max(all_values)
        else:
            rule.last_value = min(all_values)

    if not breached_candidates:
        return None

    # Bekleme süresi (cooldown) kontrolü
    if not ignore_cooldown and rule.last_triggered_at and rule.cooldown_minutes > 0:
        if now - rule.last_triggered_at < timedelta(minutes=rule.cooldown_minutes):
            return None

    # En yüksek sapmayı gösteren kaydı seç
    if rule.condition in ("gt", "gte"):
        target_val, target_dim = max(breached_candidates, key=lambda x: x[0])
    else:
        target_val, target_dim = min(breached_candidates, key=lambda x: x[0])

    op_sym = OPERATOR_SYMBOLS.get(rule.condition, rule.condition)
    val_str = _format_tr_number(target_val)
    thr_str = _format_tr_number(rule.threshold)

    if target_dim:
        msg = (
            f'"{report.name}" raporunda "{target_dim}" kırılımı {val_str} değerine ulaşarak '
            f"belirlenen eşiği ({op_sym} {thr_str}) aştı."
        )
        if len(breached_candidates) > 1:
            msg += f" (Toplam {len(breached_candidates)} kırılımda eşik aşımı tespit edildi.)"
    else:
        msg = (
            f'"{report.name}" göstergesi {val_str} değerine ulaşarak '
            f"belirlenen eşiği ({op_sym} {thr_str}) aştı."
        )

    notif = AlertNotification(
        rule_id=rule.id,
        report_id=report.id,
        department_id=rule.department_id if rule.department_id is not None else report.department_id,
        severity=rule.severity,
        title=rule.name,
        message=msg,
        metric_value=target_val,
        threshold=rule.threshold,
        dimension_label=target_dim,
        is_read=False,
    )
    db.add(notif)
    rule.last_triggered_at = now
    return notif


async def evaluate_all_active_rules(datasource_id: Optional[int] = None) -> int:
    """Aktif alarm kurallarını toplu denetler; üretilen yeni bildirim sayısını döner."""
    triggered_count = 0
    async with AsyncSessionLocal() as db:
        stmt = (
            select(AlertRule)
            .options(selectinload(AlertRule.report))
            .where(AlertRule.is_active.is_(True))
        )
        rules = (await db.execute(stmt)).scalars().all()

        for rule in rules:
            if not rule.report:
                continue
            if datasource_id is not None and rule.report.datasource_id != datasource_id:
                continue
            try:
                notif = await evaluate_single_rule(db, rule, force_refresh=True, ignore_cooldown=False)
                if notif:
                    triggered_count += 1
                await db.commit()
            except Exception as exc:
                await db.rollback()
                logger.warning("Alarm kuralı denetlenemedi (rule_id=%s): %s", rule.id, exc)

    return triggered_count