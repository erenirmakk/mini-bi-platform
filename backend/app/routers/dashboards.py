import asyncio
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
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
    QueryConfig,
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


@router.get("")
async def list_dashboards(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    stmt = (
        select(Dashboard)
        .options(selectinload(Dashboard.widgets))
        .order_by(Dashboard.id.asc())
    )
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

    dashboard = Dashboard(
        title=payload.title.strip(),
        description=(payload.description or "").strip() or None,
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
        details={"title": dashboard.title, "department_id": dashboard.department_id},
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(dashboard)
    return {
        "id": dashboard.id,
        "title": dashboard.title,
        "description": dashboard.description,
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
        details={"title": dashboard.title, "department_id": dashboard.department_id},
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(dashboard)
    return {
        "id": dashboard.id,
        "title": dashboard.title,
        "description": dashboard.description,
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

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, dashboard.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu panele erişim yetkiniz yok.")

    async def _fetch_single_widget(widget: DashboardWidget) -> dict:
        rep: Report = widget.report
        ds: Optional[DataSource] = rep.datasource if rep else None
        try:
            if not rep or not ds:
                raise HTTPException(status_code=404, detail="Bağlı rapor veya veri kaynağı bulunamadı.")
            if not can_access_scoped_resource(current_user, rep.department_id, allowed_ids):
                raise HTTPException(status_code=403, detail="Bu rapora erişim yetkiniz yok.")
            if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
                raise HTTPException(status_code=403, detail="Bu raporun veri kaynağına erişim yetkiniz yok.")

            config = QueryConfig(**rep.query_config)
            query_res = await execute_dynamic_query(
                ds,
                config,
                global_date_from=global_date_from,
                global_date_to=global_date_to,
                force_refresh=force_refresh,
                user=current_user,
            )
            return {
                "widget_id": widget.id,
                "position": widget.position or {"x": 0, "y": 0, "w": 6, "h": 4},
                "report": {
                    "id": rep.id,
                    "name": rep.name,
                    "description": rep.description,
                    "chart_type": rep.chart_type,
                    "datasource_name": ds.name,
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
                    "datasource_name": ds.name if ds else "",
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
                    "datasource_name": ds.name if ds else "",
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
    items: list[WidgetLayoutItem],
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