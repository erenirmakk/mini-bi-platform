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


class Report(Base):
    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    datasource_id = Column(Integer, ForeignKey("data_sources.id", ondelete="RESTRICT"), nullable=False)
    chart_type = Column(String(50), nullable=False)
    query_config = Column(JSON, nullable=False)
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
    action = Column(String(100), nullable=False, index=True)       # Örn: "auth.login", "report.export"
    resource_type = Column(String(50), nullable=True)              # Örn: "report", "dashboard", "datasource"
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
    # Koşullar: "gt" (>), "gte" (>=), "lt" (<), "lte" (<=)
    condition = Column(String(10), nullable=False, default="gt")
    threshold = Column(Float, nullable=False)
    # Önem derecesi: "info", "warning", "critical"
    severity = Column(String(20), nullable=False, default="warning")
    # Aynı alarmın tekrar üretilmesi için minimum bekleme süresi (dakika)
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