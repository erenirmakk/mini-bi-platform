from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, JSON, Text
from sqlalchemy.orm import relationship
from app.database import Base

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    full_name = Column(String(150), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    # Roller: "admin", "analyst", "viewer"
    role = Column(String(50), default="viewer", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

class DataSource(Base):
    __tablename__ = "data_sources"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    # Türler: "postgresql", "file", "rest_api"
    source_type = Column(String(50), nullable=False)
    # Host, port, db_name, api_url, target_table gibi şifresiz metadata
    connection_meta = Column(JSON, nullable=False, default=dict)
    # Şifre veya Bearer Token Fernet ile şifrelenmiş olarak tutulur
    encrypted_secret = Column(Text, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    reports = relationship("Report", back_populates="datasource", cascade="all, delete-orphan")

class Report(Base):
    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    datasource_id = Column(Integer, ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False)
    # Görsel tipi: "bar", "line", "pie", "table", "kpi"
    chart_type = Column(String(50), nullable=False)
    # Sorgu yapılandırması: table, metric, aggregation, dimension, filters, sort_by, sort_dir, date_column
    query_config = Column(JSON, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    datasource = relationship("DataSource", back_populates="reports")

class Dashboard(Base):
    __tablename__ = "dashboards"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    widgets = relationship("DashboardWidget", back_populates="dashboard", cascade="all, delete-orphan")

class DashboardWidget(Base):
    __tablename__ = "dashboard_widgets"

    id = Column(Integer, primary_key=True, index=True)
    dashboard_id = Column(Integer, ForeignKey("dashboards.id", ondelete="CASCADE"), nullable=False)
    report_id = Column(Integer, ForeignKey("reports.id", ondelete="CASCADE"), nullable=False)
    # Grid sıralama ve boyut bilgileri (x, y, w, h)
    position = Column(JSON, nullable=False, default=lambda: {"x": 0, "y": 0, "w": 6, "h": 4})

    dashboard = relationship("Dashboard", back_populates="widgets")
    report = relationship("Report")