import asyncio
import json
from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.audit import can_access_scoped_resource, get_allowed_department_ids
from app.database import get_db
from app.models import Dashboard, DashboardWidget, DataSource, Report, User
from app.query_engine import execute_dynamic_query
from app.report_schemas import (
    DashboardCreate,
    DashboardUpdate,
    PublishStatus,
    QueryConfig,
    StatusUpdateRequest,
    WidgetAddRequest,
    WidgetLayoutItem,
)
from app.security import (
    ensure_can_manage_scoped_resource,
    get_current_user,
    require_roles,
    resolve_scoped_department_id,
    write_audit_log,
)

router = APIRouter(prefix="/api/dashboards", tags=["Dashboards"])

MAX_CROSS_FILTERS = 10
MAX_CONCURRENT_WIDGET_QUERIES = 5


def _parse_cross_filters(raw: Optional[str]) -> list[dict[str, Any]]:
    if not raw or not raw.strip():
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="Geçersiz çapraz filtre JSON formatı.") from exc

    if not isinstance(parsed, list):
        raise HTTPException(status_code=400, detail="Çapraz filtreler bir liste olmalıdır.")

    cleaned: list[dict[str, Any]] = []
    for item in parsed[:MAX_CROSS_FILTERS]:
        if not isinstance(item, dict):
            continue
        col = str(item.get("column") or "").strip()
        val = item.get("value")
        if not col or val is None or (isinstance(val, str) and val.strip() == ""):
            continue
        raw_src = item.get("source_widget_id")
        try:
            src_id = int(raw_src) if raw_src is not None else None
        except (ValueError, TypeError):
            src_id = None
        cleaned.append({"column": col, "value": val, "source_widget_id": src_id})
    return cleaned


