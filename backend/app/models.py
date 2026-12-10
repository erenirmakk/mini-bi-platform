from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import relationship
from app.database import Base


class Department(Base):
    __tablename__ = "departments"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), unique=True, nullable=False)
    code = Column(String(50), unique=True, nullable=True)
    # Üst birim (Örn: Daire Başkanlığı -> Şube Müdürlüğü hiyerarşisi için)
    parent_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    parent = relationship("Department", remote_side=[id], backref="sub_departments")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    full_name = Column(String(150), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    # Roller: "admin", "analyst", "viewer"
    role = Column(String(50), default="viewer", nullable=False)
    # Kullanıcının bağlı olduğu Daire Başkanlığı / Birim (Boşsa genel kurumsal kullanıcı)
    department_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    department = relationship("Department")


class DataSource(Base):
    __tablename__ = "data_sources"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    # Veri sorumlusu (Kişi / Şube / Daire Başkanlığı)
    data_steward = Column(String(150), nullable=True)
    # Türler: "postgresql", "file", "rest_api", "news_web"
    source_type = Column(String(50), nullable=False)
    connection_meta = Column(JSON, nullable=False, default=dict)
    encrypted_secret = Column(Text, nullable=True)
    # Boşsa tüm birimlere açık kurumsal kaynak, doluysa sadece ilgili birime ait
    department_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    department = relationship("Department")
    # Sessiz cascade silme kapatıldı; silme akışı datasources router'ında bağımlılık kontrolüyle yönetilir
    reports = relationship("Report", back_populates="datasource", passive_deletes=True)
    ingestion_runs = relationship(
        "IngestionRun",
        back_populates="datasource",
        cascade="all, delete-orphan",
        order_by="IngestionRun.started_at.desc()",
    )


class IngestionRun(Base):
    __tablename__ = "ingestion_runs"

    id = Column(Integer, primary_key=True, index=True)
    datasource_id = Column(Integer, ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False, index=True)
    # Tetikleme türleri: "upload", "reupload_append", "reupload_replace", "sync", "scheduled_sync", "transform"
    trigger_type = Column(String(50), nullable=False)
    # Durumlar: "success", "failed"
    status = Column(String(20), nullable=False, default="success", index=True)
    target_table = Column(String(120), nullable=True)
    sheet_name = Column(String(150), nullable=True)
    source_filename = Column(String(255), nullable=True)
    raw_row_count = Column(Integer, nullable=True)
    loaded_row_count = Column(Integer, nullable=True)
    applied_steps_count = Column(Integer, nullable=False, default=0)
    duration_ms = Column(Integer, nullable=True)
    error_message = Column(Text, nullable=True)
    details = Column(JSON, nullable=True)
    triggered_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    started_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    finished_at = Column(DateTime, nullable=True)

    datasource = relationship("DataSource", back_populates="ingestion_runs")
    user = relationship("User")


class Report(Base):
    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    datasource_id = Column(Integer, ForeignKey("data_sources.id", ondelete="RESTRICT"), nullable=False)
    chart_type = Column(String(50), nullable=False)
    query_config = Column(JSON, nullable=False)
    # Yayın durumu: "draft", "published", "archived"
    status = Column(String(20), nullable=False, default="published", index=True)
    published_at = Column(DateTime, nullable=True)
    department_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    department = relationship("Department")
    datasource = relationship("DataSource", back_populates="reports")


class Dashboard(Base):
    __tablename__ = "dashboards"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    # Yayın durumu: "draft", "published", "archived"
    status = Column(String(20), nullable=False, default="published", index=True)
    published_at = Column(DateTime, nullable=True)
    department_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    department = relationship("Department")
    widgets = relationship("DashboardWidget", back_populates="dashboard", cascade="all, delete-orphan")


class DashboardWidget(Base):
    __tablename__ = "dashboard_widgets"

    id = Column(Integer, primary_key=True, index=True)
    dashboard_id = Column(Integer, ForeignKey("dashboards.id", ondelete="CASCADE"), nullable=False)
    report_id = Column(Integer, ForeignKey("reports.id", ondelete="CASCADE"), nullable=False)
    position = Column(JSON, nullable=False, default=lambda: {"x": 0, "y": 0, "w": 6, "h": 4})

    dashboard = relationship("Dashboard", back_populates="widgets")
    report = relationship("Report")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    user_email = Column(String(255), nullable=True)
    action = Column(String(100), nullable=False, index=True)
    resource_type = Column(String(50), nullable=True)
    resource_id = Column(Integer, nullable=True)
    details = Column(JSON, nullable=True)
    ip_address = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)


class AlertRule(Base):
    __tablename__ = "alert_rules"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    report_id = Column(Integer, ForeignKey("reports.id", ondelete="CASCADE"), nullable=False)
    condition = Column(String(10), nullable=False, default="gt")
    threshold = Column(Float, nullable=False)
    severity = Column(String(20), nullable=False, default="warning")
    cooldown_minutes = Column(Integer, nullable=False, default=60)
    is_active = Column(Boolean, nullable=False, default=True)
    department_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    last_evaluated_at = Column(DateTime, nullable=True)
    last_triggered_at = Column(DateTime, nullable=True)
    last_value = Column(Float, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    report = relationship("Report")
    department = relationship("Department")
    notifications = relationship("AlertNotification", back_populates="rule", cascade="all, delete-orphan")


class AlertNotification(Base):
    __tablename__ = "alert_notifications"

    id = Column(Integer, primary_key=True, index=True)
    rule_id = Column(Integer, ForeignKey("alert_rules.id", ondelete="CASCADE"), nullable=False)
    report_id = Column(Integer, ForeignKey("reports.id", ondelete="CASCADE"), nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    severity = Column(String(20), nullable=False, default="warning")
    title = Column(String(200), nullable=False)
    message = Column(Text, nullable=False)
    metric_value = Column(Float, nullable=False)
    threshold = Column(Float, nullable=False)
    dimension_label = Column(String(200), nullable=True)
    is_read = Column(Boolean, nullable=False, default=False, index=True)
    acknowledged_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    acknowledged_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)

    rule = relationship("AlertRule", back_populates="notifications")
    report = relationship("Report")
    department = relationship("Department")