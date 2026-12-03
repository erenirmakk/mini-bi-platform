import asyncio
import io
import re
import uuid
from abc import ABC, abstractmethod
from typing import Any, Optional

import asyncpg
import httpx
import pandas as pd
from sqlalchemy import create_engine, text

from app.config import settings
from app.database import redis_client
from app.models import DataSource
from app.security import decrypt_secret

# Sync engine yalnızca pandas.to_sql ile imported_data şemasına yazma işlemleri için kullanılır
sync_url = settings.SYNC_DATABASE_URL.replace("postgresql+psycopg://", "postgresql+psycopg2://")
if sync_url.startswith("postgresql://"):
    sync_url = sync_url.replace("postgresql://", "postgresql+psycopg2://", 1)

sync_engine = create_engine(sync_url, pool_pre_ping=True)


def sanitize_identifier(raw: str, prefix: str = "col") -> str:
    """Tablo ve sütun adlarını güvenli PostgreSQL tanımlayıcılarına dönüştürür."""
    cleaned = re.sub(r"[^a-zA-Z0-9_]", "_", str(raw).strip().lower())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    if not cleaned or not cleaned[0].isalpha():
        cleaned = f"{prefix}_{cleaned}"
    return cleaned[:60]


def normalize_pg_type(pg_data_type: str) -> str:
    """PostgreSQL veri tiplerini rapor tasarımcısının anlayacağı 4 ana tipe indirger."""
    dt = pg_data_type.lower()
    if any(k in dt for k in ("int", "numeric", "decimal", "real", "double", "float", "money")):
        return "number"
    if any(k in dt for k in ("date", "time", "timestamp")):
        return "date"
    if "bool" in dt:
        return "boolean"
    return "text"


async def invalidate_datasource_cache(datasource_id: int) -> None:
    """Kaynak güncellendiğinde veya silindiğinde ilgili sorgu önbelleklerini temizler."""
    pattern = f"query_cache:ds_{datasource_id}:*"
    keys = [key async for key in redis_client.scan_iter(match=pattern)]
    if keys:
        await redis_client.delete(*keys)


class BaseConnector(ABC):
    """Tüm veri kaynakları için ortak soyut arayüz."""

    def __init__(self, source_type: str, connection_meta: dict[str, Any], plain_secret: Optional[str] = None):
        self.source_type = source_type
        self.meta = connection_meta or {}
        self.secret = plain_secret

    @abstractmethod
    async def test_connection(self) -> tuple[bool, str]:
        """Bağlantının erişilebilir olduğunu doğrular."""
        ...

    @abstractmethod
    async def discover_schema(self) -> list[dict[str, Any]]:
        """Tabloları, sütunları ve normalize veri tiplerini otomatik keşfeder."""
        ...

    @abstractmethod
    def get_query_target(self) -> dict[str, Any]:
        """Dinamik sorgu motorunun kullanacağı bağlantı URL'si ve izinli şema bilgisini döner."""
        ...