@router.get("")
async def list_dashboards(
    status_filter: Optional[PublishStatus] = Query(None, alias="status"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    stmt = (
        select(Dashboard)
        .options(selectinload(Dashboard.widgets))
        .order_by(Dashboard.id.asc())
    )

    if current_user.role == "viewer":
        stmt = stmt.where(Dashboard.status == "published")
    elif status_filter:
        stmt = stmt.where(Dashboard.status == status_filter)

    result = await db.execute(stmt)
    dashboards = [
        d
        for d in result.scalars().all()
        if can_access_scoped_resource(current_user, d.department_id, allowed_ids)
    ]
    return [
        {
            "id": d.id,
            "title": d.title,
            "description": d.description,
            "status": d.status or "published",
            "published_at": d.published_at.isoformat() if d.published_at else None,
            "department_id": d.department_id,
            "created_by": d.created_by,
            "widget_count": len(d.widgets),
        }
        for d in dashboards
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_dashboard(
    payload: DashboardCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    target_dept_id = resolve_scoped_department_id(
        getattr(payload, "department_id", None), current_user, allowed_ids
    )
    initial_status = payload.status or "draft"

    dashboard = Dashboard(
        title=payload.title.strip(),
        description=(payload.description or "").strip() or None,
        status=initial_status,
        published_at=datetime.utcnow() if initial_status == "published" else None,
        department_id=target_dept_id,
        created_by=current_user.id,
    )
    db.add(dashboard)
    await db.flush()

    await write_audit_log(
        db,
        action="dashboard.create",
        user=current_user,
        resource_type="dashboard",
        resource_id=dashboard.id,
        details={
            "title": dashboard.title,
            "status": dashboard.status,
            "department_id": dashboard.department_id,
        },
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(dashboard)
    return {
        "id": dashboard.id,
        "title": dashboard.title,
        "description": dashboard.description,
        "status": dashboard.status,
        "published_at": dashboard.published_at.isoformat() if dashboard.published_at else None,
        "department_id": dashboard.department_id,
        "created_by": dashboard.created_by,
        "widget_count": 0,
    }


@router.put("/{dashboard_id}")
async def update_dashboard(
    dashboard_id: int,
    payload: DashboardUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        dashboard.department_id,
        dashboard.created_by,
        allowed_ids,
        resource_label="panel",
    )

    if payload.title is not None:
        dashboard.title = payload.title.strip()
    if payload.description is not None:
        dashboard.description = payload.description.strip() or None
    if payload.status is not None and payload.status != dashboard.status:
        dashboard.status = payload.status
        if payload.status == "published":
            dashboard.published_at = datetime.utcnow()
    if "department_id" in payload.model_fields_set:
        dashboard.department_id = resolve_scoped_department_id(
            getattr(payload, "department_id", None), current_user, allowed_ids
        )

    await write_audit_log(
        db,
        action="dashboard.update",
        user=current_user,
        resource_type="dashboard",
        resource_id=dashboard.id,
        details={
            "title": dashboard.title,
            "status": dashboard.status,
            "department_id": dashboard.department_id,
        },
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(dashboard)
    return {
        "id": dashboard.id,
        "title": dashboard.title,
        "description": dashboard.description,
        "status": dashboard.status,
        "published_at": dashboard.published_at.isoformat() if dashboard.published_at else None,
        "department_id": dashboard.department_id,
        "created_by": dashboard.created_by,
    }


@router.patch("/{dashboard_id}/status")
async def update_dashboard_status(
    dashboard_id: int,
    payload: StatusUpdateRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """Panelin yayın durumunu (draft / published / archived) günceller."""
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        dashboard.department_id,
        dashboard.created_by,
        allowed_ids,
        resource_label="panel",
    )

    old_status = dashboard.status
    dashboard.status = payload.status
    if payload.status == "published":
        dashboard.published_at = datetime.utcnow()

    await write_audit_log(
        db,
        action="dashboard.status_change",
        user=current_user,
        resource_type="dashboard",
        resource_id=dashboard.id,
        details={"title": dashboard.title, "from_status": old_status, "to_status": payload.status},
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(dashboard)
    return {
        "id": dashboard.id,
        "title": dashboard.title,
        "description": dashboard.description,
        "status": dashboard.status,
        "published_at": dashboard.published_at.isoformat() if dashboard.published_at else None,
        "department_id": dashboard.department_id,
        "created_by": dashboard.created_by,
    }


@router.delete("/{dashboard_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_dashboard(
    dashboard_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        dashboard.department_id,
        dashboard.created_by,
        allowed_ids,
        resource_label="panel",
    )

    dashboard_title = dashboard.title
    await write_audit_log(
        db,
        action="dashboard.delete",
        user=current_user,
        resource_type="dashboard",
        resource_id=dashboard_id,
        details={"title": dashboard_title},
        request=request,
        commit=False,
    )
    await db.delete(dashboard)
    await db.commit()


@router.get("/{dashboard_id}/load")
async def load_dashboard_with_widgets(
    dashboard_id: int,
    global_date_from: Optional[str] = Query(None),
    global_date_to: Optional[str] = Query(None),
    force_refresh: bool = Query(False),
    cross_filters: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Dashboard)
        .options(
            selectinload(Dashboard.widgets)
            .selectinload(DashboardWidget.report)
            .selectinload(Report.datasource)
        )
        .where(Dashboard.id == dashboard_id)
    )
    result = await db.execute(stmt)
    dashboard = result.scalar_one_or_none()
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")

    if current_user.role == "viewer" and (dashboard.status or "published") != "published":
        raise HTTPException(status_code=403, detail="Bu panel henüz yayında değil.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, dashboard.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu panele erişim yetkiniz yok.")

    parsed_cross_filters = _parse_cross_filters(cross_filters)
    semaphore = asyncio.Semaphore(MAX_CONCURRENT_WIDGET_QUERIES)

    async def _fetch_single_widget(widget: DashboardWidget) -> dict:
        rep: Report = widget.report
        ds: Optional[DataSource] = rep.datasource if rep else None
        async with semaphore:
            try:
                if not rep or not ds:
                    raise HTTPException(status_code=404, detail="Bağlı rapor veya veri kaynağı bulunamadı.")
                if current_user.role == "viewer" and (rep.status or "published") != "published":
                    raise HTTPException(status_code=403, detail="Bu widget'a bağlı rapor henüz yayında değil.")
                if not can_access_scoped_resource(current_user, rep.department_id, allowed_ids):
                    raise HTTPException(status_code=403, detail="Bu rapora erişim yetkiniz yok.")
                if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
                    raise HTTPException(status_code=403, detail="Bu raporun veri kaynağına erişim yetkiniz yok.")

                config = QueryConfig(**rep.query_config)
                widget_cf = [
                    cf for cf in parsed_cross_filters if cf.get("source_widget_id") != widget.id
                ]
                query_res = await execute_dynamic_query(
                    ds,
                    config,
                    global_date_from=global_date_from,
                    global_date_to=global_date_to,
                    force_refresh=force_refresh,
                    user=current_user,
                    allowed_department_ids=allowed_ids,
                    cross_filters=widget_cf,
                )
                return {
                    "widget_id": widget.id,
                    "position": widget.position or {"x": 0, "y": 0, "w": 6, "h": 4},
                    "report": {
                        "id": rep.id,
                        "name": rep.name,
                        "description": rep.description,
                        "chart_type": rep.chart_type,
                        "status": rep.status or "published",
                        "datasource_name": ds.name,
                        "dimension_column": config.dimension_column,
                    },
                    "data": query_res,
                    "error": None,
                }
            except HTTPException as exc:
                return {
                    "widget_id": widget.id,
                    "position": widget.position or {"x": 0, "y": 0, "w": 6, "h": 4},
                    "report": {
                        "id": rep.id if rep else None,
                        "name": rep.name if rep else "Silinmiş Rapor",
                        "description": rep.description if rep else None,
                        "chart_type": rep.chart_type if rep else "table",
                        "status": rep.status if rep else "draft",
                        "datasource_name": ds.name if ds else "",
                        "dimension_column": None,
                    },
                    "data": None,
                    "error": exc.detail,
                }
            except Exception as exc:
                return {
                    "widget_id": widget.id,
                    "position": widget.position or {"x": 0, "y": 0, "w": 6, "h": 4},
                    "report": {
                        "id": rep.id if rep else None,
                        "name": rep.name if rep else "Hatalı Rapor",
                        "description": rep.description if rep else None,
                        "chart_type": rep.chart_type if rep else "table",
                        "status": rep.status if rep else "draft",
                        "datasource_name": ds.name if ds else "",
                        "dimension_column": None,
                    },
                    "data": None,
                    "error": str(exc),
                }

    sorted_widgets = sorted(
        dashboard.widgets,
        key=lambda w: ((w.position or {}).get("y", 0), (w.position or {}).get("x", 0), w.id),
    )
    widget_results = await asyncio.gather(*[_fetch_single_widget(w) for w in sorted_widgets])

    return {
        "id": dashboard.id,
        "title": dashboard.title,
        "description": dashboard.description,
        "status": dashboard.status or "published",
        "published_at": dashboard.published_at.isoformat() if dashboard.published_at else None,
        "department_id": dashboard.department_id,
        "created_by": dashboard.created_by,
        "widgets": widget_results,
    }


@router.post("/{dashboard_id}/widgets", status_code=status.HTTP_201_CREATED)
async def add_widget_to_dashboard(
    dashboard_id: int,
    payload: WidgetAddRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        dashboard.department_id,
        dashboard.created_by,
        allowed_ids,
        resource_label="panel",
    )

    rep_stmt = (
        select(Report)
        .options(selectinload(Report.datasource))
        .where(Report.id == payload.report_id)
    )
    report = (await db.execute(rep_stmt)).scalar_one_or_none()
    if not report:
        raise HTTPException(status_code=404, detail="Eklenecek rapor bulunamadı.")
    if (report.status or "published") == "archived":
        raise HTTPException(status_code=400, detail="Arşivlenmiş bir rapor panele eklenemez.")
    if not can_access_scoped_resource(current_user, report.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu rapora erişim yetkiniz yok.")
    if report.datasource and not can_access_scoped_resource(
        current_user, report.datasource.department_id, allowed_ids
    ):
        raise HTTPException(status_code=403, detail="Bu raporun veri kaynağına erişim yetkiniz yok.")

    widget = DashboardWidget(
        dashboard_id=dashboard_id,
        report_id=payload.report_id,
        position=payload.position,
    )
    db.add(widget)
    await db.flush()

    await write_audit_log(
        db,
        action="dashboard.widget.add",
        user=current_user,
        resource_type="dashboard",
        resource_id=dashboard_id,
        details={"widget_id": widget.id, "report_id": payload.report_id},
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(widget)
    return {"widget_id": widget.id, "report_id": widget.report_id, "position": widget.position}


@router.put("/{dashboard_id}/layout")
async def update_dashboard_layout(
    dashboard_id: int,
    items: list[WidgetLayoutItem] = Body(..., max_length=50),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        dashboard.department_id,
        dashboard.created_by,
        allowed_ids,
        resource_label="panel",
    )

    for item in items:
        widget = await db.get(DashboardWidget, item.widget_id)
        if widget and widget.dashboard_id == dashboard_id:
            widget.position = item.position
    await db.commit()
    return {"success": True}


@router.delete("/{dashboard_id}/widgets/{widget_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_widget_from_dashboard(
    dashboard_id: int,
    widget_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        dashboard.department_id,
        dashboard.created_by,
        allowed_ids,
        resource_label="panel",
    )

    widget = await db.get(DashboardWidget, widget_id)
    if not widget or widget.dashboard_id != dashboard_id:
        raise HTTPException(status_code=404, detail="Widget bulunamadı.")

    await write_audit_log(
        db,
        action="dashboard.widget.remove",
        user=current_user,
        resource_type="dashboard",
        resource_id=dashboard_id,
        details={"widget_id": widget_id, "report_id": widget.report_id},
        request=request,
        commit=False,
    )
    await db.delete(widget)
    await db.commit()