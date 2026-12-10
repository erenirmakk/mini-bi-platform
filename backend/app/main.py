import asyncio
import logging
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta

from cryptography.fernet import Fernet
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select, text

from app.alert_engine import evaluate_all_active_rules
from app.config import settings
from app.connectors import NewsWebConnector, RestApiConnector, get_connector, invalidate_datasource_cache
from app.database import AsyncSessionLocal, Base, engine, redis_client
from app.models import Dashboard, DashboardWidget, DataSource, Department, IngestionRun, Report, User
from app.routers import admin, alerts, auth, dashboards, datasources, departments, reports
from app.security import hash_password

logger = logging.getLogger("vars.scheduler")

INSECURE_DEFAULT_SECRETS = frozenset({
    "super-secret-jwt-key-change-in-production",
    "changeme",
    "secret",
})
INSECURE_DEFAULT_FERNET_KEYS = frozenset({
    "ZmVybmV0X2tleV9mb3JfbWluaV9iaV9wcm9qZWN0XzE=",
})
INSECURE_DEFAULT_DB_PASSWORDS = ("bi_admin_password", "readonly_pass")

SBB_DEFAULT_DEPARTMENTS = [
    {"code": "SBB-GS", "name": "Genel Sekreterlik"},
    {"code": "SBB-BIDB", "name": "Bilgi İşlem Dairesi Başkanlığı"},
    {"code": "SBB-SGDB", "name": "Strateji Geliştirme Dairesi Başkanlığı"},
    {"code": "SBB-MHDB", "name": "Mali Hizmetler Dairesi Başkanlığı"},
    {"code": "SBB-FIDB", "name": "Fen İşleri Dairesi Başkanlığı"},
    {"code": "SBB-UDB", "name": "Ulaşım Dairesi Başkanlığı"},
    {"code": "SBB-CKDB", "name": "Çevre Koruma ve Kontrol Dairesi Başkanlığı"},
    {"code": "SBB-PBDB", "name": "Park ve Bahçeler Dairesi Başkanlığı"},
    {"code": "SBB-SHDB", "name": "Sosyal Hizmetler Dairesi Başkanlığı"},
    {"code": "SBB-KSIDB", "name": "Kültür ve Sosyal İşler Dairesi Başkanlığı"},
    {"code": "SBB-IDB", "name": "İtfaiye Dairesi Başkanlığı"},
    {"code": "SBB-ZDB", "name": "Zabıta Dairesi Başkanlığı"},
    {"code": "SBB-ISDB", "name": "İmar ve Şehircilik Dairesi Başkanlığı"},
    {"code": "SBB-EIDB", "name": "Emlak ve İstimlak Dairesi Başkanlığı"},
    {"code": "SBB-DHDB", "name": "Destek Hizmetleri Dairesi Başkanlığı"},
    {"code": "SBB-IKEDB", "name": "İnsan Kaynakları ve Eğitim Dairesi Başkanlığı"},
    {"code": "SBB-BYHIDB", "name": "Basın Yayın ve Halkla İlişkiler Dairesi Başkanlığı"},
]


