import asyncio
import html as html_lib
import io
import ipaddress
import json
import re
import socket
import time
import uuid
import xml.etree.ElementTree as ET
from abc import ABC, abstractmethod
from datetime import datetime
from decimal import Decimal, InvalidOperation
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from typing import Any, Optional
from urllib.parse import quote_plus, urljoin, urlparse, urlunparse

import asyncpg
import httpx
import pandas as pd
from sqlalchemy import Numeric, create_engine, text

from app.config import settings
from app.database import redis_client
from app.models import DataSource
from app.security import decrypt_secret
from app.transforms import (
    DEFAULT_TRANSFORM_CHUNK_SIZE,
    apply_transform_steps,
    iter_transform_chunks,
)

# Sync engine yalnızca pandas.to_sql ile imported_data şemasına yazma işlemleri için kullanılır
sync_url = settings.SYNC_DATABASE_URL.replace("postgresql+psycopg://", "postgresql+psycopg2://")
if sync_url.startswith("postgresql://"):
    sync_url = sync_url.replace("postgresql://", "postgresql+psycopg2://", 1)

sync_engine = create_engine(sync_url, pool_pre_ping=True)

CTID_PATTERN = re.compile(r"^\(\d+,\d+\)$")

# Güvenlik ve kaynak tüketimi sınırları
MAX_UPLOAD_FILE_BYTES = 25 * 1024 * 1024  # 25 MB
MAX_INGEST_ROWS = 100_000
MAX_EXCEL_SHEETS = 20
MAX_API_RESPONSE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_NEWS_RESPONSE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_HTTP_REDIRECTS = 5

BLOCKED_INTERNAL_HOSTS = frozenset({
    "localhost",
    "localhost.localdomain",
    "postgres",
    "postgresql",
    "db",
    "redis",
    "backend",
    "frontend",
    "nginx",
    "metadata",
    "metadata.google.internal",
    "metadata.goog",
})

BLOCKED_HOST_SUFFIXES = (".local", ".internal", ".localhost", ".home.arpa")

_INFRA_IP_CACHE: tuple[float, frozenset[str]] = (0.0, frozenset())
_INFRA_IP_CACHE_TTL_SEC = 60.0


def sanitize_identifier(raw: str, prefix: str = "col") -> str:
    """Tablo ve sütun adlarını güvenli PostgreSQL tanımlayıcılarına dönüştürür."""
    cleaned = re.sub(r"[^a-zA-Z0-9_]", "_", str(raw).strip().lower())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    if not cleaned or not cleaned[0].isalpha():
        cleaned = f"{prefix}_{cleaned}"
    return cleaned[:60]


def _raw_table_name(safe_tbl: str) -> str:
    """Hedef staging tablosunun dokunulmamış ham veri tablosu adını üretir (<= 63 byte)."""
    return f"{safe_tbl[:58]}__raw"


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


