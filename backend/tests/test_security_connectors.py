import pytest

from app import connectors
from app.config import settings


@pytest.mark.asyncio
async def test_ssrf_blocks_localhost_and_metadata():
    for bad_url in [
        "http://localhost:8000/health",
        "http://127.0.0.1/api",
        "http://169.254.169.254/latest/meta-data/",
        "http://postgres:5432/",
        "http://service.internal/data",
        "ftp://example.com/file.csv",
    ]:
        with pytest.raises(ValueError):
            await connectors._resolve_and_pin_http_target(bad_url, actor_role="admin")


@pytest.mark.asyncio
async def test_ssrf_blocks_disallowed_ports():
    with pytest.raises(ValueError, match="portuna HTTP bağlantısı engellenmiştir"):
        await connectors._resolve_and_pin_http_target("https://example.com:9200/_search", actor_role="admin")


@pytest.mark.asyncio
async def test_private_network_requires_admin_role(monkeypatch):
    monkeypatch.setattr(settings, "ALLOW_PRIVATE_NETWORK_CONNECTORS", True)

    async def fake_resolve(_host: str, _port: int) -> list[str]:
        return ["10.20.30.40"]

    async def fake_infra() -> frozenset[str]:
        return frozenset({"172.18.0.2"})

    monkeypatch.setattr(connectors, "_resolve_host_ips", fake_resolve)
    monkeypatch.setattr(connectors, "_get_own_infrastructure_ips", fake_infra)

    # Analist özel ağ IP'sine bağlanamamalı
    with pytest.raises(ValueError, match="Sistem Yöneticisi"):
        await connectors._validate_external_pg_host("10.20.30.40", 5432, actor_role="analyst")

    # Admin özel ağ IP'sine bağlanabilmeli
    await connectors._validate_external_pg_host("10.20.30.40", 5432, actor_role="admin")


@pytest.mark.asyncio
async def test_pg_port_allowlist_blocks_unexpected_ports():
    with pytest.raises(ValueError, match="portuna PostgreSQL bağlantısı engellenmiştir"):
        await connectors._validate_external_pg_host("db.example.com", 22, actor_role="admin")