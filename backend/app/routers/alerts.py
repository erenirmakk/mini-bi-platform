from datetime import datetime
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.alert_engine import evaluate_single_rule
from app.audit import can_access_scoped_resource, get_allowed_department_ids, log_audit
from app.database import get_db
from app.models import AlertNotification, AlertRule, Report, User
from app.security import get_current_user, require_roles

router = APIRouter(prefix="/api/alerts", tags=["Alerts & Notifications"])


class AlertRuleCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = None
    report_id: int
    condition: Literal["gt", "gte", "lt", "lte"] = "gt"
    threshold: float
    severity: Literal["info", "warning", "critical"] = "warning"
    cooldown_minutes: int = Field(60, ge=0, le=10080)
    is_active: bool = True
    department_id: Optional[int] = None


class AlertRuleUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    description: Optional[str] = None
    condition: Optional[Literal["gt", "gte", "lt", "lte"]] = None
    threshold: Optional[float] = None
    severity: Optional[Literal["info", "warning", "critical"]] = None
    cooldown_minutes: Optional[int] = Field(None, ge=0, le=10080)
    is_active: Optional[bool] = None
    department_id: Optional[int] = None


class AlertRuleOut(BaseModel):
    id: int
    name: str
    description: Optional[str]
    report_id: int
    report_name: Optional[str]
    chart_type: Optional[str]
    condition: str
    threshold: float
    severity: str
    cooldown_minutes: int
    is_active: bool
    department_id: Optional[int]
    last_evaluated_at: Optional[datetime]
    last_triggered_at: Optional[datetime]
    last_value: Optional[float]
    created_at: datetime


class AlertNotificationOut(BaseModel):
    id: int
    rule_id: int
    report_id: int
    report_name: Optional[str]
    department_id: Optional[int]
    severity: str
    title: str
    message: str
    metric_value: float
    threshold: float
    dimension_label: Optional[str]
    is_read: bool
    acknowledged_at: Optional[datetime]
    created_at: datetime


def _rule_to_out(rule: AlertRule) -> AlertRuleOut:
    return AlertRuleOut(
        id=rule.id,
        name=rule.name,
        description=rule.description,
        report_id=rule.report_id,
        report_name=rule.report.name if rule.report else None,
        chart_type=rule.report.chart_type if rule.report else None,
        condition=rule.condition,
        threshold=rule.threshold,
        severity=rule.severity,
        cooldown_minutes=rule.cooldown_minutes,
        is_active=rule.is_active,
        department_id=rule.department_id,
        last_evaluated_at=rule.last_evaluated_at,
        last_triggered_at=rule.last_triggered_at,
        last_value=rule.last_value,
        created_at=rule.created_at,
    )


def _notif_to_out(n: AlertNotification) -> AlertNotificationOut:
    return AlertNotificationOut(
        id=n.id,
        rule_id=n.rule_id,
        report_id=n.report_id,
        report_name=n.report.name if n.report else None,
        department_id=n.department_id,
        severity=n.severity,
        title=n.title,
        message=n.message,
        metric_value=n.metric_value,
        threshold=n.threshold,
        dimension_label=n.dimension_label,
        is_read=n.is_read,
        acknowledged_at=n.acknowledged_at,
        created_at=n.created_at,
    )


