import asyncio
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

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
from app.security import get_current_user

router = APIRouter(prefix="/api/dashboards", tags=["Dashboards"])


def _ensure_can_manage(user: User, dashboard: Dashboard) -> None:
    if user.role in ("admin", "analyst") or dashboard.created_by == user.id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Bu paneli düzenleme veya silme yetkiniz bulunmuyor.",
    )


@router.get("")
async def list_dashboards(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    stmt = (
        select(Dashboard)
        .options(selectinload(Dashboard.widgets))
        .order_by(Dashboard.id.asc())
    )
    result = await db.execute(stmt)
    dashboards = result.scalars().all()
    return [
        {
            "id": d.id,
            "title": d.title,
            "description": d.description,
            "created_by": d.created_by,
            "widget_count": len(d.widgets),
        }
        for d in dashboards
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_dashboard(
    payload: DashboardCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dashboard = Dashboard(
        title=payload.title.strip(),
        description=(payload.description or "").strip() or None,
        created_by=current_user.id,
    )
    db.add(dashboard)
    await db.commit()
    await db.refresh(dashboard)
    return {
        "id": dashboard.id,
        "title": dashboard.title,
        "description": dashboard.description,
        "created_by": dashboard.created_by,
        "widget_count": 0,
    }


@router.put("/{dashboard_id}")
async def update_dashboard(
    dashboard_id: int,
    payload: DashboardUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")
    _ensure_can_manage(current_user, dashboard)

    if payload.title is not None:
        dashboard.title = payload.title.strip()
    if payload.description is not None:
        dashboard.description = payload.description.strip() or None

    await db.commit()
    await db.refresh(dashboard)
    return {
        "id": dashboard.id,
        "title": dashboard.title,
        "description": dashboard.description,
        "created_by": dashboard.created_by,
    }


@router.delete("/{dashboard_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_dashboard(
    dashboard_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")
    _ensure_can_manage(current_user, dashboard)

    await db.delete(dashboard)
    await db.commit()


@router.get("/{dashboard_id}/load")
async def load_dashboard_with_widgets(
    dashboard_id: int,
    global_date_from: Optional[str] = Query(None),
    global_date_to: Optional[str] = Query(None),
    force_refresh: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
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

    async def _fetch_single_widget(widget: DashboardWidget) -> dict:
        rep: Report = widget.report
        ds: DataSource = rep.datasource
        try:
            config = QueryConfig(**rep.query_config)
            query_res = await execute_dynamic_query(
                ds,
                config,
                global_date_from=global_date_from,
                global_date_to=global_date_to,
                force_refresh=force_refresh,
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
        except Exception as exc:
            return {
                "widget_id": widget.id,
                "position": widget.position or {"x": 0, "y": 0, "w": 6, "h": 4},
                "report": {
                    "id": rep.id,
                    "name": rep.name,
                    "description": rep.description,
                    "chart_type": rep.chart_type,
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
        "created_by": dashboard.created_by,
        "widgets": widget_results,
    }


@router.post("/{dashboard_id}/widgets", status_code=status.HTTP_201_CREATED)
async def add_widget_to_dashboard(
    dashboard_id: int,
    payload: WidgetAddRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")
    _ensure_can_manage(current_user, dashboard)

    report = await db.get(Report, payload.report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Eklenecek rapor bulunamadı.")

    widget = DashboardWidget(
        dashboard_id=dashboard_id,
        report_id=payload.report_id,
        position=payload.position,
    )
    db.add(widget)
    await db.commit()
    await db.refresh(widget)
    return {"widget_id": widget.id, "report_id": widget.report_id, "position": widget.position}


@router.put("/{dashboard_id}/layout")
async def update_dashboard_layout(
    dashboard_id: int,
    items: list[WidgetLayoutItem],
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")
    _ensure_can_manage(current_user, dashboard)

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
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    dashboard = await db.get(Dashboard, dashboard_id)
    if not dashboard:
        raise HTTPException(status_code=404, detail="Dashboard bulunamadı.")
    _ensure_can_manage(current_user, dashboard)

    widget = await db.get(DashboardWidget, widget_id)
    if not widget or widget.dashboard_id != dashboard_id:
        raise HTTPException(status_code=404, detail="Widget bulunamadı.")
    await db.delete(widget)
    await db.commit()