def _validate_runtime_security() -> None:
    """Fernet anahtar formatını tüm ortamlarda, güvenlik politikalarını üretimde zorunlu doğrular."""
    try:
        Fernet(settings.FERNET_KEY.encode())
    except Exception as exc:
        raise RuntimeError(
            "YAPILANDIRMA HATASI: FERNET_KEY geçerli bir url-safe base64 32-byte Fernet anahtarı olmalıdır."
        ) from exc

    if settings.APP_ENV.lower() != "production":
        return

    if settings.SECRET_KEY in INSECURE_DEFAULT_SECRETS or len(settings.SECRET_KEY) < 32:
        raise RuntimeError(
            "GÜVENLİK HATASI: Üretim ortamında güçlü ve en az 32 karakterlik bir SECRET_KEY tanımlanmalıdır."
        )

    if settings.FERNET_KEY in INSECURE_DEFAULT_FERNET_KEYS:
        raise RuntimeError(
            "GÜVENLİK HATASI: Üretim ortamında varsayılan geliştirme FERNET_KEY değeri kullanılamaz."
        )

    db_urls = (settings.DATABASE_URL, settings.READONLY_DATABASE_URL, settings.SYNC_DATABASE_URL)
    for bad_pw in INSECURE_DEFAULT_DB_PASSWORDS:
        if any(bad_pw in url for url in db_urls):
            raise RuntimeError(
                "GÜVENLİK HATASI: Üretim veritabanı bağlantılarında varsayılan geliştirme parolaları kullanılamaz."
            )

    origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]
    if not origins or "*" in origins:
        raise RuntimeError(
            "GÜVENLİK HATASI: Üretimde CORS_ORIGINS boş olamaz ve '*' (wildcard) içeremez."
        )

    if settings.ENABLE_DEMO_SEED:
        logger.warning("Üretim ortamında ENABLE_DEMO_SEED=true ayarlı olsa da demo veriler yüklenmeyecektir.")


async def ensure_database_schema() -> None:
    """Eksik tabloları oluşturur, şema yükseltmelerini ve RESTRICT kısıtını idempotent uygular."""
    async with engine.begin() as conn:
        if settings.AUTO_CREATE_SCHEMA:
            await conn.run_sync(Base.metadata.create_all)

        for table_name in ("users", "data_sources", "reports", "dashboards"):
            await conn.execute(
                text(
                    f"ALTER TABLE {table_name} "
                    f"ADD COLUMN IF NOT EXISTS department_id INTEGER "
                    f"REFERENCES departments(id) ON DELETE SET NULL"
                )
            )

        # Paket 4A: Hafif Veri Kataloğu alanları
        await conn.execute(text("ALTER TABLE data_sources ADD COLUMN IF NOT EXISTS description TEXT"))
        await conn.execute(text("ALTER TABLE data_sources ADD COLUMN IF NOT EXISTS data_steward VARCHAR(150)"))

        # Paket 4A: Taslak / Yayında / Arşiv yayın akışı alanları
        for tbl in ("reports", "dashboards"):
            await conn.execute(
                text(
                    f"ALTER TABLE {tbl} "
                    f"ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'published'"
                )
            )
            await conn.execute(
                text(f"ALTER TABLE {tbl} ADD COLUMN IF NOT EXISTS published_at TIMESTAMP")
            )
            await conn.execute(
                text(
                    f"UPDATE {tbl} SET published_at = created_at "
                    f"WHERE status = 'published' AND published_at IS NULL"
                )
            )

        # Mevcut veritabanlarında reports.datasource_id üzerinde eski CASCADE kısıtı kaldıysa RESTRICT'e çevir
        await conn.execute(
            text(
                """
                DO $$
                DECLARE
                    fk_name TEXT;
                BEGIN
                    SELECT conname INTO fk_name
                    FROM pg_constraint
                    WHERE conrelid = 'reports'::regclass
                      AND confrelid = 'data_sources'::regclass
                      AND contype = 'f'
                      AND confdeltype = 'c'
                    LIMIT 1;

                    IF fk_name IS NOT NULL THEN
                        EXECUTE format('ALTER TABLE reports DROP CONSTRAINT %I', fk_name);
                        ALTER TABLE reports
                            ADD CONSTRAINT reports_datasource_id_fkey
                            FOREIGN KEY (datasource_id) REFERENCES data_sources(id) ON DELETE RESTRICT;
                    END IF;
                END
                $$;
                """
            )
        )

        await conn.execute(text("CREATE SCHEMA IF NOT EXISTS imported_data"))
        await conn.execute(
            text(
                """
                DO $$
                BEGIN
                    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'bi_readonly') THEN
                        GRANT USAGE ON SCHEMA imported_data TO bi_readonly;
                        GRANT SELECT ON ALL TABLES IN SCHEMA imported_data TO bi_readonly;
                        ALTER DEFAULT PRIVILEGES IN SCHEMA imported_data GRANT SELECT ON TABLES TO bi_readonly;
                    END IF;
                END
                $$;
                """
            )
        )