@router.get("/rules", response_model=list[AlertRuleOut])
async def list_alert_rules(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    stmt = select(AlertRule).options(selectinload(AlertRule.report)).order_by(AlertRule.created_at.desc())
    rules = (await db.execute(stmt)).scalars().all()
    return [
        _rule_to_out(r)
        for r in rules
        if can_access_scoped_resource(current_user, r.department_id, allowed_ids)
    ]


@router.post("/rules", response_model=AlertRuleOut, status_code=status.HTTP_201_CREATED)
async def create_alert_rule(
    payload: AlertRuleCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    report = await db.get(Report, payload.report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Seçilen rapor bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, report.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu rapor üzerinde alarm tanımlama yetkiniz yok.")

    target_dept = payload.department_id if payload.department_id is not None else report.department_id
    if current_user.role != "admin" and current_user.department_id is not None:
        if target_dept not in (allowed_ids or set()):
            raise HTTPException(status_code=403, detail="Yalnızca kendi biriminiz kapsamında alarm tanımlayabilirsiniz.")

    rule = AlertRule(
        name=payload.name.strip(),
        description=payload.description,
        report_id=report.id,
        condition=payload.condition,
        threshold=payload.threshold,
        severity=payload.severity,
        cooldown_minutes=payload.cooldown_minutes,
        is_active=payload.is_active,
        department_id=target_dept,
        created_by=current_user.id,
    )
    rule.report = report
    db.add(rule)
    await db.flush()

    if rule.is_active:
        try:
            await evaluate_single_rule(db, rule, force_refresh=True, ignore_cooldown=True)
        except Exception:
            pass

    await log_audit(
        db,
        action="alert_rule.create",
        user=current_user,
        resource_type="alert_rule",
        resource_id=rule.id,
        details={"name": rule.name, "report_id": report.id, "threshold": rule.threshold},
        request=request,
    )
    await db.commit()
    await db.refresh(rule)
    rule.report = report
    return _rule_to_out(rule)


@router.put("/rules/{rule_id}", response_model=AlertRuleOut)
async def update_alert_rule(
    rule_id: int,
    payload: AlertRuleUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    stmt = select(AlertRule).options(selectinload(AlertRule.report)).where(AlertRule.id == rule_id)
    rule = (await db.execute(stmt)).scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=404, detail="Alarm kuralı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, rule.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu alarm kuralını düzenleme yetkiniz yok.")

    if payload.name is not None:
        rule.name = payload.name.strip()
    if payload.description is not None:
        rule.description = payload.description
    if payload.condition is not None:
        rule.condition = payload.condition
    if payload.threshold is not None:
        rule.threshold = payload.threshold
    if payload.severity is not None:
        rule.severity = payload.severity
    if payload.cooldown_minutes is not None:
        rule.cooldown_minutes = payload.cooldown_minutes
    if payload.is_active is not None:
        rule.is_active = payload.is_active
    if "department_id" in payload.model_fields_set:
        if current_user.role != "admin" and current_user.department_id is not None:
            if payload.department_id not in (allowed_ids or set()):
                raise HTTPException(status_code=403, detail="Birim kapsamı yetkiniz dışında.")
        rule.department_id = payload.department_id

    await log_audit(
        db,
        action="alert_rule.update",
        user=current_user,
        resource_type="alert_rule",
        resource_id=rule.id,
        details={"name": rule.name, "is_active": rule.is_active},
        request=request,
    )
    await db.commit()
    await db.refresh(rule)
    return _rule_to_out(rule)


@router.post("/rules/{rule_id}/evaluate")
async def evaluate_rule_now(
    rule_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """Kuralı bekleme süresine takılmadan anında denetler."""
    stmt = select(AlertRule).options(selectinload(AlertRule.report)).where(AlertRule.id == rule_id)
    rule = (await db.execute(stmt)).scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=404, detail="Alarm kuralı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, rule.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu alarm kuralına erişim yetkiniz yok.")

    try:
        notif = await evaluate_single_rule(db, rule, force_refresh=True, ignore_cooldown=True)
        await db.commit()
        return {
            "triggered": notif is not None,
            "last_value": rule.last_value,
            "message": notif.message if notif else "Eşik değeri aşılmadı; güncel değer normal aralıkta.",
        }
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=400, detail=f"Denetim hatası: {exc}")


@router.delete("/rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_alert_rule(
    rule_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    rule = await db.get(AlertRule, rule_id)
    if not rule:
        raise HTTPException(status_code=404, detail="Alarm kuralı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, rule.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu alarm kuralını silme yetkiniz yok.")

    rule_name = rule.name
    await db.delete(rule)
    await log_audit(
        db,
        action="alert_rule.delete",
        user=current_user,
        resource_type="alert_rule",
        resource_id=rule_id,
        details={"name": rule_name},
        request=request,
    )
    await db.commit()


@router.get("/notifications")
async def list_notifications(
    unread_only: bool = Query(False),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    stmt = (
        select(AlertNotification)
        .options(selectinload(AlertNotification.report))
        .order_by(AlertNotification.created_at.desc())
        .limit(300)
    )
    all_rows = (await db.execute(stmt)).scalars().all()
    accessible = [
        n for n in all_rows
        if can_access_scoped_resource(current_user, n.department_id, allowed_ids)
    ]
    unread_count = sum(1 for n in accessible if not n.is_read)
    filtered = [n for n in accessible if not n.is_read] if unread_only else accessible

    return {
        "unread_count": unread_count,
        "items": [_notif_to_out(n) for n in filtered[:limit]],
    }


@router.post("/notifications/{notif_id}/read")
async def mark_notification_read(
    notif_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notif = await db.get(AlertNotification, notif_id)
    if not notif:
        raise HTTPException(status_code=404, detail="Bildirim bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, notif.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu bildirime erişim yetkiniz yok.")

    if not notif.is_read:
        notif.is_read = True
        notif.acknowledged_by = current_user.id
        notif.acknowledged_at = datetime.utcnow()
        await db.commit()

    return {"success": True}


@router.post("/notifications/read-all")
async def mark_all_notifications_read(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    stmt = select(AlertNotification).where(AlertNotification.is_read.is_(False))
    unread_rows = (await db.execute(stmt)).scalars().all()
    now = datetime.utcnow()
    updated = 0

    for n in unread_rows:
        if can_access_scoped_resource(current_user, n.department_id, allowed_ids):
            n.is_read = True
            n.acknowledged_by = current_user.id
            n.acknowledged_at = now
            updated += 1

    if updated > 0:
        await db.commit()

    return {"success": True, "updated_count": updated}