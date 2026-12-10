import asyncio
import io
from typing import Literal, Optional

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.audit import can_access_scoped_resource, get_allowed_department_ids, log_audit
from app.database import get_db
from app.models import DataSource, Report, User
from app.query_engine import execute_drilldown_query, execute_dynamic_query
from app.report_schemas import (
    QueryConfig,
    ReportCreate,
    ReportDrillDownRequest,
    ReportExecuteRequest,
    ReportOut,
    ReportPreviewRequest,
    ReportUpdate,
)
from app.security import (
    ensure_can_manage_scoped_resource,
    get_current_user,
    require_roles,
    resolve_scoped_department_id,
)

router = APIRouter(prefix="/api/reports", tags=["Reports"])


def _report_to_out(rep: Report) -> ReportOut:
    return ReportOut(
        id=rep.id,
        name=rep.name,
        description=rep.description,
        datasource_id=rep.datasource_id,
        datasource_name=rep.datasource.name if rep.datasource else None,
        chart_type=rep.chart_type,
        query_config=rep.query_config,
        department_id=rep.department_id,
        created_by=rep.created_by,
        created_at=rep.created_at,
    )


async def _get_authorized_report_and_datasource(
    db: AsyncSession,
    report_id: int,
    current_user: User,
) -> tuple[Report, DataSource, Optional[set[int]]]:
    """Raporu ve bağlı veri kaynağını birlikte yükleyip her ikisinin de birim yetkisini doğrular."""
    stmt = select(Report).options(selectinload(Report.datasource)).where(Report.id == report_id)
    report = (await db.execute(stmt)).scalar_one_or_none()
    if not report:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, report.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu rapora erişim yetkiniz yok.")

    ds = report.datasource or await db.get(DataSource, report.datasource_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Bağlı veri kaynağı bulunamadı.")

    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(
            status_code=403,
            detail="Bu raporun kullandığı veri kaynağına erişim yetkiniz yok.",
        )

    return report, ds, allowed_ids


@router.get("", response_model=list[ReportOut])
async def list_reports(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    stmt = select(Report).options(selectinload(Report.datasource)).order_by(Report.created_at.desc())
    result = await db.execute(stmt)
    return [
        _report_to_out(r)
        for r in result.scalars().all()
        if can_access_scoped_resource(current_user, r.department_id, allowed_ids)
        and (
            r.datasource is None
            or can_access_scoped_resource(current_user, r.datasource.department_id, allowed_ids)
        )
    ]


@router.get("/{report_id}", response_model=ReportOut)
async def get_report(
    report_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report, _, _ = await _get_authorized_report_and_datasource(db, report_id, current_user)
    return _report_to_out(report)


@router.post("/preview")
async def preview_report(
    payload: ReportPreviewRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await db.get(DataSource, payload.datasource_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağını sorgulama yetkiniz yok.")

    try:
        data = await execute_dynamic_query(
            ds,
            payload.query_config,
            force_refresh=payload.force_refresh,
            user=current_user,
        )
        return {"chart_type": payload.chart_type, **data}
    except HTTPException:
        raise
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

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağına erişim yetkiniz yok.")

    target_dept_id = resolve_scoped_department_id(payload.department_id, current_user, allowed_ids)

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
    await log_audit(
        db,
        action="report.create",
        user=current_user,
        resource_type="report",
        resource_id=report.id,
        details={"name": report.name, "chart_type": report.chart_type, "department_id": report.department_id},
        request=request,
    )
    await db.commit()
    await db.refresh(report)
    report.datasource = ds
    return _report_to_out(report)


@router.put("/{report_id}", response_model=ReportOut)
async def update_report(
    report_id: int,
    payload: ReportUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    stmt = select(Report).options(selectinload(Report.datasource)).where(Report.id == report_id)
    report = (await db.execute(stmt)).scalar_one_or_none()
    if not report:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        report.department_id,
        report.created_by,
        allowed_ids,
        resource_label="rapor",
    )

    if payload.name is not None:
        report.name = payload.name
    if payload.description is not None:
        report.description = payload.description
    if payload.datasource_id is not None:
        ds = await db.get(DataSource, payload.datasource_id)
        if not ds:
            raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")
        if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
            raise HTTPException(status_code=403, detail="Seçilen veri kaynağına erişim yetkiniz yok.")
        report.datasource_id = payload.datasource_id
        report.datasource = ds
    if payload.chart_type is not None:
        report.chart_type = payload.chart_type
    if payload.query_config is not None:
        report.query_config = payload.query_config.model_dump()
    if "department_id" in payload.model_fields_set:
        report.department_id = resolve_scoped_department_id(
            payload.department_id, current_user, allowed_ids
        )

    await log_audit(
        db,
        action="report.update",
        user=current_user,
        resource_type="report",
        resource_id=report.id,
        details={"name": report.name, "department_id": report.department_id},
        request=request,
    )
    await db.commit()
    await db.refresh(report)
    return _report_to_out(report)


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

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        report.department_id,
        report.created_by,
        allowed_ids,
        resource_label="rapor",
    )

    rep_name = report.name
    await db.delete(report)
    await log_audit(
        db,
        action="report.delete",
        user=current_user,
        resource_type="report",
        resource_id=report_id,
        details={"name": rep_name},
        request=request,
    )
    await db.commit()


@router.post("/{report_id}/execute")
async def execute_saved_report(
    report_id: int,
    payload: ReportExecuteRequest = ReportExecuteRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report, ds, _ = await _get_authorized_report_and_datasource(db, report_id, current_user)

    try:
        config = QueryConfig(**report.query_config)
        data = await execute_dynamic_query(
            ds,
            config,
            global_date_from=payload.global_date_from,
            global_date_to=payload.global_date_to,
            force_refresh=payload.force_refresh,
            user=current_user,
        )
        return {"report_id": report.id, "name": report.name, "chart_type": report.chart_type, **data}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/{report_id}/drilldown")
async def drilldown_saved_report(
    report_id: int,
    payload: ReportDrillDownRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Grafikteki seçili kategoriye (boyut değerine) ait ham tablo kayıtlarını getirir."""
    report, ds, _ = await _get_authorized_report_and_datasource(db, report_id, current_user)

    try:
        config = QueryConfig(**report.query_config)
        result = await execute_drilldown_query(
            ds,
            config,
            dimension_value=payload.dimension_value,
            global_date_from=payload.global_date_from,
            global_date_to=payload.global_date_to,
            limit=payload.limit,
            user=current_user,
        )
        return {"report_id": report.id, "report_name": report.name, **result}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/{report_id}/drilldown/export")
async def export_drilldown_data(
    report_id: int,
    payload: ReportDrillDownRequest,
    request: Request,
    format: Literal["csv", "xlsx"] = Query("xlsx"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Detaya inilen alt kayıtları CSV veya Excel (.xlsx) dosyası olarak indirir."""
    report, ds, _ = await _get_authorized_report_and_datasource(db, report_id, current_user)

    try:
        config = QueryConfig(**report.query_config)
        result = await execute_drilldown_query(
            ds,
            config,
            dimension_value=payload.dimension_value,
            global_date_from=payload.global_date_from,
            global_date_to=payload.global_date_to,
            limit=2000,
            user=current_user,
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    await log_audit(
        db,
        action="report.drilldown_export",
        user=current_user,
        resource_type="report",
        resource_id=report.id,
        details={
            "name": report.name,
            "dimension_value": str(payload.dimension_value),
            "format": format,
        },
        request=request,
        commit=True,
    )

    rows = result["rows"]
    col_names = [c["name"] for c in result["columns"]]
    df = pd.DataFrame(rows) if rows else pd.DataFrame(columns=col_names)
    safe_filename = f"detay_rapor_{report.id}"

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
            df.to_excel(writer, index=False, sheet_name="Detay Kayitlar")
        excel_buffer.seek(0)
        return excel_buffer

    excel_stream = await asyncio.to_thread(_build_excel)
    return StreamingResponse(
        excel_stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}.xlsx"'},
    )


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
    report, ds, _ = await _get_authorized_report_and_datasource(db, report_id, current_user)

    try:
        config = QueryConfig(**report.query_config)
        result = await execute_dynamic_query(
            ds,
            config,
            global_date_from=global_date_from,
            global_date_to=global_date_to,
            user=current_user,
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    await log_audit(
        db,
        action="report.export",
        user=current_user,
        resource_type="report",
        resource_id=report.id,
        details={"name": report.name, "format": format},
        request=request,
        commit=True,
    )

    rows = result["rows"]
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