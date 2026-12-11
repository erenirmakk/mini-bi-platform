import asyncio
import json
import time
from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import can_access_scoped_resource, get_allowed_department_ids, log_audit
from app.connectors import (
    MAX_UPLOAD_FILE_BYTES,
    FileConnector,
    NewsWebConnector,
    PostgresConnector,
    RestApiConnector,
    drop_staging_tables,
    fetch_staging_rows,
    get_connector,
    invalidate_datasource_cache,
    preview_staging_transforms,
    rerun_staging_transforms,
)
from app.database import get_db
from app.models import Dashboard, DashboardWidget, DataSource, IngestionRun, Report, User
from app.query_engine import execute_distinct_values, execute_table_preview
from app.schemas import (
    DataSourceCreate,
    DataSourceOut,
    DataSourceTestRequest,
    DataSourceUpdate,
    TableSchema,
)
from app.security import (
    encrypt_secret,
    ensure_can_manage_scoped_resource,
    get_current_user,
    require_roles,
    resolve_scoped_department_id,
)
from app.transforms import validate_transform_steps

router = APIRouter(prefix="/api/datasources", tags=["Data Sources"])

_PROTECTED_META_KEYS = frozenset({
    "target_table",
    "target_tables",
    "raw_row_count",
    "row_count",
    "sheet_count",
    "sheet_names",
    "last_synced_at",
    "last_sync_status",
    "last_sync_error",
    "transform_rules",
})


class TransformStepsPayload(BaseModel):
    table_name: Optional[str] = None
    steps: list[dict[str, Any]] = Field(default_factory=list)
    limit: int = Field(default=100, ge=1, le=250)


def _to_out(ds: DataSource, report_count: int = 0) -> DataSourceOut:
    return DataSourceOut(
        id=ds.id,
        name=ds.name,
        description=ds.description,
        data_steward=ds.data_steward,
        source_type=ds.source_type,
        connection_meta=ds.connection_meta,
        has_secret=bool(ds.encrypted_secret),
        department_id=ds.department_id,
        report_count=report_count,
        created_at=ds.created_at,
    )


def _sanitize_incoming_meta(meta: dict[str, Any], user: User) -> dict[str, Any]:
    """İstemciden gelen connection_meta içindeki korumalı dahili alanları temizler."""
    cleaned = {k: v for k, v in (meta or {}).items() if k not in _PROTECTED_META_KEYS}
    if user.role != "admin" and cleaned.get("use_internal_sample"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dahili örnek veritabanı bağlantısını yalnızca yöneticiler tanımlayabilir.",
        )
    return cleaned


async def _read_upload_with_limit(file: UploadFile, max_bytes: int = MAX_UPLOAD_FILE_BYTES) -> bytes:
    """Yüklenen dosyayı belleği taşırmadan parça parça okuyup boyut sınırını doğrular."""
    chunks = bytearray()
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        chunks.extend(chunk)
        if len(chunks) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"Dosya boyutu izin verilen sınırı ({max_bytes // (1024 * 1024)} MB) aşıyor.",
            )
    if not chunks:
        raise HTTPException(status_code=400, detail="Yüklenen dosya boş.")
    return bytes(chunks)


def _get_allowed_staging_tables(ds: DataSource) -> list[str]:
    meta = ds.connection_meta or {}
    tables: list[str] = []
    target_tables = meta.get("target_tables")
    if isinstance(target_tables, list):
        for entry in target_tables:
            if isinstance(entry, dict) and entry.get("table_name"):
                tables.append(str(entry["table_name"]))
    single = meta.get("target_table")
    if single and str(single) not in tables:
        tables.insert(0, str(single))
    return tables


def _get_table_transform_steps(meta: Optional[dict[str, Any]], table_name: Optional[str]) -> list[dict[str, Any]]:
    if not meta or not table_name:
        return []
    rules_map = meta.get("transform_rules")
    if isinstance(rules_map, dict):
        steps = rules_map.get(table_name)
        if isinstance(steps, list):
            return steps
    return []


def _get_sheet_name_for_table(meta: Optional[dict[str, Any]], table_name: Optional[str]) -> Optional[str]:
    if not meta or not table_name:
        return None
    target_tables = meta.get("target_tables")
    if isinstance(target_tables, list):
        for entry in target_tables:
            if isinstance(entry, dict) and entry.get("table_name") == table_name:
                return entry.get("sheet_name")
    return meta.get("sheet_name")