def _safe_sql_chunksize(num_cols: int) -> int:
    """PostgreSQL'in 65.535 bind parametre sınırını aşmayacak güvenli batch boyutunu hesaplar."""
    cols = max(1, int(num_cols))
    return max(100, min(1000, 30_000 // cols))


def _infer_numeric_sqlalchemy_dtypes(df: pd.DataFrame) -> dict[str, Any]:
    """Decimal nesneleri içeren sütunları PostgreSQL'de DOUBLE PRECISION yerine NUMERIC(20, 4) yapar."""
    dtype_map: dict[str, Any] = {}
    for col in df.select_dtypes(include=["object"]).columns:
        non_null = df[col].dropna()
        if not non_null.empty and isinstance(non_null.iloc[0], Decimal):
            dtype_map[col] = Numeric(20, 4)
    return dtype_map


def _normalize_ip(ip_str: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address:
    ip_obj = ipaddress.ip_address(ip_str)
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped:
        return ip_obj.ipv4_mapped
    return ip_obj


def _parse_allowed_http_ports() -> set[int]:
    raw = getattr(settings, "ALLOWED_HTTP_PORTS", "80,443,8080,8443") or "80,443,8080,8443"
    ports: set[int] = set()
    for part in raw.split(","):
        p = part.strip()
        if p.isdigit():
            val = int(p)
            if 1 <= val <= 65535:
                ports.add(val)
    return ports or {80, 443}


def _parse_allowed_pg_ports() -> set[int]:
    raw = getattr(settings, "ALLOWED_PG_PORTS", "5432,5433,6432") or "5432,5433,6432"
    ports: set[int] = set()
    for part in raw.split(","):
        p = part.strip()
        if p.isdigit():
            val = int(p)
            if 1 <= val <= 65535:
                ports.add(val)
    return ports or {5432}


def _parse_connector_allowlist() -> tuple[set[str], tuple[str, ...], list[ipaddress.IPv4Network | ipaddress.IPv6Network]]:
    """ALLOWED_CONNECTOR_HOSTS ayarını domain, wildcard (*.domain) ve CIDR ağ listelerine ayırır."""
    raw = getattr(settings, "ALLOWED_CONNECTOR_HOSTS", "") or ""
    exact_hosts: set[str] = set()
    wildcard_suffixes: list[str] = []
    networks: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []

    for token in raw.split(","):
        item = token.strip().lower().rstrip(".")
        if not item:
            continue
        if item.startswith("*.") and len(item) > 2:
            wildcard_suffixes.append(item[1:])  # ".example.com"
            continue
        try:
            net = ipaddress.ip_network(item, strict=False)
            networks.append(net)
            continue
        except ValueError:
            pass
        exact_hosts.add(item)

    return exact_hosts, tuple(wildcard_suffixes), networks


def _matches_connector_allowlist(hostname: str, resolved_ips: list[str]) -> tuple[bool, bool]:
    """
    Dönüş: (allowlist_tanımlı_mı, hedef_izinli_mi)
    """
    exact_hosts, wildcard_suffixes, networks = _parse_connector_allowlist()
    if not exact_hosts and not wildcard_suffixes and not networks:
        return False, True

    host_lower = hostname.strip().lower().rstrip(".")
    if host_lower in exact_hosts:
        return True, True
    if any(host_lower.endswith(suffix) and len(host_lower) > len(suffix) for suffix in wildcard_suffixes):
        return True, True

    if networks and resolved_ips:
        for ip_str in resolved_ips:
            try:
                ip_obj = _normalize_ip(ip_str)
            except ValueError:
                continue
            if any(ip_obj in net for net in networks):
                return True, True

    return True, False


def _contains_private_ip(ips: list[str]) -> bool:
    for ip_str in ips:
        try:
            ip_obj = _normalize_ip(ip_str)
            if not ip_obj.is_global:
                return True
        except ValueError:
            return True
    return False


async def _get_own_infrastructure_ips() -> frozenset[str]:
    """Uygulamanın kendi PostgreSQL ve Redis servislerinin IP adreslerini tespit eder."""
    global _INFRA_IP_CACHE
    now = time.monotonic()
    cached_at, cached_ips = _INFRA_IP_CACHE
    if now - cached_at < _INFRA_IP_CACHE_TTL_SEC and cached_ips:
        return cached_ips

    infra_hosts: set[str] = set()
    for url_val in (
        settings.DATABASE_URL,
        settings.READONLY_DATABASE_URL,
        settings.SYNC_DATABASE_URL,
        settings.REDIS_URL,
    ):
        if not url_val:
            continue
        try:
            parsed = urlparse(url_val)
            if parsed.hostname:
                infra_hosts.add(parsed.hostname.strip().lower())
        except Exception:
            continue

    resolved: set[str] = set()
    for h in infra_hosts:
        try:
            ip_obj = _normalize_ip(h)
            resolved.add(str(ip_obj))
            continue
        except ValueError:
            pass

        try:
            infos = await asyncio.to_thread(socket.getaddrinfo, h, None, type=socket.SOCK_STREAM)
            for info in infos:
                if info[4] and info[4][0]:
                    try:
                        resolved.add(str(_normalize_ip(info[4][0])))
                    except ValueError:
                        pass
        except Exception:
            continue

    frozen = frozenset(resolved)
    _INFRA_IP_CACHE = (now, frozen)
    return frozen


def _is_ip_blocked(
    ip_str: str,
    *,
    allow_private_rfc1918: bool = False,
    infra_ips: frozenset[str] = frozenset(),
) -> bool:
    try:
        ip_obj = _normalize_ip(ip_str)
    except ValueError:
        return True

    if str(ip_obj) in infra_ips:
        return True

    if (
        ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    ):
        return True

    # Carrier-Grade NAT / Cloud Metadata (100.64.0.0/10) her zaman engellenir
    if isinstance(ip_obj, ipaddress.IPv4Address) and ip_obj in ipaddress.ip_network("100.64.0.0/10"):
        return True

    if allow_private_rfc1918:
        return False

    return not ip_obj.is_global


async def _resolve_host_ips(hostname: str, port: int) -> list[str]:
    try:
        ip_obj = _normalize_ip(hostname)
        return [str(ip_obj)]
    except ValueError:
        pass

    try:
        infos = await asyncio.to_thread(
            socket.getaddrinfo,
            hostname,
            port,
            type=socket.SOCK_STREAM,
        )
    except socket.gaierror as exc:
        raise ValueError(f"Alan adı çözümlenemedi ({hostname}): {exc}") from exc

    ips: list[str] = []
    for info in infos:
        sockaddr = info[4]
        if sockaddr and sockaddr[0]:
            try:
                norm = str(_normalize_ip(sockaddr[0]))
            except ValueError:
                continue
            if norm not in ips:
                ips.append(norm)
    if not ips:
        raise ValueError(f"Alan adı için geçerli IP bulunamadı: {hostname}")
    return ips


async def _resolve_and_pin_http_target(
    url: str,
    *,
    actor_role: Optional[str] = None,
) -> tuple[str, str, str, Optional[str]]:
    """
    SSRF ve DNS-rebinding doğrulaması yapar; TCP bağlantısı için çözümlenen IP'ye
    sabitlenmiş URL ile Host ve TLS SNI başlıklarını döndürür.
    """
    cleaned = (url or "").strip()
    parsed = urlparse(cleaned)

    if parsed.scheme not in ("http", "https"):
        raise ValueError("Yalnızca http:// ve https:// protokolleri desteklenir.")
    if parsed.username or parsed.password:
        raise ValueError("URL içinde gömülü kullanıcı adı veya parola kullanılamaz.")
    if not parsed.hostname:
        raise ValueError("Geçerli bir sunucu adresi (hostname) belirtilmelidir.")

    host_lower = parsed.hostname.strip().lower().rstrip(".")
    if host_lower in BLOCKED_INTERNAL_HOSTS or host_lower.endswith(BLOCKED_HOST_SUFFIXES):
        raise ValueError(f"Güvenlik politikası gereği iç ağ adreslerine erişilemez: {parsed.hostname}")

    default_port = 443 if parsed.scheme == "https" else 80
    port = parsed.port or default_port
    allowed_ports = _parse_allowed_http_ports()
    if port not in allowed_ports:
        raise ValueError(f"Güvenlik politikası gereği {port} portuna HTTP bağlantısı engellenmiştir.")

    ips = await _resolve_host_ips(host_lower, port)
    has_allowlist, is_allowlisted = _matches_connector_allowlist(host_lower, ips)
    if has_allowlist and not is_allowlisted:
        raise ValueError(
            f"Güvenlik politikası gereği '{parsed.hostname}' adresi izinli bağlantı listesinde (ALLOWED_CONNECTOR_HOSTS) yer almıyor."
        )

    allow_private = bool(getattr(settings, "ALLOW_PRIVATE_NETWORK_CONNECTORS", False)) or (
        has_allowlist and is_allowlisted
    )
    infra_ips = await _get_own_infrastructure_ips()

    for ip_str in ips:
        if _is_ip_blocked(ip_str, allow_private_rfc1918=allow_private, infra_ips=infra_ips):
            raise ValueError(
                f"Güvenlik politikası gereği yerel, özel ağ, altyapı veya metadata IP adresine erişilemez ({parsed.hostname})."
            )

    if _contains_private_ip(ips) and actor_role is not None and actor_role != "admin":
        raise ValueError(
            "Güvenlik politikası gereği özel ağ (private IP) üzerindeki HTTP/API adreslerine "
            "yalnızca Sistem Yöneticisi (admin) onayı ile bağlanılabilir."
        )

    pinned_ip = ips[0]
    ip_obj = _normalize_ip(pinned_ip)
    formatted_ip = f"[{pinned_ip}]" if isinstance(ip_obj, ipaddress.IPv6Address) else pinned_ip
    netloc_ip = f"{formatted_ip}:{port}" if parsed.port else formatted_ip
    host_header = f"{host_lower}:{port}" if parsed.port else host_lower

    pinned_url = urlunparse((
        parsed.scheme,
        netloc_ip,
        parsed.path or "/",
        parsed.params,
        parsed.query,
        "",
    ))

    is_ip_literal = False
    try:
        _normalize_ip(host_lower)
        is_ip_literal = True
    except ValueError:
        is_ip_literal = False

    sni_hostname = None if is_ip_literal else host_lower
    return cleaned, pinned_url, host_header, sni_hostname


async def validate_external_url(url: str, actor_role: Optional[str] = None) -> str:
    """REST API ve Haber/Web bağlayıcıları için SSRF doğrulaması yapar."""
    cleaned, _, _, _ = await _resolve_and_pin_http_target(url, actor_role=actor_role)
    return cleaned


async def _validate_external_pg_host(
    host: str,
    port: int,
    *,
    actor_role: Optional[str] = None,
) -> None:
    """Harici PostgreSQL bağlantısının iç servislere, yasaklı portlara veya yetkisiz özel ağlara yönlendirilmesini engeller."""
    host_lower = (host or "").strip().lower().rstrip(".")
    if not host_lower:
        raise ValueError("PostgreSQL sunucu adresi (host) belirtilmelidir.")
    if host_lower in BLOCKED_INTERNAL_HOSTS or host_lower.endswith(BLOCKED_HOST_SUFFIXES):
        raise ValueError(f"Güvenlik politikası gereği dahili servis adresine bağlanılamaz: {host}")

    allowed_pg_ports = _parse_allowed_pg_ports()
    if port not in allowed_pg_ports:
        raise ValueError(
            f"Güvenlik politikası gereği {port} portuna PostgreSQL bağlantısı engellenmiştir "
            f"(izinli portlar: {', '.join(str(p) for p in sorted(allowed_pg_ports))})."
        )

    ips = await _resolve_host_ips(host_lower, port)
    has_allowlist, is_allowlisted = _matches_connector_allowlist(host_lower, ips)
    if has_allowlist and not is_allowlisted:
        raise ValueError(
            f"Güvenlik politikası gereği '{host}' adresi izinli bağlantı listesinde (ALLOWED_CONNECTOR_HOSTS) yer almıyor."
        )

    allow_private = bool(getattr(settings, "ALLOW_PRIVATE_NETWORK_CONNECTORS", False)) or (
        has_allowlist and is_allowlisted
    )
    infra_ips = await _get_own_infrastructure_ips()

    for ip_str in ips:
        if _is_ip_blocked(ip_str, allow_private_rfc1918=allow_private, infra_ips=infra_ips):
            raise ValueError(f"Güvenlik politikası gereği bu hedef IP adresine bağlanılamaz ({host}).")

    if _contains_private_ip(ips) and actor_role is not None and actor_role != "admin":
        raise ValueError(
            "Güvenlik politikası gereği özel ağ (private IP) üzerindeki veritabanı bağlantıları "
            "yalnızca Sistem Yöneticisi (admin) onayı ile oluşturulabilir veya test edilebilir."
        )


async def _safe_http_get(
    client: httpx.AsyncClient,
    url: str,
    *,
    headers: dict[str, str],
    max_bytes: int,
    timeout: float = 15.0,
    max_redirects: int = MAX_HTTP_REDIRECTS,
    actor_role: Optional[str] = None,
) -> tuple[int, dict[str, str], bytes, str]:
    """SSRF ve DNS-rebinding korumalı HTTP GET istemcisi."""
    current_url = url
    for _ in range(max_redirects + 1):
        current_url, pinned_url, host_header, sni_hostname = await _resolve_and_pin_http_target(
            current_url,
            actor_role=actor_role,
        )
        req_headers = dict(headers)
        req_headers["Host"] = host_header
        extensions = {"sni_hostname": sni_hostname} if sni_hostname else {}

        async with client.stream(
            "GET",
            pinned_url,
            headers=req_headers,
            extensions=extensions,
            timeout=timeout,
            follow_redirects=False,
        ) as resp:
            if resp.status_code in (301, 302, 303, 307, 308):
                location = (resp.headers.get("location") or "").strip()
                if not location:
                    raise ValueError("Yönlendirme yanıtında hedef adres (Location) bulunamadı.")
                current_url = urljoin(current_url, location)
                continue

            content_length = resp.headers.get("content-length")
            if content_length and content_length.isdigit() and int(content_length) > max_bytes:
                raise ValueError(
                    f"Uzak sunucu yanıtı izin verilen boyut sınırını ({max_bytes // (1024 * 1024)} MB) aşıyor."
                )

            chunks = bytearray()
            async for chunk in resp.aiter_bytes():
                chunks.extend(chunk)
                if len(chunks) > max_bytes:
                    raise ValueError(
                        f"Uzak sunucu yanıtı izin verilen boyut sınırını ({max_bytes // (1024 * 1024)} MB) aştı."
                    )

            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            return resp.status_code, resp_headers, bytes(chunks), current_url

    raise ValueError("Çok fazla HTTP yönlendirmesi (redirect) nedeniyle istek durduruldu.")


def _decode_http_body(body_bytes: bytes, resp_headers: dict[str, str]) -> str:
    content_type = resp_headers.get("content-type", "")
    match = re.search(r"charset=([^\s;]+)", content_type, flags=re.I)
    encoding = match.group(1).strip("\"'") if match else "utf-8"
    try:
        return body_bytes.decode(encoding, errors="replace")
    except LookupError:
        return body_bytes.decode("utf-8", errors="replace")


async def invalidate_datasource_cache(datasource_id: int) -> None:
    """Kaynak güncellendiğinde veya silindiğinde ilgili sorgu önbelleklerini temizler."""
    try:
        pattern = f"query_cache:ds_{datasource_id}:*"
        keys = [key async for key in redis_client.scan_iter(match=pattern)]
        if keys:
            await redis_client.delete(*keys)
    except Exception:
        pass


class BaseConnector(ABC):
    """Tüm veri kaynakları için ortak soyut arayüz."""

    def __init__(
        self,
        source_type: str,
        connection_meta: dict[str, Any],
        plain_secret: Optional[str] = None,
        actor_role: Optional[str] = None,
    ):
        self.source_type = source_type
        self.meta = connection_meta or {}
        self.secret = plain_secret
        self.actor_role = actor_role

    @abstractmethod
    async def test_connection(self) -> tuple[bool, str]:
        ...

    @abstractmethod
    async def discover_schema(self) -> list[dict[str, Any]]:
        ...

    @abstractmethod
    def get_query_target(self) -> dict[str, Any]:
        ...


FORBIDDEN_SCHEMAS = frozenset({
    "public",
    "pg_catalog",
    "information_schema",
    "pg_toast",
})


class PostgresConnector(BaseConnector):
    """Harici (veya dahili örnek) PostgreSQL veritabanı bağlayıcısı."""

    def _validate_schema(self, schema: Optional[str]) -> Optional[str]:
        if not schema:
            return None
        normalized = schema.strip().lower()
        if normalized in FORBIDDEN_SCHEMAS or normalized.startswith("pg_"):
            raise ValueError(f"'{schema}' şemasına erişim güvenlik politikası gereği engellenmiştir.")
        return schema.strip()

    async def _ensure_safe_target(self) -> None:
        if self.meta.get("use_internal_sample"):
            return
        host = str(self.meta.get("host") or "").strip()
        port = int(self.meta.get("port") or 5432)
        await _validate_external_pg_host(host, port, actor_role=self.actor_role)

    def _build_dsn(self) -> str:
        if self.meta.get("use_internal_sample"):
            return settings.READONLY_DATABASE_URL

        host = str(self.meta.get("host", "")).strip()
        port = int(self.meta.get("port", 5432))
        dbname = quote_plus(str(self.meta.get("database", "")))
        user = quote_plus(str(self.meta.get("username", "")))
        password = quote_plus(str(self.secret or ""))
        return f"postgresql://{user}:{password}@{host}:{port}/{dbname}"

    async def test_connection(self) -> tuple[bool, str]:
        try:
            self._validate_schema(self.meta.get("schema"))
            await self._ensure_safe_target()
            dsn = self._build_dsn()
            conn = await asyncpg.connect(dsn=dsn, timeout=5)
            try:
                await conn.execute("SELECT 1", timeout=5)
            finally:
                await conn.close()
            return True, "PostgreSQL bağlantısı başarılı."
        except Exception as exc:
            return False, f"PostgreSQL bağlantı hatası: {exc}"

    async def discover_schema(self) -> list[dict[str, Any]]:
        await self._ensure_safe_target()
        dsn = self._build_dsn()
        target_schema = self._validate_schema(self.meta.get("schema"))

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
                    timeout=10,
                )
            else:
                rows = await conn.fetch(
                    """
                    SELECT table_schema, table_name, column_name, data_type
                    FROM information_schema.columns
                    WHERE LOWER(table_schema) NOT IN ('public', 'pg_catalog', 'information_schema', 'pg_toast')
                      AND LOWER(table_schema) NOT LIKE 'pg_%'
                    ORDER BY table_schema, table_name, ordinal_position
                    """,
                    timeout=10,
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
            "allowed_schema": self._validate_schema(self.meta.get("schema")),
        }


class StagingTableConnector(BaseConnector):
    """CSV/Excel, REST API ve Haber/Web kaynaklarının imported_data şemasındaki ortak temel sınıfı."""

    async def _discover_staging_tables(self, table_entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
        valid_entries = [e for e in table_entries if e.get("table_name")]
        if not valid_entries:
            return []

        table_names = [e["table_name"] for e in valid_entries]
        entry_map = {e["table_name"]: e for e in valid_entries}

        conn = await asyncpg.connect(dsn=settings.READONLY_DATABASE_URL, timeout=5)
        try:
            rows = await conn.fetch(
                """
                SELECT table_schema, table_name, column_name, data_type
                FROM information_schema.columns
                WHERE table_schema = 'imported_data' AND table_name = ANY($1::text[])
                ORDER BY table_name, ordinal_position
                """,
                table_names,
                timeout=10,
            )
        finally:
            await conn.close()

        cols_by_table: dict[str, list[dict[str, str]]] = {}
        for r in rows:
            cols_by_table.setdefault(r["table_name"], []).append(
                {
                    "name": r["column_name"],
                    "raw_type": r["data_type"],
                    "normalized_type": normalize_pg_type(r["data_type"]),
                }
            )

        discovered: list[dict[str, Any]] = []
        for tname in table_names:
            cols = cols_by_table.get(tname)
            if not cols:
                continue
            meta_entry = entry_map[tname]
            discovered.append(
                {
                    "schema_name": "imported_data",
                    "table_name": tname,
                    "full_name": f"imported_data.{tname}",
                    "display_name": meta_entry.get("sheet_name") or tname,
                    "row_count": meta_entry.get("row_count"),
                    "columns": cols,
                }
            )
        return discovered

    async def _discover_single_staging_table(self, table_name: str) -> list[dict[str, Any]]:
        if not table_name:
            return []
        return await self._discover_staging_tables(
            [
                {
                    "table_name": table_name,
                    "sheet_name": self.meta.get("sheet_name"),
                    "row_count": self.meta.get("row_count"),
                }
            ]
        )

    def _get_allowed_table_names(self) -> list[str]:
        target_tables = self.meta.get("target_tables")
        if isinstance(target_tables, list) and target_tables:
            names = [t.get("table_name") for t in target_tables if isinstance(t, dict) and t.get("table_name")]
            if names:
                return names
        single = self.meta.get("target_table")
        return [single] if single else []

    def get_query_target(self) -> dict[str, Any]:
        allowed = self._get_allowed_table_names()
        return {
            "dsn": settings.READONLY_DATABASE_URL,
            "allowed_schema": "imported_data",
            "restricted_table": allowed[0] if len(allowed) == 1 else None,
            "restricted_tables": allowed,
        }


def _clean_dataframe_columns(df: pd.DataFrame) -> pd.DataFrame:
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

    for col in df.select_dtypes(include=["object"]).columns:
        sample = df[col].dropna().astype(str).head(20)
        if not sample.empty and sample.str.match(r"^\d{4}-\d{2}-\d{2}").all():
            parsed = pd.to_datetime(df[col], errors="coerce")
            if parsed.notna().sum() > 0:
                df[col] = parsed
    return df


def _read_csv_bounded(file_bytes: bytes) -> pd.DataFrame:
    """CSV dosyasını chunk'lar halinde okuyarak MAX_INGEST_ROWS aşımını erken yakalar."""
    chunks: list[pd.DataFrame] = []
    total_rows = 0
    for chunk in pd.read_csv(io.BytesIO(file_bytes), chunksize=DEFAULT_TRANSFORM_CHUNK_SIZE):
        total_rows += int(len(chunk))
        if total_rows > MAX_INGEST_ROWS:
            raise ValueError(
                f"Tek seferde en fazla {MAX_INGEST_ROWS:,} satır aktarılabilir (dosya sınırı aşıldı)."
            )
        chunks.append(chunk)
    if not chunks:
        return pd.DataFrame()
    return chunks[0] if len(chunks) == 1 else pd.concat(chunks, ignore_index=True)


def _table_exists_sync(conn, safe_tbl: str) -> bool:
    row = conn.execute(
        text(
            """
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'imported_data' AND table_name = :tbl
            """
        ),
        {"tbl": safe_tbl},
    ).first()
    return row is not None


def _ensure_raw_table_sync(conn, safe_tbl: str) -> str:
    """Ham veri tablosu (__raw) yoksa mevcut tablodan ilk kopyayı oluşturur."""
    raw_tbl = _raw_table_name(safe_tbl)
    if not _table_exists_sync(conn, raw_tbl):
        if not _table_exists_sync(conn, safe_tbl):
            raise ValueError("Kaynak veri tablosu veritabanında bulunamadı.")
        conn.execute(
            text(f'CREATE TABLE imported_data."{raw_tbl}" AS SELECT * FROM imported_data."{safe_tbl}"')
        )
    return raw_tbl


def _write_dataframe_to_staging(
    df: pd.DataFrame,
    table_name: str,
    mode: str = "replace",
    enforce_existing_schema: bool = False,
    transform_steps: Optional[list[dict[str, Any]]] = None,
) -> tuple[int, int]:
    """
    Ham veriyi imported_data.<tbl>__raw tablosunda korur, varsa Power Query
    dönüşüm adımlarını chunked/streaming biçimde uygular ve sonucu imported_data.<tbl> tablosuna yazar.
    Dönüş: (ham_satir_sayisi, yuklenen_satir_sayisi)
    """
    if df.empty:
        raise ValueError("Aktarılacak veri seti boş.")
    if len(df) > MAX_INGEST_ROWS:
        raise ValueError(
            f"Tek seferde en fazla {MAX_INGEST_ROWS:,} satır aktarılabilir (yüklenen: {len(df):,})."
        )
    if mode not in ("replace", "append"):
        raise ValueError("Geçersiz yazma modu ('replace' veya 'append').")

    df = _clean_dataframe_columns(df.copy())
    safe_tbl = sanitize_identifier(table_name, "tbl")
    raw_tbl = _raw_table_name(safe_tbl)
    raw_dtypes = _infer_numeric_sqlalchemy_dtypes(df)
    raw_sql_chunk = _safe_sql_chunksize(len(df.columns))

    with sync_engine.begin() as conn:
        if not _table_exists_sync(conn, raw_tbl) and _table_exists_sync(conn, safe_tbl):
            conn.execute(
                text(f'CREATE TABLE imported_data."{raw_tbl}" AS SELECT * FROM imported_data."{safe_tbl}"')
            )

        existing_raw_cols_rows = conn.execute(
            text(
                """
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema = 'imported_data' AND table_name = :tbl
                ORDER BY ordinal_position
                """
            ),
            {"tbl": raw_tbl},
        ).fetchall()

        if existing_raw_cols_rows and (mode == "append" or enforce_existing_schema):
            existing_cols = [r[0] for r in existing_raw_cols_rows]
            missing_cols = [c for c in existing_cols if c not in df.columns]
            if missing_cols:
                raise ValueError(
                    "Yüklenen dosya mevcut ham tablo yapısıyla uyuşmuyor. "
                    f"Eksik sütunlar: {', '.join(missing_cols)}"
                )

            aligned_df = df[existing_cols].copy()

            if mode == "replace":
                conn.execute(text(f'TRUNCATE TABLE imported_data."{raw_tbl}"'))

            aligned_df.to_sql(
                name=raw_tbl,
                con=conn,
                schema="imported_data",
                if_exists="append",
                index=False,
                method="multi",
                chunksize=raw_sql_chunk,
                dtype=raw_dtypes or None,
            )

            raw_total = int(
                conn.execute(text(f'SELECT COUNT(*) FROM imported_data."{raw_tbl}"')).scalar_one()
            )
            if raw_total > MAX_INGEST_ROWS:
                raise ValueError(
                    f"Toplam ham satır sayısı ({raw_total:,}) maksimum sınırı ({MAX_INGEST_ROWS:,}) aşıyor."
                )

            raw_chunk_iter = pd.read_sql_query(
                text(f'SELECT * FROM imported_data."{raw_tbl}"'),
                con=conn,
                chunksize=DEFAULT_TRANSFORM_CHUNK_SIZE,
            )
        else:
            df.to_sql(
                name=raw_tbl,
                con=conn,
                schema="imported_data",
                if_exists="replace",
                index=False,
                method="multi",
                chunksize=raw_sql_chunk,
                dtype=raw_dtypes or None,
            )
            raw_total = int(len(df))
            raw_chunk_iter = (
                df.iloc[start : start + DEFAULT_TRANSFORM_CHUNK_SIZE].copy()
                for start in range(0, len(df), DEFAULT_TRANSFORM_CHUNK_SIZE)
            )

        active_steps = [s for s in (transform_steps or []) if s.get("enabled", True)]
        if not active_steps and not (existing_raw_cols_rows and mode == "append"):
            df.to_sql(
                name=safe_tbl,
                con=conn,
                schema="imported_data",
                if_exists="replace",
                index=False,
                method="multi",
                chunksize=raw_sql_chunk,
                dtype=raw_dtypes or None,
            )
            return raw_total, raw_total

        stats_meta: dict[str, Any] = {}
        first_written = False
        for out_chunk in iter_transform_chunks(raw_chunk_iter, transform_steps, stats_out=stats_meta):
            out_dtypes = _infer_numeric_sqlalchemy_dtypes(out_chunk)
            out_sql_chunk = _safe_sql_chunksize(len(out_chunk.columns))
            out_chunk.to_sql(
                name=safe_tbl,
                con=conn,
                schema="imported_data",
                if_exists="append" if first_written else "replace",
                index=False,
                method="multi",
                chunksize=out_sql_chunk,
                dtype=out_dtypes or None,
            )
            first_written = True

        return raw_total, int(stats_meta.get("loaded_row_count", 0))


async def preview_staging_transforms(
    table_name: str,
    steps: list[dict[str, Any]],
    limit: int = 100,
) -> dict[str, Any]:
    """Ham tablo (__raw) üzerinde canlı tabloyu bozmadan dönüşüm adımlarını önizler."""
    safe_tbl = sanitize_identifier(table_name, "tbl")

    def _run_preview() -> dict[str, Any]:
        with sync_engine.begin() as conn:
            raw_tbl = _ensure_raw_table_sync(conn, safe_tbl)
            raw_total = int(
                conn.execute(text(f'SELECT COUNT(*) FROM imported_data."{raw_tbl}"')).scalar_one()
            )
            sample_df = pd.read_sql_query(
                text(f'SELECT * FROM imported_data."{raw_tbl}" LIMIT :lim'),
                con=conn,
                params={"lim": limit},
            )

        out_df, step_results = apply_transform_steps(sample_df, steps)
        cols = []
        for col_name, dtype in out_df.dtypes.items():
            dt_str = str(dtype).lower()
            non_null_sample = out_df[col_name].dropna()
            is_dec_col = not non_null_sample.empty and isinstance(non_null_sample.iloc[0], Decimal)
            if is_dec_col or any(k in dt_str for k in ("int", "float", "decimal")):
                ntype = "number"
            elif "datetime" in dt_str or "date" in dt_str:
                ntype = "date"
            elif "bool" in dt_str:
                ntype = "boolean"
            else:
                ntype = "text"
            cols.append({
                "name": str(col_name),
                "raw_type": "numeric" if is_dec_col else str(dtype),
                "normalized_type": ntype,
            })

        records = []
        for _, row in out_df.head(limit).iterrows():
            rec: dict[str, Any] = {}
            for col_name in out_df.columns:
                val = row[col_name]
                if val is None or (isinstance(val, float) and pd.isna(val)) or pd.isna(val):
                    rec[str(col_name)] = None
                else:
                    rec[str(col_name)] = _serialize_cell(val)
            records.append(rec)

        return {
            "columns": cols,
            "rows": records,
            "raw_total_count": raw_total,
            "preview_in_count": int(len(sample_df)),
            "preview_out_count": int(len(out_df)),
            "step_results": step_results,
        }

    return await asyncio.to_thread(_run_preview)


async def rerun_staging_transforms(
    table_name: str,
    steps: list[dict[str, Any]],
) -> tuple[int, int, list[dict[str, Any]]]:
    """Kayıtlı ham tablodan (__raw) tüm dönüşüm adımlarını streaming biçimde yeniden çalıştırıp hedef tabloyu günceller."""
    safe_tbl = sanitize_identifier(table_name, "tbl")

    def _apply_full() -> tuple[int, int, list[dict[str, Any]]]:
        with sync_engine.begin() as conn:
            raw_tbl = _ensure_raw_table_sync(conn, safe_tbl)
            raw_count = int(
                conn.execute(text(f'SELECT COUNT(*) FROM imported_data."{raw_tbl}"')).scalar_one()
            )
            raw_chunks = pd.read_sql_query(
                text(f'SELECT * FROM imported_data."{raw_tbl}"'),
                con=conn,
                chunksize=DEFAULT_TRANSFORM_CHUNK_SIZE,
            )
            stats_meta: dict[str, Any] = {}
            first_written = False
            for out_chunk in iter_transform_chunks(raw_chunks, steps, stats_out=stats_meta):
                out_dtypes = _infer_numeric_sqlalchemy_dtypes(out_chunk)
                out_sql_chunk = _safe_sql_chunksize(len(out_chunk.columns))
                out_chunk.to_sql(
                    name=safe_tbl,
                    con=conn,
                    schema="imported_data",
                    if_exists="append" if first_written else "replace",
                    index=False,
                    method="multi",
                    chunksize=out_sql_chunk,
                    dtype=out_dtypes or None,
                )
                first_written = True

            return (
                raw_count,
                int(stats_meta.get("loaded_row_count", 0)),
                stats_meta.get("step_results", []),
            )

    return await asyncio.to_thread(_apply_full)


class FileConnector(StagingTableConnector):
    """CSV ve çok sayfalı Excel (.xlsx, .xls) dosyalarını imported_data tablolarına dönüştüren bağlayıcı."""

    def _get_table_entries(self) -> list[dict[str, Any]]:
        target_tables = self.meta.get("target_tables")
        if isinstance(target_tables, list) and target_tables:
            return [t for t in target_tables if isinstance(t, dict) and t.get("table_name")]
        single = self.meta.get("target_table")
        if single:
            return [
                {
                    "table_name": single,
                    "sheet_name": self.meta.get("sheet_name") or self.meta.get("filename") or single,
                    "row_count": self.meta.get("row_count"),
                }
            ]
        return []

    @staticmethod
    def validate_file_bytes(file_bytes: bytes) -> None:
        if not file_bytes:
            raise ValueError("Yüklenen dosya boş.")
        if len(file_bytes) > MAX_UPLOAD_FILE_BYTES:
            raise ValueError(
                f"Dosya boyutu izin verilen sınırı ({MAX_UPLOAD_FILE_BYTES // (1024 * 1024)} MB) aşıyor."
            )

    async def test_connection(self) -> tuple[bool, str]:
        entries = self._get_table_entries()
        if not entries:
            return False, "Hedef tablo tanımı eksik."
        schema = await self._discover_staging_tables(entries)
        if not schema:
            return False, "Yüklenen dosya tabloları veritabanında bulunamadı."
        total_cols = sum(len(t["columns"]) for t in schema)
        return True, f"{len(schema)} sayfa/tablo hazır (Toplam {total_cols} sütun)."

    async def discover_schema(self) -> list[dict[str, Any]]:
        return await self._discover_staging_tables(self._get_table_entries())

    @staticmethod
    async def inspect_file(file_bytes: bytes, filename: str) -> dict[str, Any]:
        """Dosya yüklenmeden önce sayfa (sheet) listesini, satır sayılarını ve sütun adlarını inceler."""
        FileConnector.validate_file_bytes(file_bytes)
        lower_name = filename.lower()

        def _inspect() -> dict[str, Any]:
            if lower_name.endswith(".csv"):
                df = _read_csv_bounded(file_bytes)
                return {
                    "filename": filename,
                    "is_excel": False,
                    "sheets": [
                        {
                            "name": "CSV",
                            "row_count": int(len(df)),
                            "columns": [str(c) for c in df.columns[:12]],
                        }
                    ],
                }

            if lower_name.endswith((".xlsx", ".xls")):
                xls = pd.ExcelFile(io.BytesIO(file_bytes))
                if len(xls.sheet_names) > MAX_EXCEL_SHEETS:
                    raise ValueError(f"Excel dosyasında en fazla {MAX_EXCEL_SHEETS} sayfa desteklenir.")
                sheets_info: list[dict[str, Any]] = []
                for sname in xls.sheet_names:
                    df_sheet = pd.read_excel(xls, sheet_name=sname)
                    sheets_info.append(
                        {
                            "name": str(sname),
                            "row_count": int(len(df_sheet)),
                            "columns": [str(c) for c in df_sheet.columns[:12]],
                        }
                    )
                return {
                    "filename": filename,
                    "is_excel": True,
                    "sheets": sheets_info,
                }

            raise ValueError("Yalnızca .csv, .xlsx veya .xls dosyaları desteklenir.")

        return await asyncio.to_thread(_inspect)

    @staticmethod
    async def ingest_file_multi(
        file_bytes: bytes,
        filename: str,
        sheet_names: Optional[list[str]] = None,
    ) -> list[dict[str, Any]]:
        """Excel dosyasındaki tüm (veya seçili) sayfaları tek kaynak altında ayrı tablolar olarak yükler."""
        FileConnector.validate_file_bytes(file_bytes)
        lower_name = filename.lower()

        def _parse_and_load_all() -> list[dict[str, Any]]:
            base_part = sanitize_identifier(filename.rsplit(".", 1)[0], "tbl")[:20]

            if lower_name.endswith(".csv"):
                df = _read_csv_bounded(file_bytes)
                table_name = f"file_{base_part}_{uuid.uuid4().hex[:6]}"
                raw_count, row_count = _write_dataframe_to_staging(df, table_name, mode="replace")
                return [
                    {
                        "sheet_name": filename.rsplit(".", 1)[0],
                        "table_name": table_name,
                        "raw_row_count": raw_count,
                        "row_count": row_count,
                    }
                ]

            if lower_name.endswith((".xlsx", ".xls")):
                xls = pd.ExcelFile(io.BytesIO(file_bytes))
                requested = [s.strip() for s in (sheet_names or []) if s and s.strip()]
                target_sheets = requested if requested else list(xls.sheet_names)
                if len(target_sheets) > MAX_EXCEL_SHEETS:
                    raise ValueError(f"En fazla {MAX_EXCEL_SHEETS} Excel sayfası aynı anda yüklenebilir.")

                imported: list[dict[str, Any]] = []
                created_tables: list[str] = []
                try:
                    for sname in target_sheets:
                        if sname not in xls.sheet_names:
                            raise ValueError(f"'{sname}' sayfası Excel dosyasında bulunamadı.")
                        df_sheet = pd.read_excel(xls, sheet_name=sname)
                        if df_sheet.empty:
                            continue
                        sheet_part = sanitize_identifier(sname, "sheet")[:18]
                        table_name = f"file_{base_part}_{sheet_part}_{uuid.uuid4().hex[:6]}"
                        raw_count, row_count = _write_dataframe_to_staging(df_sheet, table_name, mode="replace")
                        created_tables.append(table_name)
                        imported.append(
                            {
                                "sheet_name": str(sname),
                                "table_name": table_name,
                                "raw_row_count": raw_count,
                                "row_count": row_count,
                            }
                        )
                except Exception:
                    for tbl in created_tables:
                        drop_staging_table(tbl)
                    raise

                if not imported:
                    raise ValueError("Seçilen Excel sayfalarında aktarılacak veri bulunamadı.")
                return imported

            raise ValueError("Yalnızca .csv, .xlsx veya .xls dosyaları desteklenir.")

        return await asyncio.to_thread(_parse_and_load_all)

    @staticmethod
    async def ingest_file(
        file_bytes: bytes,
        filename: str,
        existing_table: Optional[str] = None,
        mode: str = "replace",
        sheet_name: Optional[str] = None,
        transform_steps: Optional[list[dict[str, Any]]] = None,
    ) -> tuple[str, int, int]:
        FileConnector.validate_file_bytes(file_bytes)
        lower_name = filename.lower()

        def _parse_and_load() -> tuple[str, int, int]:
            if lower_name.endswith(".csv"):
                df = _read_csv_bounded(file_bytes)
            elif lower_name.endswith((".xlsx", ".xls")):
                xls = pd.ExcelFile(io.BytesIO(file_bytes))
                if sheet_name:
                    if sheet_name not in xls.sheet_names:
                        raise ValueError(f"'{sheet_name}' sayfası Excel dosyasında bulunamadı.")
                    df = pd.read_excel(xls, sheet_name=sheet_name)
                else:
                    df = pd.read_excel(xls, sheet_name=0)
            else:
                raise ValueError("Yalnızca .csv, .xlsx veya .xls dosyaları desteklenir.")

            if existing_table:
                table_name = existing_table
            else:
                base_part = sanitize_identifier(filename.rsplit(".", 1)[0], "tbl")[:20]
                if sheet_name:
                    sheet_part = sanitize_identifier(sheet_name, "sheet")[:18]
                    table_name = f"file_{base_part}_{sheet_part}_{uuid.uuid4().hex[:6]}"
                else:
                    table_name = f"file_{base_part}_{uuid.uuid4().hex[:6]}"

            raw_count, row_count = _write_dataframe_to_staging(
                df,
                table_name,
                mode=mode,
                enforce_existing_schema=bool(existing_table),
                transform_steps=transform_steps,
            )
            return table_name, raw_count, row_count

        return await asyncio.to_thread(_parse_and_load)


# --- Staging Tablo Satır Okuma ve Düzenleme Yardımcıları ---

def _get_staging_columns_sync(conn, safe_tbl: str) -> list[dict[str, str]]:
    rows = conn.execute(
        text(
            """
            SELECT column_name, data_type
            FROM information_schema.columns
            WHERE table_schema = 'imported_data' AND table_name = :tbl
            ORDER BY ordinal_position
            """
        ),
        {"tbl": safe_tbl},
    ).fetchall()
    if not rows:
        raise ValueError("Hedef veri tablosu veritabanında bulunamadı.")
    return [
        {
            "name": r[0],
            "raw_type": r[1],
            "normalized_type": normalize_pg_type(r[1]),
        }
        for r in rows
    ]


def _coerce_cell_value(val: Any, normalized_type: str) -> Any:
    if val is None:
        return None
    if isinstance(val, str):
        trimmed = val.strip()
        if trimmed == "" or trimmed.lower() == "null":
            return None
        val = trimmed

    if normalized_type == "number":
        if isinstance(val, Decimal):
            if not val.is_finite():
                raise ValueError(f"Sayısal alana geçersiz değer girildi: '{val}'")
            return val
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            return Decimal(str(val))
        s = str(val).replace(" ", "")
        if "," in s and "." in s:
            s = s.replace(".", "").replace(",", ".")
        elif "," in s:
            s = s.replace(",", ".")
        try:
            dec = Decimal(s)
            if not dec.is_finite():
                raise ValueError(f"Sayısal alana geçersiz değer girildi: '{val}'")
            return dec
        except (InvalidOperation, ValueError):
            raise ValueError(f"Sayısal alana geçersiz değer girildi: '{val}'")

    if normalized_type == "date":
        parsed = pd.to_datetime(val, errors="coerce")
        if pd.isna(parsed):
            raise ValueError(f"Tarih alanına geçersiz değer girildi: '{val}'")
        return parsed.to_pydatetime().replace(tzinfo=None)

    if normalized_type == "boolean":
        if isinstance(val, bool):
            return val
        low = str(val).lower()
        if low in ("true", "1", "evet", "yes"):
            return True
        if low in ("false", "0", "hayır", "hayir", "no"):
            return False
        raise ValueError(f"Mantıksal alana geçersiz değer girildi: '{val}'")

    return str(val)


def _serialize_cell(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, Decimal):
        if not val.is_finite():
            return None
        norm = val.normalize()
        return int(norm) if norm == norm.to_integral_value() else float(val)
    if isinstance(val, datetime):
        return val.strftime("%Y-%m-%d %H:%M:%S") if (val.hour or val.minute) else val.strftime("%Y-%m-%d")
    if hasattr(val, "isoformat"):
        return val.isoformat()
    if hasattr(val, "item"):
        return val.item()
    return val


async def fetch_staging_rows(table_name: str, limit: int = 200) -> dict[str, Any]:
    safe_tbl = sanitize_identifier(table_name, "tbl")

    def _query() -> dict[str, Any]:
        with sync_engine.begin() as conn:
            cols = _get_staging_columns_sync(conn, safe_tbl)
            total = conn.execute(
                text(f'SELECT COUNT(*) FROM imported_data."{safe_tbl}"')
            ).scalar_one()
            raw_rows = conn.execute(
                text(f'SELECT ctid::text AS _row_id, * FROM imported_data."{safe_tbl}" LIMIT :lim'),
                {"lim": limit},
            ).mappings().all()

            items = []
            for r in raw_rows:
                row_dict = {"_row_id": r["_row_id"]}
                for c in cols:
                    row_dict[c["name"]] = _serialize_cell(r[c["name"]])
                items.append(row_dict)

            return {"columns": cols, "rows": items, "total_count": int(total)}

    return await asyncio.to_thread(_query)


async def insert_staging_row(table_name: str, row_data: dict[str, Any]) -> int:
    safe_tbl = sanitize_identifier(table_name, "tbl")

    def _insert() -> int:
        with sync_engine.begin() as conn:
            cols = _get_staging_columns_sync(conn, safe_tbl)
            col_names = []
            placeholders = []
            params: dict[str, Any] = {}

            for idx, c in enumerate(cols):
                cname = c["name"]
                if cname in row_data:
                    col_names.append(f'"{cname}"')
                    placeholders.append(f":v_{idx}")
                    params[f"v_{idx}"] = _coerce_cell_value(row_data[cname], c["normalized_type"])

            if not col_names:
                raise ValueError("Eklenecek geçerli sütun verisi bulunamadı.")

            sql = (
                f'INSERT INTO imported_data."{safe_tbl}" ({", ".join(col_names)}) '
                f'VALUES ({", ".join(placeholders)})'
            )
            conn.execute(text(sql), params)
            total = conn.execute(
                text(f'SELECT COUNT(*) FROM imported_data."{safe_tbl}"')
            ).scalar_one()
            return int(total)

    return await asyncio.to_thread(_insert)


async def update_staging_row(table_name: str, row_id: str, row_data: dict[str, Any]) -> int:
    if not CTID_PATTERN.match(row_id or ""):
        raise ValueError("Geçersiz satır kimliği.")
    safe_tbl = sanitize_identifier(table_name, "tbl")

    def _update() -> int:
        with sync_engine.begin() as conn:
            cols = _get_staging_columns_sync(conn, safe_tbl)
            assignments = []
            params: dict[str, Any] = {"row_id": row_id}

            for idx, c in enumerate(cols):
                cname = c["name"]
                if cname in row_data:
                    assignments.append(f'"{cname}" = :v_{idx}')
                    params[f"v_{idx}"] = _coerce_cell_value(row_data[cname], c["normalized_type"])

            if not assignments:
                raise ValueError("Güncellenecek alan belirtilmedi.")

            sql = (
                f'UPDATE imported_data."{safe_tbl}" '
                f'SET {", ".join(assignments)} '
                f'WHERE ctid = CAST(:row_id AS tid)'
            )
            res = conn.execute(text(sql), params)
            if res.rowcount == 0:
                raise ValueError("Güncellenecek satır bulunamadı; tablo yenilenmiş olabilir.")
            total = conn.execute(
                text(f'SELECT COUNT(*) FROM imported_data."{safe_tbl}"')
            ).scalar_one()
            return int(total)

    return await asyncio.to_thread(_update)


async def delete_staging_row(table_name: str, row_id: str) -> int:
    if not CTID_PATTERN.match(row_id or ""):
        raise ValueError("Geçersiz satır kimliği.")
    safe_tbl = sanitize_identifier(table_name, "tbl")

    def _delete() -> int:
        with sync_engine.begin() as conn:
            _get_staging_columns_sync(conn, safe_tbl)
            res = conn.execute(
                text(f'DELETE FROM imported_data."{safe_tbl}" WHERE ctid = CAST(:row_id AS tid)'),
                {"row_id": row_id},
            )
            if res.rowcount == 0:
                raise ValueError("Silinecek satır bulunamadı.")
            total = conn.execute(
                text(f'SELECT COUNT(*) FROM imported_data."{safe_tbl}"')
            ).scalar_one()
            return int(total)

    return await asyncio.to_thread(_delete)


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
            for fallback_key in ("data", "items", "results", "records"):
                if isinstance(current.get(fallback_key), list):
                    return current[fallback_key]
            return [current]
        raise ValueError("API yanıtı tablo formatına dönüştürülebilir bir JSON listesi içermiyor.")

    async def _fetch_records(self, timeout: float = 15.0) -> list[dict[str, Any]]:
        url = self.meta.get("url")
        if not url:
            raise ValueError("API URL adresi belirtilmedi.")

        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False, trust_env=False) as client:
            status_code, resp_headers, body_bytes, _ = await _safe_http_get(
                client,
                url,
                headers=self._build_headers(),
                max_bytes=MAX_API_RESPONSE_BYTES,
                timeout=timeout,
                actor_role=self.actor_role,
            )

        if status_code >= 400:
            raise ValueError(f"Uzak API HTTP {status_code} hata kodu döndürdü.")

        try:
            payload = json.loads(_decode_http_body(body_bytes, resp_headers))
        except json.JSONDecodeError as exc:
            raise ValueError(f"API yanıtı geçerli bir JSON değil: {exc}") from exc

        records = self._extract_records(payload)
        if len(records) > MAX_INGEST_ROWS:
            raise ValueError(f"API yanıtı maksimum satır sınırını ({MAX_INGEST_ROWS:,}) aşıyor.")
        return records

    async def test_connection(self) -> tuple[bool, str]:
        try:
            records = await self._fetch_records(timeout=10.0)
            return True, f"API bağlantısı başarılı ({len(records)} kayıt okundu)."
        except Exception as exc:
            return False, f"REST API hatası: {exc}"

    async def sync_to_staging(
        self,
        existing_table: Optional[str] = None,
        transform_steps: Optional[list[dict[str, Any]]] = None,
    ) -> tuple[str, int, int]:
        records = await self._fetch_records(timeout=15.0)

        def _normalize_and_store() -> tuple[str, int, int]:
            df = pd.json_normalize(records, sep="_")
            for col in df.columns:
                if df[col].apply(lambda v: isinstance(v, (list, dict))).any():
                    df[col] = df[col].astype(str)
            table_name = existing_table or f"api_{uuid.uuid4().hex[:8]}"
            raw_count, row_count = _write_dataframe_to_staging(
                df,
                table_name,
                mode="replace",
                transform_steps=transform_steps,
            )
            return table_name, raw_count, row_count

        return await asyncio.to_thread(_normalize_and_store)

    async def discover_schema(self) -> list[dict[str, Any]]:
        table_name = self.meta.get("target_table", "")
        return await self._discover_single_staging_table(table_name)


# --- Haber / Web İzleme Yardımcıları ---

def _tr_lower(text_val: str) -> str:
    """Türkçe karakter duyarlı küçük harf dönüşümü (İ->i, I->ı)."""
    return (
        str(text_val)
        .replace("İ", "i")
        .replace("I", "ı")
        .replace("Ş", "ş")
        .replace("Ğ", "ğ")
        .replace("Ü", "ü")
        .replace("Ö", "ö")
        .replace("Ç", "ç")
        .lower()
    )


def _strip_html(raw: Optional[str]) -> str:
    if not raw:
        return ""
    cleaned = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", str(raw), flags=re.I | re.S)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = html_lib.unescape(cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _parse_news_date(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    val = str(raw).strip()
    if not val:
        return None
    try:
        dt = parsedate_to_datetime(val)
        return dt.replace(tzinfo=None)
    except Exception:
        pass
    try:
        iso_val = val.replace("Z", "+00:00")
        dt = datetime.fromisoformat(iso_val)
        return dt.replace(tzinfo=None)
    except Exception:
        pass
    parsed = pd.to_datetime(val, errors="coerce")
    if pd.notna(parsed):
        return parsed.to_pydatetime().replace(tzinfo=None)
    return None


class _HtmlNewsParser(HTMLParser):
    """HTML sayfasından hem RSS linklerini hem de yedek haber başlık/linklerini ayıklar."""

    def __init__(self, base_url: str):
        super().__init__()
        self.base_url = base_url
        self.rss_links: list[str] = []
        self.articles: list[dict[str, str]] = []
        self._in_anchor = False
        self._current_href = ""
        self._current_title_attr = ""
        self._current_text: list[str] = []
        self._heading_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}

        if t == "link":
            rel = attr_map.get("rel", "").lower()
            ltype = attr_map.get("type", "").lower()
            href = attr_map.get("href", "").strip()
            if href and ("rss" in ltype or "atom" in ltype or ("alternate" in rel and "xml" in ltype)):
                full_rss = urljoin(self.base_url, href)
                if full_rss not in self.rss_links:
                    self.rss_links.append(full_rss)

        if t in ("h1", "h2", "h3", "h4"):
            self._heading_depth += 1

        if t == "a":
            href = attr_map.get("href", "").strip()
            if href and not href.startswith(("#", "javascript:", "mailto:", "tel:")):
                self._in_anchor = True
                self._current_href = urljoin(self.base_url, href)
                self._current_title_attr = attr_map.get("title", "").strip()
                self._current_text = []

    def handle_data(self, data: str) -> None:
        if self._in_anchor:
            self._current_text.append(data)

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("h1", "h2", "h3", "h4") and self._heading_depth > 0:
            self._heading_depth -= 1

        if t == "a" and self._in_anchor:
            text_val = re.sub(r"\s+", " ", "".join(self._current_text)).strip()
            title = text_val if len(text_val) >= len(self._current_title_attr) else self._current_title_attr
            if title and (len(title) >= 24 or (self._heading_depth > 0 and len(title) >= 12)):
                self.articles.append(
                    {
                        "baslik": html_lib.unescape(title)[:300],
                        "ozet": "",
                        "haber_linki": self._current_href,
                        "yayin_tarihi": None,
                    }
                )
            self._in_anchor = False
            self._current_href = ""
            self._current_title_attr = ""
            self._current_text = []


class NewsWebConnector(StagingTableConnector):
    """Haber sitelerinden (RSS/Atom, WordPress API veya HTML) anahtar kelime filtreli veri çeken bağlayıcı."""

    def _headers(self) -> dict[str, str]:
        return {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            ),
            "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, application/json;q=0.9, */*;q=0.8",
            "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.7",
        }

    def _parse_list_field(self, raw_val: Any) -> list[str]:
        if isinstance(raw_val, list):
            items = [str(x).strip() for x in raw_val]
        else:
            items = [p.strip() for p in re.split(r"[,;\n]+", str(raw_val or ""))]
        seen: set[str] = set()
        result: list[str] = []
        for item in items:
            if not item:
                continue
            key = _tr_lower(item)
            if key not in seen:
                seen.add(key)
                result.append(item)
        return result

    def _parse_urls(self) -> list[str]:
        raw = self.meta.get("urls") or self.meta.get("url") or ""
        if isinstance(raw, list):
            parts = [str(u).strip() for u in raw]
        else:
            parts = [p.strip() for p in re.split(r"[\n,;]+", str(raw))]
        urls: list[str] = []
        for u in parts:
            if not u:
                continue
            if not u.startswith(("http://", "https://")):
                u = f"https://{u}"
            if u not in urls:
                urls.append(u)
        return urls[:15]

    def _parse_rss_or_atom(self, xml_text: str, domain: str) -> list[dict[str, Any]]:
        lowered_head = xml_text[:2000].lower()
        if "<!doctype" in lowered_head or "<!entity" in lowered_head:
            return []

        try:
            root = ET.fromstring(xml_text.strip().encode("utf-8", errors="ignore"))
        except Exception:
            return []

        articles: list[dict[str, Any]] = []
        for elem in root.iter():
            local_tag = elem.tag.rsplit("}", 1)[-1].lower()
            if local_tag not in ("item", "entry"):
                continue

            title = ""
            summary = ""
            link = ""
            pub_raw = ""

            for child in elem:
                ctag = child.tag.rsplit("}", 1)[-1].lower()
                ctext = (child.text or "").strip()
                if ctag == "title" and not title:
                    title = _strip_html(ctext)
                elif ctag in ("description", "summary", "encoded", "content") and len(_strip_html(ctext)) > len(summary):
                    summary = _strip_html(ctext)
                elif ctag == "link" and not link:
                    href = (child.attrib.get("href") or "").strip()
                    link = href or ctext
                elif ctag in ("pubdate", "published", "updated", "date") and not pub_raw:
                    pub_raw = ctext

            if title:
                articles.append(
                    {
                        "kaynak_site": domain,
                        "baslik": title[:300],
                        "ozet": summary[:500],
                        "haber_linki": link,
                        "yayin_tarihi": _parse_news_date(pub_raw),
                    }
                )
        return articles

    def _parse_wp_json(self, payload: Any, domain: str) -> list[dict[str, Any]]:
        if not isinstance(payload, list):
            return []
        articles: list[dict[str, Any]] = []
        for item in payload:
            if not isinstance(item, dict):
                continue
            raw_title = item.get("title", {})
            title = _strip_html(raw_title.get("rendered") if isinstance(raw_title, dict) else raw_title)
            raw_excerpt = item.get("excerpt", {})
            summary = _strip_html(raw_excerpt.get("rendered") if isinstance(raw_excerpt, dict) else raw_excerpt)
            link = str(item.get("link") or item.get("url") or "").strip()
            pub_date = _parse_news_date(item.get("date") or item.get("published_at") or item.get("created_at"))
            if title:
                articles.append(
                    {
                        "kaynak_site": domain,
                        "baslik": title[:300],
                        "ozet": summary[:500],
                        "haber_linki": link,
                        "yayin_tarihi": pub_date,
                    }
                )
        return articles

    async def _fetch_single_site(self, client: httpx.AsyncClient, url: str) -> list[dict[str, Any]]:
        status_code, resp_headers, body_bytes, final_url = await _safe_http_get(
            client,
            url,
            headers=self._headers(),
            max_bytes=MAX_NEWS_RESPONSE_BYTES,
            timeout=15.0,
            actor_role=self.actor_role,
        )
        if status_code >= 400:
            raise ValueError(f"HTTP {status_code} hatası döndü.")

        parsed = urlparse(final_url)
        domain = (parsed.netloc or final_url).replace("www.", "")
        base_root = f"{parsed.scheme}://{parsed.netloc}"

        content_type = resp_headers.get("content-type", "").lower()
        body = _decode_http_body(body_bytes, resp_headers)

        stripped_head = body.lstrip()[:200].lower()
        if any(k in content_type for k in ("xml", "rss", "atom")) or stripped_head.startswith(("<?xml", "<rss", "<feed")):
            rss_articles = self._parse_rss_or_atom(body, domain)
            if rss_articles:
                return rss_articles

        if "json" in content_type or stripped_head.startswith("["):
            try:
                wp_articles = self._parse_wp_json(json.loads(body), domain)
                if wp_articles:
                    return wp_articles
            except Exception:
                pass

        parser = _HtmlNewsParser(final_url)
        try:
            parser.feed(body)
        except Exception:
            pass

        candidate_feeds = list(parser.rss_links)
        for common_path in ("/rss", "/feed", "/rss.xml", "/feed.xml", "/rss/son-dakika"):
            cand = f"{base_root}{common_path}"
            if cand not in candidate_feeds:
                candidate_feeds.append(cand)

        for feed_url in candidate_feeds[:5]:
            try:
                f_status, f_headers, f_bytes, _ = await _safe_http_get(
                    client,
                    feed_url,
                    headers=self._headers(),
                    max_bytes=MAX_NEWS_RESPONSE_BYTES,
                    timeout=8.0,
                    actor_role=self.actor_role,
                )
                if f_status == 200:
                    rss_articles = self._parse_rss_or_atom(_decode_http_body(f_bytes, f_headers), domain)
                    if rss_articles:
                        return rss_articles
            except Exception:
                continue

        try:
            wp_status, wp_headers, wp_bytes, _ = await _safe_http_get(
                client,
                f"{base_root}/wp-json/wp/v2/posts?per_page=50",
                headers=self._headers(),
                max_bytes=MAX_NEWS_RESPONSE_BYTES,
                timeout=8.0,
                actor_role=self.actor_role,
            )
            if wp_status == 200:
                wp_articles = self._parse_wp_json(
                    json.loads(_decode_http_body(wp_bytes, wp_headers)),
                    domain,
                )
                if wp_articles:
                    return wp_articles
        except Exception:
            pass

        seen_links: set[str] = set()
        html_articles: list[dict[str, Any]] = []
        now_dt = datetime.utcnow().replace(microsecond=0)
        for a in parser.articles:
            if a["haber_linki"] in seen_links:
                continue
            seen_links.add(a["haber_linki"])
            html_articles.append(
                {
                    "kaynak_site": domain,
                    "baslik": a["baslik"],
                    "ozet": a["ozet"],
                    "haber_linki": a["haber_linki"],
                    "yayin_tarihi": now_dt,
                }
            )
        return html_articles

    async def _collect_and_filter(self) -> tuple[list[dict[str, Any]], int, int, list[str]]:
        urls = self._parse_urls()
        if not urls:
            raise ValueError("En az bir haber sitesi veya RSS adresi belirtilmelidir.")

        keywords = self._parse_list_field(self.meta.get("keywords"))
        exclude_keywords = self._parse_list_field(self.meta.get("exclude_keywords"))
        kw_pairs = [(kw, _tr_lower(kw)) for kw in keywords]
        excl_lowers = [_tr_lower(kw) for kw in exclude_keywords]

        raw_articles: list[dict[str, Any]] = []
        errors: list[str] = []
        succeeded_sites = 0

        async with httpx.AsyncClient(timeout=15.0, follow_redirects=False, trust_env=False) as client:
            results = await asyncio.gather(
                *[self._fetch_single_site(client, u) for u in urls],
                return_exceptions=True,
            )

        for url, res in zip(urls, results):
            if isinstance(res, Exception):
                errors.append(f"{url}: {res}")
                continue
            succeeded_sites += 1
            raw_articles.extend(res)

        if not raw_articles and errors:
            raise ValueError("Haber kaynaklarına erişilemedi: " + " | ".join(errors[:3]))

        seen_keys: set[tuple[str, str]] = set()
        filtered: list[dict[str, Any]] = []
        fetched_at = datetime.utcnow().replace(microsecond=0)

        for art in raw_articles:
            title = str(art.get("baslik") or "").strip()
            link = str(art.get("haber_linki") or "").strip()
            if not title:
                continue

            dedup_key = (link or title, _tr_lower(title))
            if dedup_key in seen_keys:
                continue
            seen_keys.add(dedup_key)

            haystack = _tr_lower(f"{title} {art.get('ozet') or ''}")
            if excl_lowers and any(ex in haystack for ex in excl_lowers):
                continue

            matched_kws: list[str] = []
            if kw_pairs:
                matched_kws = [orig for orig, low in kw_pairs if low in haystack]
                if not matched_kws:
                    continue

            filtered.append(
                {
                    "kaynak_site": art.get("kaynak_site") or "",
                    "baslik": title,
                    "ozet": art.get("ozet") or "",
                    "haber_linki": link,
                    "yayin_tarihi": art.get("yayin_tarihi"),
                    "eslesen_kelime": ", ".join(matched_kws) if matched_kws else "Genel",
                    "cekilme_tarihi": fetched_at,
                }
            )

        filtered.sort(
            key=lambda x: x["yayin_tarihi"] or datetime.min,
            reverse=True,
        )
        return filtered, len(raw_articles), succeeded_sites, errors

    async def test_connection(self) -> tuple[bool, str]:
        try:
            filtered, total_scanned, ok_sites, errors = await self._collect_and_filter()
            warn = f" ({len(errors)} kaynak hata verdi)" if errors else ""
            return (
                True,
                f"{ok_sites} kaynak tarandı: {total_scanned} haber bulundu, {len(filtered)} haber eşleşti{warn}.",
            )
        except Exception as exc:
            return False, f"Haber/Web kaynağı hatası: {exc}"

    async def sync_to_staging(
        self,
        existing_table: Optional[str] = None,
        transform_steps: Optional[list[dict[str, Any]]] = None,
    ) -> tuple[str, int, int]:
        filtered, total_scanned, _, _ = await self._collect_and_filter()
        if not filtered:
            raise ValueError(
                f"Belirtilen anahtar kelimelerle eşleşen haber bulunamadı (taranan: {total_scanned} haber)."
            )

        def _store() -> tuple[str, int, int]:
            df = pd.DataFrame(filtered)
            table_name = existing_table or f"news_{uuid.uuid4().hex[:8]}"
            raw_count, row_count = _write_dataframe_to_staging(
                df,
                table_name,
                mode="replace",
                transform_steps=transform_steps,
            )
            return table_name, raw_count, row_count

        return await asyncio.to_thread(_store)

    async def discover_schema(self) -> list[dict[str, Any]]:
        table_name = self.meta.get("target_table", "")
        return await self._discover_single_staging_table(table_name)


