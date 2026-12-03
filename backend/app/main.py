from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from app.database import AsyncSessionLocal, Base, engine
from app.models import Dashboard, DashboardWidget, DataSource, Report, User
from app.routers import auth, dashboards, datasources, reports
from app.security import hash_password


async def seed_initial_data() -> None:
    """İlk çalıştırmada demo kullanıcıları, örnek veri kaynağını, raporları ve dashboard'u oluşturur."""
    async with AsyncSessionLocal() as db:
        existing_admin = await db.execute(select(User).where(User.email == "admin@minibi.local"))
        if existing_admin.scalar_one_or_none():
            return

        admin_user = User(
            email="admin@minibi.local",
            full_name="Sistem Yöneticisi",
            hashed_password=hash_password("Admin123!"),
            role="admin",
        )
        analyst_user = User(
            email="analist@minibi.local",
            full_name="Veri Analisti",
            hashed_password=hash_password("Analist123!"),
            role="analyst",
        )
        viewer_user = User(
            email="izleyici@minibi.local",
            full_name="Yönetici İzleyici",
            hashed_password=hash_password("Izleyici123!"),
            role="viewer",
        )
        db.add_all([admin_user, analyst_user, viewer_user])
        await db.flush()

        sample_ds = DataSource(
            name="Kurumsal Satış Veritabanı (Örnek)",
            source_type="postgresql",
            connection_meta={"use_internal_sample": True, "schema": "imported_data"},
            encrypted_secret=None,
            created_by=admin_user.id,
        )
        db.add(sample_ds)
        await db.flush()

        r1 = Report(
            name="Toplam Satış Cirosu",
            description="Seçili dönemdeki genel ciro özeti",
            datasource_id=sample_ds.id,
            chart_type="kpi",
            query_config={
                "schema_name": "imported_data",
                "table_name": "sample_sales",
                "metric_column": "total_amount",
                "aggregation": "SUM",
                "dimension_column": None,
                "date_column": "order_date",
                "filters": [],
                "sort_dir": "DESC",
                "limit": 100,
            },
            created_by=analyst_user.id,
        )
        r2 = Report(
            name="Şehirlere Göre Ciro Dağılımı",
            description="Şehir bazında toplam satış performansı",
            datasource_id=sample_ds.id,
            chart_type="bar",
            query_config={
                "schema_name": "imported_data",
                "table_name": "sample_sales",
                "metric_column": "total_amount",
                "aggregation": "SUM",
                "dimension_column": "city",
                "date_column": "order_date",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 50,
            },
            created_by=analyst_user.id,
        )
        r3 = Report(
            name="Kategori Bazlı Satış Payı",
            description="Ürün kategorilerinin ciro dağılımı",
            datasource_id=sample_ds.id,
            chart_type="pie",
            query_config={
                "schema_name": "imported_data",
                "table_name": "sample_sales",
                "metric_column": "total_amount",
                "aggregation": "SUM",
                "dimension_column": "category",
                "date_column": "order_date",
                "filters": [],
                "sort_by": "metric",
                "sort_dir": "DESC",
                "limit": 50,
            },
            created_by=analyst_user.id,
        )
        r4 = Report(
            name="Aylık / Günlük Satış Trendi",
            description="Tarih bazlı satış hareketleri",
            datasource_id=sample_ds.id,
            chart_type="line",
            query_config={
                "schema_name": "imported_data",
                "table_name": "sample_sales",
                "metric_column": "total_amount",
                "aggregation": "SUM",
                "dimension_column": "order_date",
                "date_column": "order_date",
                "filters": [],
                "sort_by": "dimension",
                "sort_dir": "ASC",
                "limit": 100,
            },
            created_by=analyst_user.id,
        )
        db.add_all([r1, r2, r3, r4])
        await db.flush()

        main_dashboard = Dashboard(
            title="Genel Satış ve Performans Özeti",
            description="Tüm satış kanallarının canlı takip ekranı",
            created_by=admin_user.id,
        )
        db.add(main_dashboard)
        await db.flush()

        db.add_all([
            DashboardWidget(dashboard_id=main_dashboard.id, report_id=r1.id, position={"x": 0, "y": 0, "w": 4, "h": 3}),
            DashboardWidget(dashboard_id=main_dashboard.id, report_id=r3.id, position={"x": 4, "y": 0, "w": 8, "h": 4}),
            DashboardWidget(dashboard_id=main_dashboard.id, report_id=r2.id, position={"x": 0, "y": 4, "w": 6, "h": 4}),
            DashboardWidget(dashboard_id=main_dashboard.id, report_id=r4.id, position={"x": 6, "y": 4, "w": 6, "h": 4}),
        ])
        await db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await seed_initial_data()
    yield


app = FastAPI(title="Mini-BI Veri Raporlama Platformu", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(datasources.router)
app.include_router(reports.router)
app.include_router(dashboards.router)


@app.get("/api/health")
async def health_check():
    return {"status": "ok"}
@app.get("/api/external-feed", tags=["Demo Feed"])
async def external_sales_feed():
    return [
        {"bolge": "Karadeniz", "sehir": "Samsun", "kategori": "Donanım", "ciro": 42500, "adet": 14, "tarih": "2026-11-28"},
        {"bolge": "Marmara", "sehir": "İstanbul", "kategori": "Yazılım", "ciro": 89000, "adet": 27, "tarih": "2026-11-29"},
        {"bolge": "İç Anadolu", "sehir": "Ankara", "kategori": "Bulut", "ciro": 64200, "adet": 19, "tarih": "2026-11-30"},
        {"bolge": "Ege", "sehir": "İzmir", "kategori": "Donanım", "ciro": 51800, "adet": 16, "tarih": "2026-12-01"},
        {"bolge": "Akdeniz", "sehir": "Antalya", "kategori": "Yazılım", "ciro": 37400, "adet": 11, "tarih": "2026-12-02"},
        {"bolge": "Karadeniz", "sehir": "Trabzon", "kategori": "Bulut", "ciro": 29600, "adet": 9, "tarih": "2026-12-03"}
    ]