def _resolve_staging_table_name(
    ds: DataSource,
    requested_table: Optional[str] = None,
    requested_sheet: Optional[str] = None,
) -> str:
    allowed_tables = _get_allowed_staging_tables(ds)
    if not allowed_tables:
        raise HTTPException(status_code=400, detail="Bu kaynak yerel veri hazırlama tablosu içermiyor.")

    if requested_table:
        if requested_table not in allowed_tables:
            raise HTTPException(status_code=400, detail="Belirtilen tablo bu veri kaynağına ait değil.")
        return requested_table

    if requested_sheet:
        target_tables = (ds.connection_meta or {}).get("target_tables")
        if isinstance(target_tables, list):
            for entry in target_tables:
                if isinstance(entry, dict) and entry.get("sheet_name") == requested_sheet and entry.get("table_name"):
                    return str(entry["table_name"])

    return allowed_tables[0]


def _update_staging_row_counts(
    meta: dict[str, Any],
    table_name: str,
    new_table_rows: int,
    raw_table_rows: Optional[int] = None,
) -> dict[str, Any]:
    updated = dict(meta or {})
    target_tables = updated.get("target_tables")
    if isinstance(target_tables, list) and target_tables:
        new_entries = []
        total_rows = 0
        for entry in target_tables:
            if isinstance(entry, dict):
                item = dict(entry)
                if item.get("table_name") == table_name:
                    item["row_count"] = new_table_rows
                    if raw_table_rows is not None:
                        item["raw_row_count"] = raw_table_rows
                total_rows += int(item.get("row_count") or 0)
                new_entries.append(item)
        updated["target_tables"] = new_entries
        updated["row_count"] = total_rows
    else:
        updated["row_count"] = new_table_rows
        if raw_table_rows is not None:
            updated["raw_row_count"] = raw_table_rows
    updated["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    return updated


async def _get_staging_ds(
    ds_id: int,
    db: AsyncSession,
    current_user: User,
    *,
    only_file: bool = False,
    require_manage: bool = False,
) -> DataSource:
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if require_manage:
        ensure_can_manage_scoped_resource(
            current_user,
            ds.department_id,
            ds.created_by,
            allowed_ids,
            resource_label="veri kaynağı",
        )
    elif not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağına erişim yetkiniz yok.")

    if only_file and ds.source_type != "file":
        raise HTTPException(
            status_code=400,
            detail="Bu işlem yalnızca Excel / CSV veri kaynakları için desteklenir.",
        )

    if ds.source_type not in ("file", "rest_api", "news_web") or not _get_allowed_staging_tables(ds):
        raise HTTPException(status_code=400, detail="Bu kaynak yerel veri hazırlama tablosu içermiyor.")

    return ds


async def _get_report_counts_by_ds(db: AsyncSession) -> dict[int, int]:
    rows = (
        await db.execute(
            select(Report.datasource_id, func.count(Report.id)).group_by(Report.datasource_id)
        )
    ).all()
    return {int(ds_id): int(cnt) for ds_id, cnt in rows}


@router.get("", response_model=list[DataSourceOut])
async def list_datasources(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    result = await db.execute(select(DataSource).order_by(DataSource.created_at.desc()))
    items = [
        ds for ds in result.scalars().all()
        if can_access_scoped_resource(current_user, ds.department_id, allowed_ids)
    ]
    counts = await _get_report_counts_by_ds(db)
    return [_to_out(ds, report_count=counts.get(ds.id, 0)) for ds in items]


@router.get("/{ds_id}/usage")
async def get_datasource_usage(
    ds_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Hafif veri kataloğu & bağımlılık: Bu veri kaynağını kullanan raporları ve panelleri listeler."""
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağına erişim yetkiniz yok.")

    rep_result = await db.execute(
        select(Report).where(Report.datasource_id == ds_id).order_by(Report.created_at.desc())
    )
    all_reports = rep_result.scalars().all()

    visible_reports = [
        r for r in all_reports
        if can_access_scoped_resource(current_user, r.department_id, allowed_ids)
        and (current_user.role != "viewer" or r.status == "published")
    ]
    visible_report_ids = [r.id for r in visible_reports]

    dashboards_map: dict[int, dict[str, Any]] = {}
    if visible_report_ids:
        dw_stmt = (
            select(Dashboard, DashboardWidget.report_id)
            .join(DashboardWidget, DashboardWidget.dashboard_id == Dashboard.id)
            .where(DashboardWidget.report_id.in_(visible_report_ids))
            .order_by(Dashboard.id.asc())
        )
        dw_rows = (await db.execute(dw_stmt)).all()
        for dash, rep_id in dw_rows:
            if not can_access_scoped_resource(current_user, dash.department_id, allowed_ids):
                continue
            if current_user.role == "viewer" and dash.status != "published":
                continue
            entry = dashboards_map.setdefault(
                dash.id,
                {
                    "id": dash.id,
                    "title": dash.title,
                    "status": dash.status,
                    "department_id": dash.department_id,
                    "report_ids": [],
                },
            )
            if rep_id not in entry["report_ids"]:
                entry["report_ids"].append(rep_id)

    return {
        "datasource_id": ds.id,
        "datasource_name": ds.name,
        "description": ds.description,
        "data_steward": ds.data_steward,
        "total_report_count": len(all_reports),
        "reports": [
            {
                "id": r.id,
                "name": r.name,
                "chart_type": r.chart_type,
                "status": r.status,
                "department_id": r.department_id,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in visible_reports
        ],
        "dashboards": list(dashboards_map.values()),
    }


@router.post("/test")
async def test_new_connection(
    payload: DataSourceTestRequest,
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    meta = _sanitize_incoming_meta(payload.connection_meta, current_user)
    if payload.source_type == "postgresql":
        connector = PostgresConnector("postgresql", meta, payload.secret, actor_role=current_user.role)
    elif payload.source_type == "news_web":
        connector = NewsWebConnector("news_web", meta, None, actor_role=current_user.role)
    else:
        connector = RestApiConnector("rest_api", meta, payload.secret, actor_role=current_user.role)

    ok, message = await connector.test_connection()
    if not ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=message)
    return {"success": True, "message": message}


@router.post("/{ds_id}/test")
async def test_existing_connection(
    ds_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağına erişim yetkiniz yok.")

    connector = get_connector(ds, actor_role=current_user.role)
    ok, message = await connector.test_connection()
    if not ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=message)
    return {"success": True, "message": message}


@router.post("", response_model=DataSourceOut, status_code=status.HTTP_201_CREATED)
async def create_datasource(
    payload: DataSourceCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    allowed_ids = await get_allowed_department_ids(db, current_user)
    target_dept_id = resolve_scoped_department_id(payload.department_id, current_user, allowed_ids)
    meta = _sanitize_incoming_meta(payload.connection_meta, current_user)
    started_at = datetime.utcnow()
    t0 = time.perf_counter()
    sync_stats: Optional[tuple[str, int, int]] = None

    if payload.source_type == "postgresql":
        connector = PostgresConnector("postgresql", meta, payload.secret, actor_role=current_user.role)
        ok, msg = await connector.test_connection()
        if not ok:
            raise HTTPException(status_code=400, detail=msg)
    elif payload.source_type == "rest_api":
        connector = RestApiConnector("rest_api", meta, payload.secret, actor_role=current_user.role)
        try:
            table_name, raw_count, row_count = await connector.sync_to_staging()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"REST API verisi çekilemedi: {exc}")
        sync_stats = (table_name, raw_count, row_count)
        meta["target_table"] = table_name
        meta["raw_row_count"] = raw_count
        meta["row_count"] = row_count
        meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
        meta["last_sync_status"] = "ok"
        meta["last_sync_error"] = None
    elif payload.source_type == "news_web":
        connector = NewsWebConnector("news_web", meta, None, actor_role=current_user.role)
        try:
            table_name, raw_count, row_count = await connector.sync_to_staging()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Haber verisi çekilemedi: {exc}")
        sync_stats = (table_name, raw_count, row_count)
        meta["target_table"] = table_name
        meta["raw_row_count"] = raw_count
        meta["row_count"] = row_count
        meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
        meta["last_sync_status"] = "ok"
        meta["last_sync_error"] = None

    ds = DataSource(
        name=payload.name.strip(),
        description=(payload.description or "").strip() or None,
        data_steward=(payload.data_steward or "").strip() or None,
        source_type=payload.source_type,
        connection_meta=meta,
        encrypted_secret=encrypt_secret(payload.secret),
        department_id=target_dept_id,
        created_by=current_user.id,
    )
    db.add(ds)
    await db.flush()

    if sync_stats:
        finished_at = datetime.utcnow()
        duration_ms = int((time.perf_counter() - t0) * 1000)
        db.add(
            IngestionRun(
                datasource_id=ds.id,
                trigger_type="sync",
                status="success",
                target_table=sync_stats[0],
                raw_row_count=sync_stats[1],
                loaded_row_count=sync_stats[2],
                applied_steps_count=0,
                duration_ms=duration_ms,
                triggered_by=current_user.id,
                started_at=started_at,
                finished_at=finished_at,
            )
        )

    await log_audit(
        db,
        action="datasource.create",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={
            "name": ds.name,
            "source_type": ds.source_type,
            "data_steward": ds.data_steward,
            "department_id": ds.department_id,
        },
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    return _to_out(ds, report_count=0)


@router.post("/inspect-file")
async def inspect_uploaded_file(
    file: UploadFile = File(...),
    _: User = Depends(require_roles(["admin", "analyst"])),
):
    """Yüklenen Excel veya CSV dosyasının sayfalarını (sheet) ve sütun özetini döndürür."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="Dosya adı geçersiz.")

    content = await _read_upload_with_limit(file)
    try:
        return await FileConnector.inspect_file(content, file.filename)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Dosya incelenemedi: {exc}")


@router.post("/upload", response_model=DataSourceOut, status_code=status.HTTP_201_CREATED)
async def upload_file_datasource(
    request: Request,
    name: str = Form(...),
    description: Optional[str] = Form(None),
    data_steward: Optional[str] = Form(None),
    department_id: Optional[int] = Form(None),
    sheet_names: Optional[str] = Form(None),
    sheet_name: Optional[str] = Form(None),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Dosya adı geçersiz.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    target_dept_id = resolve_scoped_department_id(department_id, current_user, allowed_ids)

    parsed_sheets: Optional[list[str]] = None
    if sheet_names and sheet_names.strip():
        try:
            loaded = json.loads(sheet_names)
            if isinstance(loaded, list):
                parsed_sheets = [str(s).strip() for s in loaded if str(s).strip()]
        except Exception:
            parsed_sheets = [s.strip() for s in sheet_names.split(",") if s.strip()]
    elif sheet_name and sheet_name.strip():
        parsed_sheets = [sheet_name.strip()]

    started_at = datetime.utcnow()
    t0 = time.perf_counter()
    content = await _read_upload_with_limit(file)
    try:
        imported_tables = await FileConnector.ingest_file_multi(
            content,
            file.filename,
            sheet_names=parsed_sheets,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Dosya işleme hatası: {exc}")

    finished_at = datetime.utcnow()
    duration_ms = int((time.perf_counter() - t0) * 1000)

    total_rows = sum(int(t["row_count"]) for t in imported_tables)
    total_raw_rows = sum(int(t.get("raw_row_count", t["row_count"])) for t in imported_tables)
    ds = DataSource(
        name=name.strip(),
        description=(description or "").strip() or None,
        data_steward=(data_steward or "").strip() or None,
        source_type="file",
        connection_meta={
            "filename": file.filename,
            "sheet_name": imported_tables[0]["sheet_name"] if len(imported_tables) == 1 else None,
            "target_table": imported_tables[0]["table_name"],
            "target_tables": imported_tables,
            "sheet_names": [t["sheet_name"] for t in imported_tables],
            "sheet_count": len(imported_tables),
            "raw_row_count": total_raw_rows,
            "row_count": total_rows,
            "last_synced_at": datetime.utcnow().strftime("%Y-%m-%d %H:%M"),
        },
        encrypted_secret=None,
        department_id=target_dept_id,
        created_by=current_user.id,
    )
    db.add(ds)
    await db.flush()

    for tbl_entry in imported_tables:
        db.add(
            IngestionRun(
                datasource_id=ds.id,
                trigger_type="upload",
                status="success",
                target_table=tbl_entry["table_name"],
                sheet_name=tbl_entry.get("sheet_name"),
                source_filename=file.filename,
                raw_row_count=int(tbl_entry.get("raw_row_count", tbl_entry["row_count"])),
                loaded_row_count=int(tbl_entry["row_count"]),
                applied_steps_count=0,
                duration_ms=duration_ms,
                triggered_by=current_user.id,
                started_at=started_at,
                finished_at=finished_at,
            )
        )

    await log_audit(
        db,
        action="datasource.upload",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={
            "name": ds.name,
            "filename": file.filename,
            "sheet_count": len(imported_tables),
            "sheets": [t["sheet_name"] for t in imported_tables],
            "row_count": total_rows,
            "department_id": target_dept_id,
        },
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    return _to_out(ds, report_count=0)


@router.post("/{ds_id}/reupload", response_model=DataSourceOut)
async def reupload_file_datasource(
    ds_id: int,
    request: Request,
    mode: str = Form("append"),
    sheet_name: Optional[str] = Form(None),
    target_table: Optional[str] = Form(None),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """Mevcut Excel/CSV veri kaynağına yeni dönem satırları ekler (append) veya üzerine yazar (replace)."""
    if mode not in ("append", "replace"):
        raise HTTPException(status_code=400, detail="Geçersiz yükleme modu ('append' veya 'replace').")
    if not file.filename:
        raise HTTPException(status_code=400, detail="Dosya adı geçersiz.")

    ds = await _get_staging_ds(ds_id, db, current_user, only_file=True, require_manage=True)
    selected_sheet = (
        sheet_name.strip()
        if sheet_name and sheet_name.strip()
        else ds.connection_meta.get("sheet_name")
    )
    existing_tbl = _resolve_staging_table_name(
        ds,
        requested_table=target_table.strip() if target_table and target_table.strip() else None,
        requested_sheet=selected_sheet,
    )
    resolved_sheet = _get_sheet_name_for_table(ds.connection_meta, existing_tbl) or selected_sheet
    transform_steps = _get_table_transform_steps(ds.connection_meta, existing_tbl)
    active_step_count = sum(1 for s in transform_steps if s.get("enabled", True))

    started_at = datetime.utcnow()
    t0 = time.perf_counter()
    content = await _read_upload_with_limit(file)
    try:
        table_name, raw_rows, table_rows = await FileConnector.ingest_file(
            content,
            file.filename,
            existing_table=existing_tbl,
            mode=mode,
            sheet_name=selected_sheet,
            transform_steps=transform_steps,
        )
    except Exception as exc:
        finished_at = datetime.utcnow()
        duration_ms = int((time.perf_counter() - t0) * 1000)
        db.add(
            IngestionRun(
                datasource_id=ds.id,
                trigger_type=f"reupload_{mode}",
                status="failed",
                target_table=existing_tbl,
                sheet_name=resolved_sheet,
                source_filename=file.filename,
                applied_steps_count=active_step_count,
                duration_ms=duration_ms,
                error_message=str(exc),
                triggered_by=current_user.id,
                started_at=started_at,
                finished_at=finished_at,
            )
        )
        await db.commit()
        raise HTTPException(status_code=400, detail=f"Dosya güncelleme hatası: {exc}")

    finished_at = datetime.utcnow()
    duration_ms = int((time.perf_counter() - t0) * 1000)

    updated_meta = _update_staging_row_counts(ds.connection_meta, table_name, table_rows, raw_table_rows=raw_rows)
    updated_meta["filename"] = file.filename
    if selected_sheet and not updated_meta.get("target_tables"):
        updated_meta["sheet_name"] = selected_sheet
    ds.connection_meta = updated_meta

    db.add(
        IngestionRun(
            datasource_id=ds.id,
            trigger_type=f"reupload_{mode}",
            status="success",
            target_table=table_name,
            sheet_name=resolved_sheet,
            source_filename=file.filename,
            raw_row_count=raw_rows,
            loaded_row_count=table_rows,
            applied_steps_count=active_step_count,
            duration_ms=duration_ms,
            triggered_by=current_user.id,
            started_at=started_at,
            finished_at=finished_at,
        )
    )

    await log_audit(
        db,
        action="datasource.reupload",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={
            "name": ds.name,
            "mode": mode,
            "filename": file.filename,
            "sheet_name": resolved_sheet,
            "target_table": table_name,
            "raw_row_count": raw_rows,
            "row_count": updated_meta.get("row_count"),
        },
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    await invalidate_datasource_cache(ds.id)
    counts = await _get_report_counts_by_ds(db)
    return _to_out(ds, report_count=counts.get(ds.id, 0))


# --- Aktarım Geçmişi (Ingestion Runs) ve Veri Hazırlama (Power Query) ---

@router.get("/{ds_id}/ingestion-runs")
async def list_ingestion_runs(
    ds_id: int,
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Veri kaynağının tüm dosya yükleme, senkronizasyon ve veri hazırlama çalışma geçmişini döndürür."""
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağına erişim yetkiniz yok.")

    stmt = (
        select(IngestionRun, User.full_name, User.email)
        .outerjoin(User, IngestionRun.triggered_by == User.id)
        .where(IngestionRun.datasource_id == ds_id)
        .order_by(IngestionRun.started_at.desc(), IngestionRun.id.desc())
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()

    items = []
    for run, full_name, email in rows:
        items.append({
            "id": run.id,
            "datasource_id": run.datasource_id,
            "trigger_type": run.trigger_type,
            "status": run.status,
            "target_table": run.target_table,
            "sheet_name": run.sheet_name,
            "source_filename": run.source_filename,
            "raw_row_count": run.raw_row_count,
            "loaded_row_count": run.loaded_row_count,
            "applied_steps_count": run.applied_steps_count,
            "duration_ms": run.duration_ms,
            "error_message": run.error_message,
            "details": run.details,
            "triggered_by_name": full_name or email or "Sistem",
            "started_at": run.started_at.isoformat() if run.started_at else None,
            "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        })
    return {"runs": items}


@router.get("/{ds_id}/transforms")
async def get_datasource_transforms(
    ds_id: int,
    table_name: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """Seçili tablo için tanımlı Power Query dönüşüm adımlarını döndürür."""
    ds = await _get_staging_ds(ds_id, db, current_user, only_file=False, require_manage=False)
    target_tbl = _resolve_staging_table_name(ds, requested_table=table_name)
    steps = _get_table_transform_steps(ds.connection_meta, target_tbl)
    return {
        "datasource_id": ds.id,
        "table_name": target_tbl,
        "sheet_name": _get_sheet_name_for_table(ds.connection_meta, target_tbl),
        "available_tables": _get_allowed_staging_tables(ds),
        "steps": steps,
    }


@router.post("/{ds_id}/transforms/preview")
async def preview_datasource_transforms(
    ds_id: int,
    payload: TransformStepsPayload,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """Ham tablo (__raw) üzerinde canlı tabloyu değiştirmeden dönüşüm adımlarını simüle eder."""
    ds = await _get_staging_ds(ds_id, db, current_user, only_file=False, require_manage=False)
    target_tbl = _resolve_staging_table_name(ds, requested_table=payload.table_name)
    try:
        validated_steps = validate_transform_steps(payload.steps)
        return await preview_staging_transforms(target_tbl, validated_steps, limit=payload.limit)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Dönüşüm önizlemesi çalıştırılamadı: {exc}")


@router.put("/{ds_id}/transforms")
async def save_and_apply_datasource_transforms(
    ds_id: int,
    payload: TransformStepsPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """Dönüşüm adımlarını kaydeder, ham veriden hedef tabloyu yeniden üretir ve aktarım kaydı oluşturur."""
    ds = await _get_staging_ds(ds_id, db, current_user, only_file=False, require_manage=True)
    target_tbl = _resolve_staging_table_name(ds, requested_table=payload.table_name)
    sheet_name = _get_sheet_name_for_table(ds.connection_meta, target_tbl)

    try:
        validated_steps = validate_transform_steps(payload.steps)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    active_step_count = sum(1 for s in validated_steps if s.get("enabled", True))
    started_at = datetime.utcnow()
    t0 = time.perf_counter()

    try:
        raw_count, loaded_count, step_results = await rerun_staging_transforms(target_tbl, validated_steps)
    except Exception as exc:
        finished_at = datetime.utcnow()
        duration_ms = int((time.perf_counter() - t0) * 1000)
        db.add(
            IngestionRun(
                datasource_id=ds.id,
                trigger_type="transform",
                status="failed",
                target_table=target_tbl,
                sheet_name=sheet_name,
                applied_steps_count=active_step_count,
                duration_ms=duration_ms,
                error_message=str(exc),
                triggered_by=current_user.id,
                started_at=started_at,
                finished_at=finished_at,
            )
        )
        await db.commit()
        raise HTTPException(status_code=400, detail=f"Dönüşüm kuralları uygulanamadı: {exc}")

    finished_at = datetime.utcnow()
    duration_ms = int((time.perf_counter() - t0) * 1000)

    updated_meta = _update_staging_row_counts(ds.connection_meta, target_tbl, loaded_count, raw_table_rows=raw_count)
    rules_map = dict(updated_meta.get("transform_rules") or {})
    if validated_steps:
        rules_map[target_tbl] = validated_steps
    else:
        rules_map.pop(target_tbl, None)
    updated_meta["transform_rules"] = rules_map
    ds.connection_meta = updated_meta

    db.add(
        IngestionRun(
            datasource_id=ds.id,
            trigger_type="transform",
            status="success",
            target_table=target_tbl,
            sheet_name=sheet_name,
            raw_row_count=raw_count,
            loaded_row_count=loaded_count,
            applied_steps_count=active_step_count,
            duration_ms=duration_ms,
            details={"step_results": step_results},
            triggered_by=current_user.id,
            started_at=started_at,
            finished_at=finished_at,
        )
    )

    await log_audit(
        db,
        action="datasource.transform_apply",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={
            "name": ds.name,
            "target_table": target_tbl,
            "steps_count": active_step_count,
            "raw_row_count": raw_count,
            "loaded_row_count": loaded_count,
        },
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    await invalidate_datasource_cache(ds.id)
    counts = await _get_report_counts_by_ds(db)

    return {
        "datasource": _to_out(ds, report_count=counts.get(ds.id, 0)),
        "table_name": target_tbl,
        "steps": validated_steps,
        "raw_row_count": raw_count,
        "loaded_row_count": loaded_count,
        "step_results": step_results,
    }


@router.get("/{ds_id}/rows")
async def get_datasource_rows(
    ds_id: int,
    table_name: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """Staging tablosu için salt-okunur satır önizlemesi (veri düzenleme yalnızca Power Query adımlarıyla yapılır)."""
    ds = await _get_staging_ds(ds_id, db, current_user, only_file=False, require_manage=False)
    target_tbl = _resolve_staging_table_name(ds, requested_table=table_name)
    try:
        return await fetch_staging_rows(target_tbl, limit=limit)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Tablo verileri okunamadı: {exc}")


@router.put("/{ds_id}", response_model=DataSourceOut)
async def update_datasource(
    ds_id: int,
    payload: DataSourceUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        ds.department_id,
        ds.created_by,
        allowed_ids,
        resource_label="veri kaynağı",
    )

    if payload.name is not None:
        ds.name = payload.name.strip()
    if "description" in payload.model_fields_set:
        ds.description = (payload.description or "").strip() or None
    if "data_steward" in payload.model_fields_set:
        ds.data_steward = (payload.data_steward or "").strip() or None

    if "department_id" in payload.model_fields_set:
        ds.department_id = resolve_scoped_department_id(payload.department_id, current_user, allowed_ids)

    connection_changed = False
    if payload.connection_meta is not None:
        safe_patch = _sanitize_incoming_meta(payload.connection_meta, current_user)
        merged_meta = dict(ds.connection_meta or {})
        merged_meta.update(safe_patch)
        ds.connection_meta = merged_meta
        connection_changed = True

    if payload.secret is not None and payload.secret != "":
        ds.encrypted_secret = encrypt_secret(payload.secret)
        connection_changed = True

    if ds.source_type == "postgresql" and connection_changed:
        connector = get_connector(ds, actor_role=current_user.role)
        ok, msg = await connector.test_connection()
        if not ok:
            raise HTTPException(status_code=400, detail=msg)
    elif ds.source_type in ("rest_api", "news_web") and connection_changed:
        connector = get_connector(ds, actor_role=current_user.role)
        assert isinstance(connector, (RestApiConnector, NewsWebConnector))
        existing_tbl = ds.connection_meta.get("target_table")
        transform_steps = _get_table_transform_steps(ds.connection_meta, existing_tbl)
        active_step_count = sum(1 for s in transform_steps if s.get("enabled", True))
        started_at = datetime.utcnow()
        t0 = time.perf_counter()
        try:
            table_name, raw_count, row_count = await connector.sync_to_staging(
                existing_table=existing_tbl,
                transform_steps=transform_steps,
            )
            finished_at = datetime.utcnow()
            duration_ms = int((time.perf_counter() - t0) * 1000)
            updated_meta = dict(ds.connection_meta)
            updated_meta["target_table"] = table_name
            updated_meta["raw_row_count"] = raw_count
            updated_meta["row_count"] = row_count
            updated_meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
            updated_meta["last_sync_status"] = "ok"
            updated_meta["last_sync_error"] = None
            ds.connection_meta = updated_meta
            db.add(
                IngestionRun(
                    datasource_id=ds.id,
                    trigger_type="sync",
                    status="success",
                    target_table=table_name,
                    raw_row_count=raw_count,
                    loaded_row_count=row_count,
                    applied_steps_count=active_step_count,
                    duration_ms=duration_ms,
                    triggered_by=current_user.id,
                    started_at=started_at,
                    finished_at=finished_at,
                )
            )
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Senkronizasyon hatası: {exc}")

    await log_audit(
        db,
        action="datasource.update",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={
            "name": ds.name,
            "data_steward": ds.data_steward,
            "department_id": ds.department_id,
        },
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    await invalidate_datasource_cache(ds.id)
    counts = await _get_report_counts_by_ds(db)
    return _to_out(ds, report_count=counts.get(ds.id, 0))


@router.post("/{ds_id}/sync", response_model=DataSourceOut)
async def sync_rest_api_datasource(
    ds_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        ds.department_id,
        ds.created_by,
        allowed_ids,
        resource_label="veri kaynağı",
    )

    if ds.source_type not in ("rest_api", "news_web"):
        raise HTTPException(
            status_code=400,
            detail="Yalnızca REST API ve Haber/Web İzleme kaynakları senkronize edilebilir.",
        )

    connector = get_connector(ds, actor_role=current_user.role)
    assert isinstance(connector, (RestApiConnector, NewsWebConnector))
    existing_tbl = ds.connection_meta.get("target_table")
    transform_steps = _get_table_transform_steps(ds.connection_meta, existing_tbl)
    active_step_count = sum(1 for s in transform_steps if s.get("enabled", True))
    started_at = datetime.utcnow()
    t0 = time.perf_counter()

    try:
        table_name, raw_count, row_count = await connector.sync_to_staging(
            existing_table=existing_tbl,
            transform_steps=transform_steps,
        )
    except Exception as exc:
        finished_at = datetime.utcnow()
        duration_ms = int((time.perf_counter() - t0) * 1000)
        err_meta = dict(ds.connection_meta)
        err_meta["last_sync_status"] = "error"
        err_meta["last_sync_error"] = str(exc)
        ds.connection_meta = err_meta
        db.add(
            IngestionRun(
                datasource_id=ds.id,
                trigger_type="sync",
                status="failed",
                target_table=existing_tbl,
                applied_steps_count=active_step_count,
                duration_ms=duration_ms,
                error_message=str(exc),
                triggered_by=current_user.id,
                started_at=started_at,
                finished_at=finished_at,
            )
        )
        await db.commit()
        raise HTTPException(status_code=400, detail=f"Senkronizasyon hatası: {exc}")

    finished_at = datetime.utcnow()
    duration_ms = int((time.perf_counter() - t0) * 1000)

    updated_meta = dict(ds.connection_meta)
    updated_meta["target_table"] = table_name
    updated_meta["raw_row_count"] = raw_count
    updated_meta["row_count"] = row_count
    updated_meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    updated_meta["last_sync_status"] = "ok"
    updated_meta["last_sync_error"] = None
    ds.connection_meta = updated_meta

    db.add(
        IngestionRun(
            datasource_id=ds.id,
            trigger_type="sync",
            status="success",
            target_table=table_name,
            raw_row_count=raw_count,
            loaded_row_count=row_count,
            applied_steps_count=active_step_count,
            duration_ms=duration_ms,
            triggered_by=current_user.id,
            started_at=started_at,
            finished_at=finished_at,
        )
    )

    await log_audit(
        db,
        action="datasource.sync",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={"name": ds.name, "raw_row_count": raw_count, "row_count": row_count},
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    await invalidate_datasource_cache(ds.id)
    counts = await _get_report_counts_by_ds(db)
    return _to_out(ds, report_count=counts.get(ds.id, 0))


@router.delete("/{ds_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_datasource(
    ds_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    ensure_can_manage_scoped_resource(
        current_user,
        ds.department_id,
        ds.created_by,
        allowed_ids,
        resource_label="veri kaynağı",
    )

    dep_result = await db.execute(
        select(Report.id, Report.name)
        .where(Report.datasource_id == ds_id)
        .order_by(Report.id.asc())
    )
    dependent_reports = dep_result.all()
    if dependent_reports:
        preview_names = ", ".join(r.name for r in dependent_reports[:5])
        extra = f" ve {len(dependent_reports) - 5} rapor daha" if len(dependent_reports) > 5 else ""
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Bu veri kaynağına bağlı {len(dependent_reports)} rapor bulunduğu için silinemez: "
                f"{preview_names}{extra}. Önce bağlı raporları silin veya başka bir kaynağa taşıyın."
            ),
        )

    is_staging = ds.source_type in ("file", "rest_api", "news_web")
    meta_snapshot = dict(ds.connection_meta or {})
    ds_name = ds.name

    await db.delete(ds)
    await log_audit(
        db,
        action="datasource.delete",
        user=current_user,
        resource_type="datasource",
        resource_id=ds_id,
        details={"name": ds_name},
        request=request,
    )
    await db.commit()

    if is_staging and (meta_snapshot.get("target_table") or meta_snapshot.get("target_tables")):
        try:
            await asyncio.to_thread(drop_staging_tables, meta_snapshot)
        except Exception:
            pass
    await invalidate_datasource_cache(ds_id)


@router.get("/{ds_id}/schema", response_model=list[TableSchema])
async def get_datasource_schema(
    ds_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağı şemasına erişim yetkiniz yok.")

    connector = get_connector(ds, actor_role=current_user.role)
    try:
        return await connector.discover_schema()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Şema keşfi başarısız: {exc}")


@router.get("/{ds_id}/table-preview")
async def preview_datasource_table(
    ds_id: int,
    schema_name: str = Query(...),
    table_name: str = Query(...),
    limit: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Rapor Tasarımcısı canlı veri önizleme tablosu için seçili sayfanın/tablonun ilk kayıtlarını döndürür."""
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağına erişim yetkiniz yok.")

    try:
        return await execute_table_preview(
            ds,
            schema_name=schema_name,
            table_name=table_name,
            limit=limit,
            user=current_user,
            allowed_department_ids=allowed_ids,
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/{ds_id}/distinct-values")
async def get_column_distinct_values(
    ds_id: int,
    schema_name: str = Query(...),
    table_name: str = Query(...),
    column_name: str = Query(...),
    search: Optional[str] = Query(None),
    limit: int = Query(40, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Filtre kutusunda kullanıcıya hazır seçenekler sunmak için sütundaki benzersiz değerleri döner."""
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağına erişim yetkiniz yok.")

    try:
        values = await execute_distinct_values(
            ds,
            schema_name=schema_name,
            table_name=table_name,
            column_name=column_name,
            search=search,
            limit=limit,
            user=current_user,
            allowed_department_ids=allowed_ids,
        )
        return {"column_name": column_name, "values": values}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))