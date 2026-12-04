import asyncio
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.connectors import (
    FileConnector,
    NewsWebConnector,
    PostgresConnector,
    RestApiConnector,
    drop_staging_table,
    get_connector,
    invalidate_datasource_cache,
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
from app.security import get_current_user, require_roles, encrypt_secret

router = APIRouter(prefix="/api/datasources", tags=["Data Sources"])


def _to_out(ds: DataSource) -> DataSourceOut:
    return DataSourceOut(
        id=ds.id,
        name=ds.name,
        source_type=ds.source_type,
        connection_meta=ds.connection_meta,
        has_secret=bool(ds.encrypted_secret),
        created_at=ds.created_at,
    )


@router.get("", response_model=list[DataSourceOut])
async def list_datasources(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    result = await db.execute(select(DataSource).order_by(DataSource.created_at.desc()))
    return [_to_out(ds) for ds in result.scalars().all()]


@router.post("/test")
async def test_new_connection(
    payload: DataSourceTestRequest,
    _: User = Depends(require_roles(["admin"])),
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
    _: User = Depends(require_roles(["admin"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")
    connector = get_connector(ds)
    ok, message = await connector.test_connection()
    if not ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=message)
    return {"success": True, "message": message}


@router.post("", response_model=DataSourceOut, status_code=status.HTTP_201_CREATED)
async def create_datasource(
    payload: DataSourceCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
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

    elif payload.source_type == "news_web":
        connector = NewsWebConnector("news_web", meta, None)
        try:
            table_name, row_count = await connector.sync_to_staging()
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Haber verisi çekilemedi: {exc}")
        meta["target_table"] = table_name
        meta["row_count"] = row_count
        meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")

    ds = DataSource(
        name=payload.name,
        source_type=payload.source_type,
        connection_meta=meta,
        encrypted_secret=encrypt_secret(payload.secret),
        created_by=current_user.id,
    )
    db.add(ds)
    await db.commit()
    await db.refresh(ds)
    return _to_out(ds)


@router.post("/upload", response_model=DataSourceOut, status_code=status.HTTP_201_CREATED)
async def upload_file_datasource(
    name: str = Form(...),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Dosya adı geçersiz.")

    content = await file.read()
    try:
        table_name, row_count = await FileConnector.ingest_file(content, file.filename)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Dosya işleme hatası: {exc}")

    ds = DataSource(
        name=name,
        source_type="file",
        connection_meta={
            "filename": file.filename,
            "target_table": table_name,
            "row_count": row_count,
        },
        encrypted_secret=None,
        created_by=current_user.id,
    )
    db.add(ds)
    await db.commit()
    await db.refresh(ds)
    return _to_out(ds)


@router.put("/{ds_id}", response_model=DataSourceOut)
async def update_datasource(
    ds_id: int,
    payload: DataSourceUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(["admin"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    if payload.name is not None:
        ds.name = payload.name

    if payload.connection_meta is not None:
        merged_meta = dict(ds.connection_meta)
        merged_meta.update(payload.connection_meta)
        ds.connection_meta = merged_meta

    if payload.secret is not None and payload.secret != "":
        ds.encrypted_secret = encrypt_secret(payload.secret)

    # REST API veya Haber/Web kaynağı ise güncel ayarlarla tabloyu yenile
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
            ds.connection_meta = updated_meta
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Senkronizasyon hatası: {exc}")

    await db.commit()
    await db.refresh(ds)
    await invalidate_datasource_cache(ds.id)
    return _to_out(ds)


@router.post("/{ds_id}/sync", response_model=DataSourceOut)
async def sync_rest_api_datasource(
    ds_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(["admin"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")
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
        raise HTTPException(status_code=400, detail=f"Senkronizasyon hatası: {exc}")

    updated_meta = dict(ds.connection_meta)
    updated_meta["target_table"] = table_name
    updated_meta["row_count"] = row_count
    updated_meta["last_synced_at"] = datetime.utcnow().strftime("%Y-%m-%d %H:%M")
    ds.connection_meta = updated_meta

    await db.commit()
    await db.refresh(ds)
    await invalidate_datasource_cache(ds.id)
    return _to_out(ds)


@router.delete("/{ds_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_datasource(
    ds_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(["admin"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    target_table = (
        ds.connection_meta.get("target_table")
        if ds.source_type in ("file", "rest_api", "news_web")
        else None
    )
    await db.delete(ds)
    await db.commit()

    if target_table:
        await asyncio.to_thread(drop_staging_table, target_table)
    await invalidate_datasource_cache(ds_id)


@router.get("/{ds_id}/schema", response_model=list[TableSchema])
async def get_datasource_schema(
    ds_id: int,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(["admin", "analyst"])),
):
    ds = await db.get(DataSource, ds_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Veri kaynağı bulunamadı.")

    connector = get_connector(ds)
    try:
        return await connector.discover_schema()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Şema keşfi başarısız: {exc}")
