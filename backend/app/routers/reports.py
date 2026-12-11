import asyncio
import io
import json
from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.audit import can_access_scoped_resource, get_allowed_department_ids, log_audit
from app.database import get_db
from app.models import DataSource, Report, User
from app.query_engine import _strip_column_prefix, execute_drilldown_query, execute_dynamic_query
from app.report_schemas import (
    PublishStatus,
    QueryConfig,
    ReportCreate,
    ReportDrillDownRequest,
    ReportExecuteRequest,
    ReportOut,
    ReportPreviewRequest,
    ReportUpdate,
    StatusUpdateRequest,
)
from app.security import (
    ensure_can_manage_scoped_resource,
    get_current_user,
    require_roles,
    resolve_scoped_department_id,
)
from app.query_engine import (
    _strip_column_prefix,
    analyze_join_cardinality,
    execute_drilldown_query,
    execute_dynamic_query,
)
from app.report_schemas import (
    JoinSpec,
    PublishStatus,
    QueryConfig,
    ReportCreate,
    ReportDrillDownRequest,
    ReportExecuteRequest,
    ReportOut,
    ReportPreviewRequest,
    ReportUpdate,
    StatusUpdateRequest,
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
        status=rep.status or "published",
        published_at=rep.published_at,
        department_id=rep.department_id,
        created_by=rep.created_by,
        created_at=rep.created_at,
    )


async def _get_authorized_report_and_datasource(
    db: AsyncSession,
    report_id: int,
    current_user: User,
) -> tuple[Report, DataSource, Optional[set[int]]]:
    """Raporu ve bağlı veri kaynağını birlikte yükleyip birim ve yayın durumu yetkisini doğrular."""
    stmt = select(Report).options(selectinload(Report.datasource)).where(Report.id == report_id)
    report = (await db.execute(stmt)).scalar_one_or_none()
    if not report:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı.")

    if current_user.role == "viewer" and (report.status or "published") != "published":
        raise HTTPException(status_code=403, detail="Bu rapor henüz yayında değil.")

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


def _parse_cross_filters_param(raw: Optional[str]) -> list[dict[str, Any]]:
    if not raw or not raw.strip():
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Geçersiz cross_filters JSON formatı.")

    if not isinstance(parsed, list):
        raise HTTPException(status_code=400, detail="cross_filters bir liste olmalıdır.")

    cleaned: list[dict[str, Any]] = []
    for item in parsed:
        if isinstance(item, dict) and item.get("column") is not None and "value" in item:
            entry: dict[str, Any] = {
                "column": str(item["column"]),
                "value": item["value"],
            }
            if "source_widget_id" in item:
                entry["source_widget_id"] = item["source_widget_id"]
            cleaned.append(entry)
    return cleaned


def _build_export_dataframe(result: dict[str, Any]) -> pd.DataFrame:
    rows: list[dict[str, Any]] = result.get("rows") or []
    dim_label = result.get("dimension_label")
    metric_label = result.get("metric_label")
    series_list = result.get("series") or []

    rename_map: dict[str, str] = {}
    if dim_label:
        rename_map["dimension_value"] = _strip_column_prefix(dim_label)
    if metric_label:
        rename_map["metric_value"] = _strip_column_prefix(metric_label)

    series_keys: list[str] = []
    for s in series_list:
        if isinstance(s, dict) and s.get("key"):
            s_key = str(s["key"])
            series_keys.append(s_key)
            if s.get("label"):
                rename_map[s_key] = _strip_column_prefix(s["label"])

    if not rows:
        fallback_cols: list[str] = []
        if dim_label:
            fallback_cols.append("dimension_value")
        fallback_cols.extend(series_keys or ["metric_value"])
        return pd.DataFrame(columns=fallback_cols).rename(columns=rename_map)

    df = pd.DataFrame(rows)

    internal_cols = [c for c in df.columns if str(c).startswith("_")]
    if internal_cols:
        df = df.drop(columns=internal_cols)

    if series_keys:
        ordered_cols: list[str] = []
        if "dimension_value" in df.columns:
            ordered_cols.append("dimension_value")
        ordered_cols.extend(k for k in series_keys if k in df.columns)
        if result.get("series_column") and "metric_value" in df.columns and "metric_value" not in ordered_cols:
            ordered_cols.append("metric_value")
            rename_map["metric_value"] = f"Toplam ({metric_label})" if metric_label else "Toplam"
        df = df[ordered_cols]
    elif "dimension_value" in df.columns:
        other_cols = [c for c in df.columns if c != "dimension_value"]
        df = df[["dimension_value", *other_cols]]

    return df.rename(columns=rename_map)