async def seed_sbb_departments() -> dict[str, int]:
    """Birimler tablosu boşsa Samsun Büyükşehir Belediyesi Daire Başkanlıklarını otomatik tanımlar."""
    async with AsyncSessionLocal() as db:
        existing = await db.execute(select(Department))
        rows = existing.scalars().all()
        if rows:
            return {d.code: d.id for d in rows if d.code}

        created: list[Department] = []
        for item in SBB_DEFAULT_DEPARTMENTS:
            dept = Department(name=item["name"], code=item["code"], parent_id=None)
            db.add(dept)
            created.append(dept)

        await db.commit()
        return {d.code: d.id for d in created if d.code}


async def bootstrap_initial_admin() -> None:
    """Üretim ortamında veritabanı boşsa .env üzerinden tanımlanan ilk yöneticiyi oluşturur."""
    async with AsyncSessionLocal() as db:
        any_user = await db.execute(select(User.id).limit(1))
        if any_user.scalar_one_or_none():
            return

        if not settings.INITIAL_ADMIN_EMAIL or not settings.INITIAL_ADMIN_PASSWORD:
            logger.warning(
                "Sistemde henüz kullanıcı yok ve INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_PASSWORD tanımlı değil."
            )
            return

        admin_user = User(
            email=settings.INITIAL_ADMIN_EMAIL.strip().lower(),
            full_name=settings.INITIAL_ADMIN_NAME.strip(),
            hashed_password=hash_password(settings.INITIAL_ADMIN_PASSWORD),
            role="admin",
            department_id=None,
        )
        db.add(admin_user)
        await db.commit()
        logger.info("İlk sistem yöneticisi oluşturuldu: %s", admin_user.email)