class PostgresConnector(BaseConnector):
    """Harici (veya dahili örnek) PostgreSQL veritabanı bağlayıcısı."""

    def _build_dsn(self) -> str:
        # Eğer dahili örnek şema kullanılıyorsa salt-okunur bağlantıyı kullan
        if self.meta.get("use_internal_sample"):
            return settings.READONLY_DATABASE_URL

        host = self.meta.get("host", "localhost")
        port = int(self.meta.get("port", 5432))
        dbname = self.meta.get("database", "")
        user = self.meta.get("username", "")
        password = self.secret or ""
        return f"postgresql://{user}:{password}@{host}:{port}/{dbname}"

    async def test_connection(self) -> tuple[bool, str]:
        dsn = self._build_dsn()
        try:
            conn = await asyncpg.connect(dsn=dsn, timeout=5)
            await conn.execute("SELECT 1")
            await conn.close()
            return True, "PostgreSQL bağlantısı başarılı."
        except Exception as exc:
            return False, f"PostgreSQL bağlantı hatası: {exc}"

    async def discover_schema(self) -> list[dict[str, Any]]:
        dsn = self._build_dsn()
        target_schema = self.meta.get("schema")  # İsteğe bağlı tek şema kısıtı

        conn = await asyncpg.connect(dsn=dsn, timeout=8)
        try:
            if target_schema:
                rows = await conn.fetch(
                    """
                    SELECT table_schema, table_name, column_name, data_type
                    FROM information_schema.columns
                    WHERE table_schema = $1
                    ORDER BY table_name, ordinal_position
                    """,
                    target_schema,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT table_schema, table_name, column_name, data_type
                    FROM information_schema.columns
                    WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
                    ORDER BY table_schema, table_name, ordinal_position
                    """
                )
        finally:
            await conn.close()

        tables_map: dict[str, dict[str, Any]] = {}
        for r in rows:
            full_name = f"{r['table_schema']}.{r['table_name']}"
            if full_name not in tables_map:
                tables_map[full_name] = {
                    "schema_name": r["table_schema"],
                    "table_name": r["table_name"],
                    "full_name": full_name,
                    "columns": [],
                }
            tables_map[full_name]["columns"].append(
                {
                    "name": r["column_name"],
                    "raw_type": r["data_type"],
                    "normalized_type": normalize_pg_type(r["data_type"]),
                }
            )
        return list(tables_map.values())

    def get_query_target(self) -> dict[str, Any]:
        return {
            "dsn": self._build_dsn(),
            "allowed_schema": self.meta.get("schema"),  # None ise sistem şemaları hariç tümü
        }


class StagingTableConnector(BaseConnector):
    """CSV/Excel ve REST API kaynaklarının imported_data şemasındaki ortak temel sınıfı."""

    async def _discover_single_staging_table(self, table_name: str) -> list[dict[str, Any]]:
        conn = await asyncpg.connect(dsn=settings.READONLY_DATABASE_URL, timeout=5)
        try:
            rows = await conn.fetch(
                """
                SELECT table_schema, table_name, column_name, data_type
                FROM information_schema.columns
                WHERE table_schema = 'imported_data' AND table_name = $1
                ORDER BY ordinal_position
                """,
                table_name,
            )
        finally:
            await conn.close()

        if not rows:
            return []

        return [
            {
                "schema_name": "imported_data",
                "table_name": table_name,
                "full_name": f"imported_data.{table_name}",
                "columns": [
                    {
                        "name": r["column_name"],
                        "raw_type": r["data_type"],
                        "normalized_type": normalize_pg_type(r["data_type"]),
                    }
                    for r in rows
                ],
            }
        ]

    def get_query_target(self) -> dict[str, Any]:
        return {
            "dsn": settings.READONLY_DATABASE_URL,
            "allowed_schema": "imported_data",
            "restricted_table": self.meta.get("target_table"),
        }


def _write_dataframe_to_staging(df: pd.DataFrame, table_name: str) -> int:
    """DataFrame sütunlarını temizler, tarih tiplerini algılar ve imported_data şemasına yazar."""
    if df.empty:
        raise ValueError("Aktarılacak veri seti boş.")

    # Yinelenen veya geçersiz sütun adlarını temizle
    used_cols: set[str] = set()
    clean_cols: list[str] = []
    for idx, col in enumerate(df.columns):
        base = sanitize_identifier(col, prefix=f"col_{idx}")
        candidate = base
        counter = 1
        while candidate in used_cols:
            candidate = f"{base}_{counter}"
            counter += 1
        used_cols.add(candidate)
        clean_cols.append(candidate)
    df.columns = clean_cols

    # Metin sütunları içinde ISO tarih formatına benzeyenleri otomatik datetime'a çevir
    for col in df.select_dtypes(include=["object"]).columns:
        sample = df[col].dropna().astype(str).head(20)
        if not sample.empty and sample.str.match(r"^\d{4}-\d{2}-\d{2}").all():
            parsed = pd.to_datetime(df[col], errors="coerce")
            if parsed.notna().sum() > 0:
                df[col] = parsed

    with sync_engine.begin() as conn:
        df.to_sql(
            name=table_name,
            con=conn,
            schema="imported_data",
            if_exists="replace",
            index=False,
            method="multi",
            chunksize=1000,
        )
    return len(df)


class FileConnector(StagingTableConnector):
    """CSV ve Excel (.xlsx, .xls) dosyalarını imported_data tablosuna dönüştüren bağlayıcı."""

    async def test_connection(self) -> tuple[bool, str]:
        table_name = self.meta.get("target_table")
        if not table_name:
            return False, "Hedef tablo tanımı eksik."
        schema = await self._discover_single_staging_table(table_name)
        if not schema:
            return False, "Yüklenen dosya tablosu veritabanında bulunamadı."
        return True, f"Dosya tablosu hazır ({len(schema[0]['columns'])} sütun)."

    async def discover_schema(self) -> list[dict[str, Any]]:
        table_name = self.meta.get("target_table", "")
        return await self._discover_single_staging_table(table_name)

    @staticmethod
    async def ingest_file(file_bytes: bytes, filename: str, existing_table: Optional[str] = None) -> tuple[str, int]:
        lower_name = filename.lower()

        def _parse_and_load() -> tuple[str, int]:
            if lower_name.endswith(".csv"):
                df = pd.read_csv(io.BytesIO(file_bytes))
            elif lower_name.endswith((".xlsx", ".xls")):
                df = pd.read_excel(io.BytesIO(file_bytes))
            else:
                raise ValueError("Yalnızca .csv, .xlsx veya .xls dosyaları desteklenir.")

            table_name = existing_table or f"file_{sanitize_identifier(filename.rsplit('.', 1)[0], 'tbl')}_{uuid.uuid4().hex[:6]}"
            row_count = _write_dataframe_to_staging(df, table_name)
            return table_name, row_count

        return await asyncio.to_thread(_parse_and_load)


class RestApiConnector(StagingTableConnector):
    """Harici JSON REST API uç noktasından veri çekip imported_data tablosuna yazan bağlayıcı."""

    def _build_headers(self) -> dict[str, str]:
        headers = {"Accept": "application/json"}
        if self.secret:
            headers["Authorization"] = f"Bearer {self.secret}"
        return headers

    def _extract_records(self, payload: Any) -> list[dict[str, Any]]:
        data_path = (self.meta.get("data_path") or "").strip()
        current = payload
        if data_path:
            for key in data_path.split("."):
                if isinstance(current, dict) and key in current:
                    current = current[key]
                else:
                    raise ValueError(f"JSON yanıtında '{data_path}' yolu bulunamadı.")
        if isinstance(current, list):
            return current
        if isinstance(current, dict):
            # Yaygın liste anahtarlarını otomatik dene
            for fallback_key in ("data", "items", "results", "records"):
                if isinstance(current.get(fallback_key), list):
                    return current[fallback_key]
            return [current]
        raise ValueError("API yanıtı tablo formatına dönüştürülebilir bir JSON listesi içermiyor.")

    async def test_connection(self) -> tuple[bool, str]:
        url = self.meta.get("url")
        if not url:
            return False, "API URL adresi belirtilmedi."
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(url, headers=self._build_headers())
                resp.raise_for_status()
                records = self._extract_records(resp.json())
            return True, f"API bağlantısı başarılı ({len(records)} kayıt okundu)."
        except Exception as exc:
            return False, f"REST API hatası: {exc}"

    async def sync_to_staging(self, existing_table: Optional[str] = None) -> tuple[str, int]:
        url = self.meta.get("url")
        if not url:
            raise ValueError("API URL adresi belirtilmedi.")

        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(url, headers=self._build_headers())
            resp.raise_for_status()
            records = self._extract_records(resp.json())

        def _normalize_and_store() -> tuple[str, int]:
            df = pd.json_normalize(records, sep="_")
            # Liste/dict tipindeki karmaşık alt alanları metne çevir ki SQL yazımı hata vermesin
            for col in df.columns:
                if df[col].apply(lambda v: isinstance(v, (list, dict))).any():
                    df[col] = df[col].astype(str)
            table_name = existing_table or f"api_{uuid.uuid4().hex[:8]}"
            row_count = _write_dataframe_to_staging(df, table_name)
            return table_name, row_count

        return await asyncio.to_thread(_normalize_and_store)

    async def discover_schema(self) -> list[dict[str, Any]]:
        table_name = self.meta.get("target_table", "")
        return await self._discover_single_staging_table(table_name)


def drop_staging_table(table_name: Optional[str]) -> None:
    """Kaynak silindiğinde imported_data altındaki geçici tabloyu kaldırır."""
    if not table_name:
        return
    safe_tbl = sanitize_identifier(table_name, "tbl")
    with sync_engine.begin() as conn:
        conn.execute(text(f'DROP TABLE IF EXISTS imported_data."{safe_tbl}" CASCADE'))


def get_connector(datasource: DataSource) -> BaseConnector:
    """DataSource modelinden uygun Connector nesnesini üreten Fabrika (Factory) metodu."""
    plain_secret = decrypt_secret(datasource.encrypted_secret)
    if datasource.source_type == "postgresql":
        return PostgresConnector("postgresql", datasource.connection_meta, plain_secret)
    if datasource.source_type == "file":
        return FileConnector("file", datasource.connection_meta, None)
    if datasource.source_type == "rest_api":
        return RestApiConnector("rest_api", datasource.connection_meta, plain_secret)
    raise ValueError(f"Desteklenmeyen kaynak türü: {datasource.source_type}")