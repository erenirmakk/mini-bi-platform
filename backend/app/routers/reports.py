import asyncio
import io
from typing import Literal, Optional

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import DataSource, Report, User
from app.query_engine import execute_dynamic_query
from app.report_schemas import (
    QueryConfig,
    ReportCreate,
    ReportExecuteRequest,
    ReportOut,
    ReportPreviewRequest,
    ReportUpdate,
)
from app.security import (
    apply_department_scope,
    check_department_access,
    get_current_user,
    require_roles,
    resolve_target_department_id,
    write_audit_log,
)

router = APIRouter(prefix="/api/reports", tags=["Reports"])


@router.get("", response_model=list[ReportOut])
async def list_reports(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = apply_department_scope(select(Report), Report, current_user)
    stmt = stmt.order_by(Report.created_at.desc())
    result = await db.execute(stmt)
    return result.scalars().all()


@router.get("/{report_id}", response_model=ReportOut)
async def get_report(
    report_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report = await db.get(Report, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı.")
    check_department_access(report.department_id, current_user)
    return report


@router.post("/preview")
async def preview_report(
    payload: ReportPreviewRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await db.get(DataSource, payload.datasource_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")
    check_department_access(ds.department_id, current_user)

    try:
        data = await execute_dynamic_query(ds, payload.query_config, force_refresh=payload.force_refresh)
        return {"chart_type": payload.chart_type, **data}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
async def create_report(
    payload: ReportCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await db.get(DataSource, payload.datasource_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")
    check_department_access(ds.department_id, current_user)

    target_dept_id = resolve_target_department_id(
        getattr(payload, "department_id", None), current_user
    )

    report = Report(
        name=payload.name,
        description=payload.description,
        datasource_id=payload.datasource_id,
        chart_type=payload.chart_type,
        query_config=payload.query_config.model_dump(),
        department_id=target_dept_id,
        created_by=current_user.id,
    )
    db.add(report)
    await db.flush()

    await write_audit_log(
        db,
        action="report.create",
        user=current_user,
        resource_type="report",
        resource_id=report.id,
        details={
            "name": report.name,
            "datasource_id": report.datasource_id,
            "chart_type": report.chart_type,
            "department_id": report.department_id,
        },
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(report)
    return report


@router.put("/{report_id}", response_model=ReportOut)
async def update_report(
    report_id: int,
    payload: ReportUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    report = await db.get(Report, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı.")
    check_department_access(report.department_id, current_user)

    if payload.name is not None:
        report.name = payload.name
    if payload.description is not None:
        report.description = payload.description
    if payload.datasource_id is not None:
        new_ds = await db.get(DataSource, payload.datasource_id)
        if not new_ds:
            raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")
        check_department_access(new_ds.department_id, current_user)
        report.datasource_id = payload.datasource_id
    if payload.chart_type is not None:
        report.chart_type = payload.chart_type
    if payload.query_config is not None:
        report.query_config = payload.query_config.model_dump()
    if "department_id" in payload.model_fields_set:
        report.department_id = resolve_target_department_id(
            getattr(payload, "department_id", None), current_user
        )

    await write_audit_log(
        db,
        action="report.update",
        user=current_user,
        resource_type="report",
        resource_id=report.id,
        details={"name": report.name, "department_id": report.department_id},
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(report)
    return report


@router.delete("/{report_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_report(
    report_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    report = await db.get(Report, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı.")
    check_department_access(report.department_id, current_user)

    report_name = report.name
    await write_audit_log(
        db,
        action="report.delete",
        user=current_user,
        resource_type="report",
        resource_id=report_id,
        details={"name": report_name},
        request=request,
        commit=False,
    )
    await db.delete(report)
    await db.commit()


@router.post("/{report_id}/execute")
async def execute_saved_report(
    report_id: int,
    payload: ReportExecuteRequest = ReportExecuteRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report = await db.get(Report, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı.")
    check_department_access(report.department_id, current_user)

    ds = await db.get(DataSource, report.datasource_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")
    check_department_access(ds.department_id, current_user)

    try:
        config = QueryConfig(**report.query_config)
        data = await execute_dynamic_query(
            ds,
            config,
            global_date_from=payload.global_date_from,
            global_date_to=payload.global_date_to,
            force_refresh=payload.force_refresh,
        )
        return {"report_id": report.id, "name": report.name, "chart_type": report.chart_type, **data}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/{report_id}/export")
async def export_report_data(
    report_id: int,
    request: Request,
    format: Literal["csv", "xlsx"] = Query("csv"),
    global_date_from: Optional[str] = Query(None),
    global_date_to: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report = await db.get(Report, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı.")
    check_department_access(report.department_id, current_user)

    ds = await db.get(DataSource, report.datasource_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")
    check_department_access(ds.department_id, current_user)

    config = QueryConfig(**report.query_config)
    result = await execute_dynamic_query(
        ds, config, global_date_from=global_date_from, global_date_to=global_date_to
    )

    rows = result["rows"]
    await write_audit_log(
        db,
        action="report.export",
        user=current_user,
        resource_type="report",
        resource_id=report.id,
        details={
            "name": report.name,
            "format": format,
            "row_count": len(rows),
            "global_date_from": global_date_from,
            "global_date_to": global_date_to,
        },
        request=request,
        commit=True,
    )

    df = pd.DataFrame(rows) if rows else pd.DataFrame(columns=["dimension_value", "metric_value"])
    rename_map = {}
    if "dimension_value" in df.columns and result.get("dimension_label"):
        rename_map["dimension_value"] = result["dimension_label"]
    if "metric_value" in df.columns and result.get("metric_label"):
        rename_map["metric_value"] = result["metric_label"]
    df = df.rename(columns=rename_map)

    safe_filename = f"rapor_{report.id}"

    if format == "csv":
        csv_buffer = io.StringIO()
        df.to_csv(csv_buffer, index=False, encoding="utf-8-sig")
        csv_buffer.seek(0)
        return StreamingResponse(
            iter([csv_buffer.getvalue()]),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{safe_filename}.csv"'},
        )

    def _build_excel() -> io.BytesIO:
        excel_buffer = io.BytesIO()
        with pd.ExcelWriter(excel_buffer, engine="openpyxl") as writer:
            df.to_excel(writer, index=False, sheet_name="Rapor Verisi")
        excel_buffer.seek(0)
        return excel_buffer

    excel_stream = await asyncio.to_thread(_build_excel)
    return StreamingResponse(
        excel_stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}.xlsx"'},
    )