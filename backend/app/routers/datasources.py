import asyncio
from datetime import datetime
from typing import Any, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import can_access_scoped_resource, get_allowed_department_ids, log_audit
from app.connectors import (
    FileConnector,
    NewsWebConnector,
    PostgresConnector,
    RestApiConnector,
    delete_staging_row,
    drop_staging_table,
    fetch_staging_rows,
    get_connector,
    insert_staging_row,
    invalidate_datasource_cache,
    update_staging_row,
)
from app.database import get_db
from app.models import DataSource, User
from app.schemas import (
    DataSourceCreate,
    DataSourceOut,
    DataSourceTestRequest,
    DataSourceUpdate,
    TableSchema,
)
from app.security import encrypt_secret, get_current_user, require_roles

router = APIRouter(prefix="/api/datasources", tags=["Data Sources"])


class StagingRowPayload(BaseModel):
    values: dict[str, Any]


def _to_out(ds: DataSource) -> DataSourceOut:
    return DataSourceOut(
        id=ds.id,
        name=ds.name,
        source_type=ds.source_type,
        connection_meta=ds.connection_meta,
        has_secret=bool(ds.encrypted_secret),
        department_id=ds.department_id,
        created_at=ds.created_at,
    )


def _validate_target_scope(user: User, target_dept_id: Optional[int], allowed_ids: Optional[set[int]]) -> None:
    if user.role == "admin":
        return
    if user.department_id is not None and target_dept_id not in (allowed_ids or set()):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Yalnızca kendi biriminiz kapsamında kaynak tanımlayabilirsiniz.",
        )


async def _get_editable_staging_ds(
    ds_id: int,
    db: AsyncSession,
    current_user: User,
    only_file: bool = False,
) -> DataSource:
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağına erişim yetkiniz yok.")

    if only_file and ds.source_type != "file":
        raise HTTPException(
            status_code=400,
            detail="Bu işlem yalnızca Excel / CSV veri kaynakları için desteklenir.",
        )

    if ds.source_type not in ("file", "rest_api", "news_web") or not ds.connection_meta.get("target_table"):
        raise HTTPException(status_code=400, detail="Bu kaynak düzenlenebilir yerel tablo içermiyor.")

    return ds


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
    return [_to_out(ds) for ds in items]