def _dataframe_to_styled_excel(
    df: pd.DataFrame,
    sheet_name: str,
    filter_rows: Optional[list[tuple[str, str]]] = None,
) -> io.BytesIO:
    safe_sheet = (sheet_name or "Rapor Verisi")[:31]
    excel_buffer = io.BytesIO()

    with pd.ExcelWriter(excel_buffer, engine="openpyxl") as writer:
        df.to_excel(writer, index=False, sheet_name=safe_sheet)
        ws = writer.sheets[safe_sheet]

        header_fill = PatternFill(start_color="0B2E59", end_color="0B2E59", fill_type="solid")
        header_font = Font(color="FFFFFF", bold=True, size=10)
        header_align = Alignment(horizontal="left", vertical="center")

        ws.freeze_panes = "A2"
        ws.row_dimensions[1].height = 24

        for col_idx, col_name in enumerate(df.columns, start=1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = header_align

            is_numeric = pd.api.types.is_numeric_dtype(df[col_name])
            max_len = len(str(col_name))

            for row_idx in range(2, len(df) + 2):
                val_cell = ws.cell(row=row_idx, column=col_idx)
                val = val_cell.value
                if val is not None:
                    max_len = max(max_len, len(str(val)))
                if is_numeric and isinstance(val, (int, float)):
                    val_cell.number_format = "#,##0" if isinstance(val, int) else "#,##0.##"

            ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 4, 12), 48)

        if filter_rows:
            filter_df = pd.DataFrame(filter_rows, columns=["Filtre Türü", "Uygulanan Değer"])
            filter_df.to_excel(writer, index=False, sheet_name="Uygulanan Filtreler")
            f_ws = writer.sheets["Uygulanan Filtreler"]
            f_ws.freeze_panes = "A2"
            for col_idx, col_name in enumerate(filter_df.columns, start=1):
                f_cell = f_ws.cell(row=1, column=col_idx)
                f_cell.fill = header_fill
                f_cell.font = header_font
                f_ws.column_dimensions[get_column_letter(col_idx)].width = 36

    excel_buffer.seek(0)
    return excel_buffer