def get_connector(
    datasource: DataSource,
    actor_role: Optional[str] = None,
) -> BaseConnector:
    """DataSource kaydına göre ilgili bağlayıcı nesnesini üretir."""
    plain_secret = decrypt_secret(datasource.encrypted_secret) if datasource.encrypted_secret else None
    meta = datasource.connection_meta or {}

    if datasource.source_type == "postgresql":
        return PostgresConnector("postgresql", meta, plain_secret, actor_role=actor_role)
    if datasource.source_type == "file":
        return FileConnector("file", meta, None, actor_role=actor_role)
    if datasource.source_type == "rest_api":
        return RestApiConnector("rest_api", meta, plain_secret, actor_role=actor_role)
    if datasource.source_type == "news_web":
        return NewsWebConnector("news_web", meta, None, actor_role=actor_role)

    raise ValueError(f"Desteklenmeyen veri kaynağı türü: {datasource.source_type}")


def drop_staging_table(table_name: Optional[str]) -> None:
    """imported_data şemasındaki staging ve ham (__raw) tablolarını güvenli biçimde siler."""
    if not table_name:
        return
    safe_tbl = sanitize_identifier(table_name, "tbl")
    raw_tbl = _raw_table_name(safe_tbl)
    with sync_engine.begin() as conn:
        conn.execute(text(f'DROP TABLE IF EXISTS imported_data."{safe_tbl}"'))
        conn.execute(text(f'DROP TABLE IF EXISTS imported_data."{raw_tbl}"'))


def drop_staging_tables(connection_meta: Optional[dict[str, Any]]) -> None:
    """Bir veri kaynağına bağlı tüm staging ve ham tabloları (tekli veya çoklu Excel sayfaları) temizler."""
    if not connection_meta:
        return
    tables: list[str] = []
    target_tables = connection_meta.get("target_tables")
    if isinstance(target_tables, list):
        for entry in target_tables:
            if isinstance(entry, dict) and entry.get("table_name"):
                tname = str(entry["table_name"])
                if tname not in tables:
                    tables.append(tname)
    single = connection_meta.get("target_table")
    if single and str(single) not in tables:
        tables.append(str(single))

    for tbl in tables:
        drop_staging_table(tbl)