@router.post("/test")
async def test_new_connection(
    payload: DataSourceTestRequest,
    _: User = Depends(require_roles(["admin", "analyst"])),
):
    if payload.source_type == "postgresql":
        connector = PostgresConnector("postgresql", payload.connection_meta, payload.secret)
    elif payload.source_type == "news_web":
        connector = NewsWebConnector("news_web", payload.connection_meta, None)
    else:
        connector = RestApiConnector("rest_api", payload.connection_meta, payload.secret)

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

    connector = get_connector(ds)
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
    _validate_target_scope(current_user, payload.department_id, allowed_ids)

    meta = dict(payload.connection_meta)

    if payload.source_type == "postgresql":
        connector = PostgresConnector("postgresql", meta, payload.secret)
        ok, msg = await connector.test_connection()
        if not ok:
            raise HTTPException(status_code=400, detail=msg)
    elif payload.source_type == "rest_api":
        connector = RestApiConnector("rest_api", meta, payload.secret)
        try:
            table_name, row_count = await connector.sync_to_staging()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"REST API verisi çekilemedi: {exc}")
        meta["target_table"] = table_name
        meta["row_count"] = row_count
        meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
        meta["last_sync_status"] = "ok"
        meta["last_sync_error"] = None
    elif payload.source_type == "news_web":
        connector = NewsWebConnector("news_web", meta, None)
        try:
            table_name, row_count = await connector.sync_to_staging()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Haber verisi çekilemedi: {exc}")
        meta["target_table"] = table_name
        meta["row_count"] = row_count
        meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
        meta["last_sync_status"] = "ok"
        meta["last_sync_error"] = None

    ds = DataSource(
        name=payload.name,
        source_type=payload.source_type,
        connection_meta=meta,
        encrypted_secret=encrypt_secret(payload.secret),
        department_id=payload.department_id,
        created_by=current_user.id,
    )
    db.add(ds)
    await db.flush()
    await log_audit(
        db,
        action="datasource.create",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={"name": ds.name, "source_type": ds.source_type, "department_id": ds.department_id},
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    return _to_out(ds)


@router.post("/upload", response_model=DataSourceOut, status_code=status.HTTP_201_CREATED)
async def upload_file_datasource(
    request: Request,
    name: str = Form(...),
    department_id: Optional[int] = Form(None),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Dosya adı geçersiz.")

    allowed_ids = await get_allowed_department_ids(db, current_user)
    _validate_target_scope(current_user, department_id, allowed_ids)

    content = await file.read()
    try:
        table_name, row_count = await FileConnector.ingest_file(content, file.filename, mode="replace")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Dosya işleme hatası: {exc}")

    ds = DataSource(
        name=name,
        source_type="file",
        connection_meta={
            "filename": file.filename,
            "target_table": table_name,
            "row_count": row_count,
            "last_synced_at": datetime.utcnow().strftime("%Y-%m-%d %H:%M"),
        },
        encrypted_secret=None,
        department_id=department_id,
        created_by=current_user.id,
    )
    db.add(ds)
    await db.flush()
    await log_audit(
        db,
        action="datasource.upload",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={"name": ds.name, "filename": file.filename, "row_count": row_count, "department_id": department_id},
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    return _to_out(ds)


@router.post("/{ds_id}/reupload", response_model=DataSourceOut)
async def reupload_file_datasource(
    ds_id: int,
    request: Request,
    mode: str = Form("append"),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    """Mevcut Excel/CSV veri kaynağına yeni dönem satırları ekler (append) veya üzerine yazar (replace)."""
    if mode not in ("append", "replace"):
        raise HTTPException(status_code=400, detail="Geçersiz yükleme modu ('append' veya 'replace').")
    if not file.filename:
        raise HTTPException(status_code=400, detail="Dosya adı geçersiz.")

    ds = await _get_editable_staging_ds(ds_id, db, current_user, only_file=True)
    content = await file.read()
    existing_tbl = ds.connection_meta.get("target_table")

    try:
        table_name, total_rows = await FileConnector.ingest_file(
            content,
            file.filename,
            existing_table=existing_tbl,
            mode=mode,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Dosya güncelleme hatası: {exc}")

    updated_meta = dict(ds.connection_meta)
    updated_meta["filename"] = file.filename
    updated_meta["target_table"] = table_name
    updated_meta["row_count"] = total_rows
    updated_meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    ds.connection_meta = updated_meta

    await log_audit(
        db,
        action="datasource.reupload",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={"name": ds.name, "mode": mode, "filename": file.filename, "row_count": total_rows},
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    await invalidate_datasource_cache(ds.id)
    return _to_out(ds)


@router.get("/{ds_id}/rows")
async def get_datasource_rows(
    ds_id: int,
    limit: int = Query(200, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await _get_editable_staging_ds(ds_id, db, current_user, only_file=True)
    try:
        return await fetch_staging_rows(ds.connection_meta["target_table"], limit=limit)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Tablo verileri okunamadı: {exc}")


@router.post("/{ds_id}/rows")
async def create_datasource_row(
    ds_id: int,
    payload: StagingRowPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await _get_editable_staging_ds(ds_id, db, current_user, only_file=True)
    try:
        total_rows = await insert_staging_row(ds.connection_meta["target_table"], payload.values)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Satır eklenemedi: {exc}")

    updated_meta = dict(ds.connection_meta)
    updated_meta["row_count"] = total_rows
    updated_meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    ds.connection_meta = updated_meta

    await log_audit(
        db,
        action="datasource.row_insert",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={"name": ds.name, "row_count": total_rows},
        request=request,
    )
    await db.commit()
    await invalidate_datasource_cache(ds.id)
    return {"success": True, "total_count": total_rows}


@router.put("/{ds_id}/rows/{row_id}")
async def edit_datasource_row(
    ds_id: int,
    row_id: str,
    payload: StagingRowPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await _get_editable_staging_ds(ds_id, db, current_user, only_file=True)
    try:
        total_rows = await update_staging_row(ds.connection_meta["target_table"], row_id, payload.values)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Satır güncellenemedi: {exc}")

    updated_meta = dict(ds.connection_meta)
    updated_meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    ds.connection_meta = updated_meta

    await log_audit(
        db,
        action="datasource.row_update",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={"name": ds.name, "row_id": row_id},
        request=request,
    )
    await db.commit()
    await invalidate_datasource_cache(ds.id)
    return {"success": True, "total_count": total_rows}


@router.delete("/{ds_id}/rows/{row_id}")
async def remove_datasource_row(
    ds_id: int,
    row_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await _get_editable_staging_ds(ds_id, db, current_user, only_file=True)
    try:
        total_rows = await delete_staging_row(ds.connection_meta["target_table"], row_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Satır silinemedi: {exc}")

    updated_meta = dict(ds.connection_meta)
    updated_meta["row_count"] = total_rows
    updated_meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    ds.connection_meta = updated_meta

    await log_audit(
        db,
        action="datasource.row_delete",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={"name": ds.name, "row_id": row_id, "row_count": total_rows},
        request=request,
    )
    await db.commit()
    await invalidate_datasource_cache(ds.id)
    return {"success": True, "total_count": total_rows}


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
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağını düzenleme yetkiniz yok.")

    if payload.name is not None:
        ds.name = payload.name

    if "department_id" in payload.model_fields_set:
        _validate_target_scope(current_user, payload.department_id, allowed_ids)
        ds.department_id = payload.department_id

    if payload.connection_meta is not None:
        merged_meta = dict(ds.connection_meta)
        merged_meta.update(payload.connection_meta)
        ds.connection_meta = merged_meta

    if payload.secret is not None and payload.secret != "":
        ds.encrypted_secret = encrypt_secret(payload.secret)

    if ds.source_type in ("rest_api", "news_web"):
        connector = get_connector(ds)
        assert isinstance(connector, (RestApiConnector, NewsWebConnector))
        try:
            existing_tbl = ds.connection_meta.get("target_table")
            table_name, row_count = await connector.sync_to_staging(existing_table=existing_tbl)
            updated_meta = dict(ds.connection_meta)
            updated_meta["target_table"] = table_name
            updated_meta["row_count"] = row_count
            updated_meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
            updated_meta["last_sync_status"] = "ok"
            updated_meta["last_sync_error"] = None
            ds.connection_meta = updated_meta
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Senkronizasyon hatası: {exc}")

    await log_audit(
        db,
        action="datasource.update",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={"name": ds.name, "department_id": ds.department_id},
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    await invalidate_datasource_cache(ds.id)
    return _to_out(ds)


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
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağına erişim yetkiniz yok.")

    if ds.source_type not in ("rest_api", "news_web"):
        raise HTTPException(
            status_code=400,
            detail="Yalnızca REST API ve Haber/Web İzleme kaynakları senkronize edilebilir.",
        )

    connector = get_connector(ds)
    assert isinstance(connector, (RestApiConnector, NewsWebConnector))
    try:
        table_name, row_count = await connector.sync_to_staging(
            existing_table=ds.connection_meta.get("target_table")
        )
    except Exception as exc:
        err_meta = dict(ds.connection_meta)
        err_meta["last_sync_status"] = "error"
        err_meta["last_sync_error"] = str(exc)
        ds.connection_meta = err_meta
        await db.commit()
        raise HTTPException(status_code=400, detail=f"Senkronizasyon hatası: {exc}")

    updated_meta = dict(ds.connection_meta)
    updated_meta["target_table"] = table_name
    updated_meta["row_count"] = row_count
    updated_meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    updated_meta["last_sync_status"] = "ok"
    updated_meta["last_sync_error"] = None
    ds.connection_meta = updated_meta

    await log_audit(
        db,
        action="datasource.sync",
        user=current_user,
        resource_type="datasource",
        resource_id=ds.id,
        details={"name": ds.name, "row_count": row_count},
        request=request,
    )
    await db.commit()
    await db.refresh(ds)
    await invalidate_datasource_cache(ds.id)
    return _to_out(ds)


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
    if not can_access_scoped_resource(current_user, ds.department_id, allowed_ids):
        raise HTTPException(status_code=403, detail="Bu veri kaynağını silme yetkiniz yok.")

    target_table = (
        ds.connection_meta.get("target_table")
        if ds.source_type in ("file", "rest_api", "news_web")
        else None
    )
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

    if target_table:
        await asyncio.to_thread(drop_staging_table, target_table)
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

    connector = get_connector(ds)
    try:
        return await connector.discover_schema()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Şema keşfi başarısız: {exc}")