async def seed_initial_data(dept_map: dict[str, int]) -> None:
    """Yalnızca geliştirme (development) ortamında demo kullanıcıları, SBB veri ambarı, raporlar ve panelleri oluşturur."""
    async with AsyncSessionLocal() as db:
        existing_admin = await db.execute(select(User).where(User.email == "admin@minibi.local"))
        if existing_admin.scalar_one_or_none():
            return

        now_ts = datetime.utcnow()

        admin_user = User(
            email="admin@minibi.local",
            full_name="Sistem Yöneticisi (Bilgi İşlem)",
            hashed_password=hash_password("Admin123!"),
            role="admin",
            department_id=dept_map.get("SBB-BIDB"),
        )
        analyst_user = User(
            email="analist@minibi.local",
            full_name="Strateji Geliştirme Analisti",
            hashed_password=hash_password("Analist123!"),
            role="analyst",
            department_id=dept_map.get("SBB-SGDB"),
        )
        viewer_user = User(
            email="izleyici@minibi.local",
            full_name="Daire Başkanı / Yönetici",
            hashed_password=hash_password("Izleyici123!"),
            role="viewer",
            department_id=None,
        )
        db.add_all([admin_user, analyst_user, viewer_user])
        await db.flush()

        sbb_ds = DataSource(
            name="SBB Kurumsal Veri Ambarı (2026)",
            description="Bütçe harcamaları, ALO 153 talepleri, yatırım projeleri ve SAMULAŞ ulaşım istatistikleri.",
            data_steward="Bilgi İşlem & Strateji Geliştirme Dairesi",
            source_type="postgresql",
            connection_meta={"use_internal_sample": True, "schema": "imported_data"},
            encrypted_secret=None,
            department_id=None,
            created_by=admin_user.id,
        )
        db.add(sbb_ds)
        await db.flush()

        r_butce_kpi = Report(
            name="Toplam Gerçekleşen Bütçe Harcaması (TL)",
            description="2026 yılı tüm daire başkanlıkları kümülatif bütçe harcaması",
            datasource_id=sbb_ds.id,
            chart_type="kpi",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "butce_harcamalari",
                "metric_column": "gerceklesen_harcama",
                "aggregation": "SUM",
                "dimension_column": None,
                "date_column": "islem_tarihi",
                "filters": [],
                "sort_dir": "DESC",
                "limit": 100,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_153_kpi = Report(
            name="Toplam ALO 153 Vatandaş Talebi",
            description="Çözüm Merkezi üzerinden kayıt altına alınan toplam başvuru adedi",
            datasource_id=sbb_ds.id,
            chart_type="kpi",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "alo153_talepler",
                "metric_column": "talep_sayisi",
                "aggregation": "SUM",
                "dimension_column": None,
                "date_column": "basvuru_tarihi",
                "filters": [],
                "sort_dir": "DESC",
                "limit": 100,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_sla_kpi = Report(
            name="Ortalama Talep Çözüm Süresi (Saat)",
            description="Tüm daire başkanlıkları genelinde ortalama SLA çözüm hızı",
            datasource_id=sbb_ds.id,
            chart_type="kpi",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "alo153_talepler",
                "metric_column": "cozum_suresi_saat",
                "aggregation": "AVG",
                "dimension_column": None,
                "date_column": "basvuru_tarihi",
                "filters": [],
                "sort_dir": "DESC",
                "limit": 100,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_daire_butce = Report(
            name="Daire Başkanlıklarına Göre Bütçe Harcaması",
            description="Birim bazlı gerçekleşen ödenek kullanımı (TL)",
            datasource_id=sbb_ds.id,
            chart_type="bar",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "butce_harcamalari",
                "metric_column": "gerceklesen_harcama",
                "aggregation": "SUM",
                "dimension_column": "daire_baskanligi",
                "date_column": "islem_tarihi",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 50,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_aylik_butce = Report(
            name="Aylık Bütçe Harcama Trendi",
            description="2026 yılı dönem bazlı gerçekleşen harcama seyri",
            datasource_id=sbb_ds.id,
            chart_type="line",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "butce_harcamalari",
                "metric_column": "gerceklesen_harcama",
                "aggregation": "SUM",
                "dimension_column": "donem",
                "date_column": "islem_tarihi",
                "filters": [],
                "sort_by": "dimension",
                "sort_dir": "ASC",
                "limit": 100,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_153_kategori = Report(
            name="Konulara Göre ALO 153 Talep Dağılımı",
            description="Vatandaş başvurularının hizmet kategorilerine göre payı",
            datasource_id=sbb_ds.id,
            chart_type="pie",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "alo153_talepler",
                "metric_column": "talep_sayisi",
                "aggregation": "SUM",
                "dimension_column": "kategori",
                "date_column": "basvuru_tarihi",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 50,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_153_ilce = Report(
            name="İlçelere Göre ALO 153 Talep Yoğunluğu",
            description="Samsun ilçelerinden gelen toplam vatandaş başvuruları",
            datasource_id=sbb_ds.id,
            chart_type="bar",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "alo153_talepler",
                "metric_column": "talep_sayisi",
                "aggregation": "SUM",
                "dimension_column": "ilce",
                "date_column": "basvuru_tarihi",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 50,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_153_daire_sla = Report(
            name="Daire Bazlı Ortalama Çözüm Süresi (Saat)",
            description="Birimlerin talep karşılama hızı karşılaştırması",
            datasource_id=sbb_ds.id,
            chart_type="bar",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "alo153_talepler",
                "metric_column": "cozum_suresi_saat",
                "aggregation": "AVG",
                "dimension_column": "daire_baskanligi",
                "date_column": "basvuru_tarihi",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 50,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_153_durum = Report(
            name="Talep Durumu Dağılımı",
            description="Çözülen, işlemdeki ve incelemedeki başvuruların oranı",
            datasource_id=sbb_ds.id,
            chart_type="pie",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "alo153_talepler",
                "metric_column": "talep_sayisi",
                "aggregation": "SUM",
                "dimension_column": "durum",
                "date_column": "basvuru_tarihi",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 20,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_153_memnuniyet = Report(
            name="İlçelere Göre Vatandaş Memnuniyet Puanı (5 Üzerinden)",
            description="Talep sonrası geri bildirim anketi ortalama puanları",
            datasource_id=sbb_ds.id,
            chart_type="bar",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "alo153_talepler",
                "metric_column": "memnuniyet_puani",
                "aggregation": "AVG",
                "dimension_column": "ilce",
                "date_column": "basvuru_tarihi",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 50,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_yatirim_kpi = Report(
            name="Toplam Yatırım Sözleşme Bedeli (TL)",
            description="Aktif ve tamamlanan büyükşehir projelerinin toplam yatırım hacmi",
            datasource_id=sbb_ds.id,
            chart_type="kpi",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "yatirim_projeleri",
                "metric_column": "sozlesme_bedeli",
                "aggregation": "SUM",
                "dimension_column": None,
                "date_column": "baslangic_tarihi",
                "filters": [],
                "sort_dir": "DESC",
                "limit": 100,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_yatirim_ilce = Report(
            name="İlçelere Göre Yatırım Bütçesi Dağılımı",
            description="Samsun ilçelerine tahsis edilen proje sözleşme bedelleri",
            datasource_id=sbb_ds.id,
            chart_type="bar",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "yatirim_projeleri",
                "metric_column": "sozlesme_bedeli",
                "aggregation": "SUM",
                "dimension_column": "ilce",
                "date_column": "baslangic_tarihi",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 50,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_ulasim_hat = Report(
            name="Hat Türüne Göre Toplu Taşıma Yolcu Payı",
            description="Tramvay, ekspres, ring ve ilçe otobüs hatlarının yolcu dağılımı",
            datasource_id=sbb_ds.id,
            chart_type="pie",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "ulasim_istatistikleri",
                "metric_column": "yolcu_sayisi",
                "aggregation": "SUM",
                "dimension_column": "hat_turu",
                "date_column": "tarih",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 20,
            },
            department_id=None,
            created_by=analyst_user.id,
        )
        r_ulasim_trend = Report(
            name="Aylık Toplu Taşıma Yolcu Trendi",
            description="2026 yılı tüm toplu taşıma hatları toplam biniş hareketi",
            datasource_id=sbb_ds.id,
            chart_type="line",
            status="published",
            published_at=now_ts,
            query_config={
                "schema_name": "imported_data",
                "table_name": "ulasim_istatistikleri",
                "metric_column": "yolcu_sayisi",
                "aggregation": "SUM",
                "dimension_column": "donem",
                "date_column": "tarih",
                "filters": [],
                "sort_by": "dimension",
                "sort_dir": "ASC",
                "limit": 100,
            },
            department_id=None,
            created_by=analyst_user.id,
        )

        db.add_all([
            r_butce_kpi, r_153_kpi, r_sla_kpi, r_daire_butce, r_aylik_butce, r_153_kategori,
            r_153_ilce, r_153_daire_sla, r_153_durum, r_153_memnuniyet,
            r_yatirim_kpi, r_yatirim_ilce, r_ulasim_hat, r_ulasim_trend,
        ])
        await db.flush()

        dash_genel = Dashboard(
            title="Genel Yönetim ve Stratejik Performans",
            description="Başkanlık ve Genel Sekreterlik için bütçe, harcama ve vatandaş hizmeti özeti",
            status="published",
            published_at=now_ts,
            department_id=None,
            created_by=admin_user.id,
        )
        dash_153 = Dashboard(
            title="ALO 153 Çözüm Merkezi İzleme Paneli",
            description="İlçe ve daire başkanlığı bazında vatandaş talepleri, SLA süreleri ve memnuniyet",
            status="published",
            published_at=now_ts,
            department_id=None,
            created_by=admin_user.id,
        )
        dash_yatirim = Dashboard(
            title="Yatırım Projeleri ve Toplu Taşıma (SAMULAŞ)",
            description="Fen İşleri proje ödenekleri, ilçe yatırımları ve toplu taşıma biniş istatistikleri",
            status="published",
            published_at=now_ts,
            department_id=None,
            created_by=admin_user.id,
        )
        db.add_all([dash_genel, dash_153, dash_yatirim])
        await db.flush()

        db.add_all([
            DashboardWidget(dashboard_id=dash_genel.id, report_id=r_butce_kpi.id, position={"x": 0, "y": 0, "w": 4, "h": 3}),
            DashboardWidget(dashboard_id=dash_genel.id, report_id=r_153_kpi.id, position={"x": 4, "y": 0, "w": 4, "h": 3}),
            DashboardWidget(dashboard_id=dash_genel.id, report_id=r_sla_kpi.id, position={"x": 8, "y": 0, "w": 4, "h": 3}),
            DashboardWidget(dashboard_id=dash_genel.id, report_id=r_daire_butce.id, position={"x": 0, "y": 3, "w": 7, "h": 4}),
            DashboardWidget(dashboard_id=dash_genel.id, report_id=r_153_kategori.id, position={"x": 7, "y": 3, "w": 5, "h": 4}),
            DashboardWidget(dashboard_id=dash_genel.id, report_id=r_aylik_butce.id, position={"x": 0, "y": 7, "w": 12, "h": 4}),

            DashboardWidget(dashboard_id=dash_153.id, report_id=r_153_ilce.id, position={"x": 0, "y": 0, "w": 7, "h": 4}),
            DashboardWidget(dashboard_id=dash_153.id, report_id=r_153_durum.id, position={"x": 7, "y": 0, "w": 5, "h": 4}),
            DashboardWidget(dashboard_id=dash_153.id, report_id=r_153_daire_sla.id, position={"x": 0, "y": 4, "w": 6, "h": 4}),
            DashboardWidget(dashboard_id=dash_153.id, report_id=r_153_memnuniyet.id, position={"x": 6, "y": 4, "w": 6, "h": 4}),

            DashboardWidget(dashboard_id=dash_yatirim.id, report_id=r_yatirim_kpi.id, position={"x": 0, "y": 0, "w": 4, "h": 3}),
            DashboardWidget(dashboard_id=dash_yatirim.id, report_id=r_ulasim_hat.id, position={"x": 4, "y": 0, "w": 8, "h": 4}),
            DashboardWidget(dashboard_id=dash_yatirim.id, report_id=r_yatirim_ilce.id, position={"x": 0, "y": 4, "w": 6, "h": 4}),
            DashboardWidget(dashboard_id=dash_yatirim.id, report_id=r_ulasim_trend.id, position={"x": 6, "y": 4, "w": 6, "h": 4}),
        ])
        await db.commit()


async def _run_due_datasource_syncs() -> None:
    """Otomatik senkronizasyon periyodu dolmuş REST API ve Haber/Web kaynaklarını eşitler."""
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(DataSource).where(DataSource.source_type.in_(("rest_api", "news_web")))
        )
        sources = result.scalars().all()
        now = datetime.utcnow()

        for ds in sources:
            meta = ds.connection_meta or {}
            interval_min = int(meta.get("sync_interval_minutes") or 0)
            if interval_min <= 0:
                continue

            last_str = meta.get("last_synced_at")
            is_due = True
            if last_str:
                try:
                    last_dt = datetime.strptime(last_str, "%Y-%m-%d %H:%M")
                    if now - last_dt < timedelta(minutes=interval_min):
                        is_due = False
                except ValueError:
                    is_due = True

            if not is_due:
                continue

            existing_tbl = meta.get("target_table")
            rules_map = meta.get("transform_rules") if isinstance(meta.get("transform_rules"), dict) else {}
            transform_steps = rules_map.get(existing_tbl, []) if existing_tbl else []
            active_step_count = sum(1 for s in transform_steps if isinstance(s, dict) and s.get("enabled", True))
            started_at = datetime.utcnow()
            t0 = time.perf_counter()

            try:
                connector = get_connector(ds)
                assert isinstance(connector, (RestApiConnector, NewsWebConnector))
                table_name, raw_count, row_count = await connector.sync_to_staging(
                    existing_table=existing_tbl,
                    transform_steps=transform_steps,
                )
                finished_at = datetime.utcnow()
                duration_ms = int((time.perf_counter() - t0) * 1000)

                updated_meta = dict(meta)
                updated_meta["target_table"] = table_name
                updated_meta["raw_row_count"] = raw_count
                updated_meta["row_count"] = row_count
                updated_meta["last_synced_at"] = finished_at.strftime("%Y-%m-%d %H:%M")
                updated_meta["last_sync_status"] = "ok"
                updated_meta["last_sync_error"] = None
                ds.connection_meta = updated_meta

                db.add(
                    IngestionRun(
                        datasource_id=ds.id,
                        trigger_type="scheduled_sync",
                        status="success",
                        target_table=table_name,
                        raw_row_count=raw_count,
                        loaded_row_count=row_count,
                        applied_steps_count=active_step_count,
                        duration_ms=duration_ms,
                        triggered_by=None,
                        started_at=started_at,
                        finished_at=finished_at,
                    )
                )
                await db.commit()
                await invalidate_datasource_cache(ds.id)
                logger.info("Otomatik senkronizasyon tamamlandı: ds_id=%s (%s kayıt)", ds.id, row_count)
            except Exception as exc:
                finished_at = datetime.utcnow()
                duration_ms = int((time.perf_counter() - t0) * 1000)
                err_meta = dict(meta)
                err_meta["last_synced_at"] = finished_at.strftime("%Y-%m-%d %H:%M")
                err_meta["last_sync_status"] = "error"
                err_meta["last_sync_error"] = str(exc)
                ds.connection_meta = err_meta
                db.add(
                    IngestionRun(
                        datasource_id=ds.id,
                        trigger_type="scheduled_sync",
                        status="failed",
                        target_table=existing_tbl,
                        applied_steps_count=active_step_count,
                        duration_ms=duration_ms,
                        error_message=str(exc),
                        triggered_by=None,
                        started_at=started_at,
                        finished_at=finished_at,
                    )
                )
                await db.commit()
                logger.warning("Otomatik senkronizasyon hatası: ds_id=%s -> %s", ds.id, exc)


async def _acquire_scheduler_lock() -> bool:
    """Çoklu worker ortamında zamanlayıcı görevlerinin çakışmasını Redis kilidiyle önler."""
    try:
        acquired = await redis_client.set(
            "vars:scheduler:tick_lock",
            uuid.uuid4().hex,
            nx=True,
            ex=55,
        )
        return bool(acquired)
    except Exception:
        return True


async def _scheduled_datasource_sync_worker() -> None:
    await asyncio.sleep(20)
    while True:
        try:
            if await _acquire_scheduler_lock():
                await _run_due_datasource_syncs()
                await evaluate_all_active_rules()
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.error("Zamanlayıcı döngü hatası: %s", exc)
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(app: FastAPI):
    _validate_runtime_security()
    await ensure_database_schema()
    dept_map = await seed_sbb_departments()

    is_dev = settings.APP_ENV.lower() == "development"
    if is_dev and settings.ENABLE_DEMO_SEED:
        await seed_initial_data(dept_map)
    else:
        await bootstrap_initial_admin()

    sync_task: asyncio.Task | None = None
    if settings.ENABLE_BACKGROUND_WORKER:
        sync_task = asyncio.create_task(_scheduled_datasource_sync_worker())

    try:
        yield
    finally:
        if sync_task is not None:
            sync_task.cancel()
            try:
                await sync_task
            except asyncio.CancelledError:
                pass
        try:
            close_fn = getattr(redis_client, "aclose", None) or redis_client.close
            await close_fn()
        except Exception:
            pass
        await engine.dispose()


is_development = settings.APP_ENV.lower() == "development"

app = FastAPI(
    title="Samsun Büyükşehir Belediyesi | Veri Analitiği ve Raporlama API",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs" if is_development else None,
    redoc_url="/redoc" if is_development else None,
    openapi_url="/openapi.json" if is_development else None,
)

allowed_origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=(
        r"^http://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$"
        if is_development
        else None
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


app.include_router(auth.router)
app.include_router(departments.router)
app.include_router(admin.router)
app.include_router(datasources.router)
app.include_router(reports.router)
app.include_router(dashboards.router)
app.include_router(alerts.router)


@app.get("/api/health", tags=["Health"])
async def health_check():
    """Hızlı liveness probu."""
    return {"status": "ok", "env": settings.APP_ENV}


@app.get("/api/health/ready", tags=["Health"])
async def readiness_check():
    """Veritabanı ve Redis erişimini doğrulayan readiness probu."""
    checks: dict[str, str] = {"database": "ok", "redis": "ok"}
    is_ready = True

    try:
        async with engine.connect() as conn:
            await asyncio.wait_for(conn.execute(text("SELECT 1")), timeout=3.0)
    except Exception as exc:
        checks["database"] = f"error: {exc.__class__.__name__}"
        is_ready = False

    try:
        await asyncio.wait_for(redis_client.ping(), timeout=2.0)
    except Exception as exc:
        checks["redis"] = f"error: {exc.__class__.__name__}"
        is_ready = False

    payload = {"status": "ready" if is_ready else "degraded", "checks": checks}
    return JSONResponse(
        status_code=status.HTTP_200_OK if is_ready else status.HTTP_503_SERVICE_UNAVAILABLE,
        content=payload,
    )


if is_development:
    @app.get("/api/external-feed", tags=["Kurumsal Canlı Akış"])
    async def external_municipal_feed():
        """Geliştirme ortamında REST API veri kaynağı testleri için örnek Samsun belediye saha verisi."""
        return [
            {"ilce": "İlkadım", "birim": "Çevre Koruma", "hizmet": "Atık Toplama (Ton)", "miktar": 342, "ekip_sayisi": 28, "tarih": "2026-11-29"},
            {"ilce": "Atakum", "birim": "Fen İşleri", "hizmet": "Sıcak Asfalt (Ton)", "miktar": 510, "ekip_sayisi": 16, "tarih": "2026-11-30"},
            {"ilce": "Canik", "birim": "Park ve Bahçeler", "hizmet": "Yeşil Alan Bakımı (Dönüm)", "miktar": 86, "ekip_sayisi": 14, "tarih": "2026-12-01"},
            {"ilce": "Bafra", "birim": "Fen İşleri", "hizmet": "Kırsal Yol Bakımı (Km)", "miktar": 44, "ekip_sayisi": 12, "tarih": "2026-12-02"},
            {"ilce": "Çarşamba", "birim": "Sosyal Hizmetler", "hizmet": "Destek Alan Hane", "miktar": 275, "ekip_sayisi": 19, "tarih": "2026-12-03"},
            {"ilce": "Tekkeköy", "birim": "Çevre Koruma", "hizmet": "Geri Dönüşüm (Ton)", "miktar": 128, "ekip_sayisi": 11, "tarih": "2026-12-04"},
        ]