@router.get("", response_model=list[ReportOut])
async def list_reports(
    status_filter: Optional[PublishStatus] = Query(None, alias="status"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    stmt = select(Report).options(selectinload(Report.datasource)).order_by(Report.created_at.desc())

    if current_user.role == "viewer":
        stmt = stmt.where(Report.status == "published")
    elif status_filter:
        stmt = stmt.where(Report.status == status_filter)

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
            allowed_department_ids=allowed_ids,
        )
        return {"chart_type": payload.chart_type, **data}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

class JoinAnalysisRequest(BaseModel):
    datasource_id: int
    schema_name: str
    table_name: str
    existing_joins: list[JoinSpec] = []
    candidate_join: JoinSpec


@router.post("/analyze-join")
async def analyze_report_join(
    payload: JoinAnalysisRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """JOIN Sihirbazı için iki tablo arasındaki kardinalite, eşleşme oranı ve fan-out riskini analiz eder."""
    ds = await db.get(DataSource, payload.datasource_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağını analiz etme yetkiniz yok.")

    try:
        return await analyze_join_cardinality(
            ds,
            schema_name=payload.schema_name,
            table_name=payload.table_name,
            candidate_join=payload.candidate_join,
            existing_joins=payload.existing_joins,
            user=current_user,
            allowed_department_ids=allowed_ids,
        )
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
    initial_status = payload.status or "draft"

    report = Report(
        name=payload.name,
        description=payload.description,
        datasource_id=payload.datasource_id,
        chart_type=payload.chart_type,
        query_config=payload.query_config.model_dump(),
        status=initial_status,
        published_at=datetime.utcnow() if initial_status == "published" else None,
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
        details={
            "name": report.name,
            "chart_type": report.chart_type,
            "status": report.status,
            "department_id": report.department_id,
        },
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
    if payload.status is not None and payload.status != report.status:
        report.status = payload.status
        if payload.status == "published":
            report.published_at = datetime.utcnow()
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
        details={"name": report.name, "status": report.status, "department_id": report.department_id},
        request=request,
    )
    await db.commit()
    await db.refresh(report)
    return _report_to_out(report)


@router.patch("/{report_id}/status", response_model=ReportOut)
async def update_report_status(
    report_id: int,
    payload: StatusUpdateRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """Raporun yayın durumunu (draft / published / archived) günceller."""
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

    old_status = report.status
    report.status = payload.status
    if payload.status == "published":
        report.published_at = datetime.utcnow()

    await log_audit(
        db,
        action="report.status_change",
        user=current_user,
        resource_type="report",
        resource_id=report.id,
        details={"name": report.name, "from_status": old_status, "to_status": payload.status},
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
    report, ds, allowed_ids = await _get_authorized_report_and_datasource(db, report_id, current_user)

    try:
        config = QueryConfig(**report.query_config)
        data = await execute_dynamic_query(
            ds,
            config,
            global_date_from=payload.global_date_from,
            global_date_to=payload.global_date_to,
            force_refresh=payload.force_refresh,
            user=current_user,
            allowed_department_ids=allowed_ids,
            cross_filters=[cf.model_dump() for cf in payload.cross_filters] if payload.cross_filters else None,
        )
        return {
            "report_id": report.id,
            "name": report.name,
            "chart_type": report.chart_type,
            "status": report.status,
            **data,
        }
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
    report, ds, allowed_ids = await _get_authorized_report_and_datasource(db, report_id, current_user)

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
            allowed_department_ids=allowed_ids,
            cross_filters=[cf.model_dump() for cf in payload.cross_filters],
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
    report, ds, allowed_ids = await _get_authorized_report_and_datasource(db, report_id, current_user)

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
            allowed_department_ids=allowed_ids,
            cross_filters=[cf.model_dump() for cf in payload.cross_filters],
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

    filter_rows: list[tuple[str, str]] = [("Seçili Kategori", str(payload.dimension_value))]
    if payload.global_date_from:
        filter_rows.append(("Başlangıç Tarihi", payload.global_date_from))
    if payload.global_date_to:
        filter_rows.append(("Bitiş Tarihi", payload.global_date_to))
    for cf in payload.cross_filters:
        filter_rows.append((f"Çapraz Filtre ({_strip_column_prefix(cf.column)})", str(cf.value)))

    excel_stream = await asyncio.to_thread(
        _dataframe_to_styled_excel, df, "Detay Kayitlar", filter_rows
    )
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
    cross_filters: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report, ds, allowed_ids = await _get_authorized_report_and_datasource(db, report_id, current_user)
    parsed_cross_filters = _parse_cross_filters_param(cross_filters)

    try:
        config = QueryConfig(**report.query_config)
        query_kwargs: dict[str, Any] = {
            "global_date_from": global_date_from,
            "global_date_to": global_date_to,
            "user": current_user,
            "allowed_department_ids": allowed_ids,
        }
        if parsed_cross_filters:
            query_kwargs["cross_filters"] = parsed_cross_filters

        result = await execute_dynamic_query(ds, config, **query_kwargs)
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
        details={
            "name": report.name,
            "format": format,
            "cross_filters_count": len(parsed_cross_filters),
        },
        request=request,
        commit=True,
    )

    df = _build_export_dataframe(result)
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

    filter_rows: list[tuple[str, str]] = []
    if global_date_from:
        filter_rows.append(("Başlangıç Tarihi", global_date_from))
    if global_date_to:
        filter_rows.append(("Bitiş Tarihi", global_date_to))
    for cf in parsed_cross_filters:
        filter_rows.append((f"Çapraz Filtre ({_strip_column_prefix(cf['column'])})", str(cf["value"])))

    excel_stream = await asyncio.to_thread(
        _dataframe_to_styled_excel, df, "Rapor Verisi", filter_rows or None
    )
    return StreamingResponse(
        excel_stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}.xlsx"'},
    )