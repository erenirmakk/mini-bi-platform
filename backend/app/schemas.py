from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


# --- Auth & Kullanıcı Şemaları ---
class UserRegister(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=8, max_length=128)


class AdminUserCreate(UserRegister):
    role: Literal["admin", "analyst", "viewer"] = "viewer"
    department_id: Optional[int] = None


class AdminUserUpdate(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    role: Optional[Literal["admin", "analyst", "viewer"]] = None
    department_id: Optional[int] = None
    password: Optional[str] = Field(None, min_length=8, max_length=128)


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    department_id: Optional[int] = None
    created_at: datetime

    class Config:
        from_attributes = True


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Daire Başkanlığı / Birim (Department) Şemaları ---
class DepartmentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    code: Optional[str] = Field(None, max_length=50)
    parent_id: Optional[int] = None


class DepartmentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    code: Optional[str] = Field(None, max_length=50)
    parent_id: Optional[int] = None


class DepartmentOut(BaseModel):
    id: int
    name: str
    code: Optional[str] = None
    parent_id: Optional[int] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# --- Denetim İzi (AuditLog) Şeması ---
class AuditLogOut(BaseModel):
    id: int
    user_id: Optional[int] = None
    user_email: Optional[str] = None
    action: str
    resource_type: Optional[str] = None
    resource_id: Optional[int] = None
    details: Optional[dict[str, Any]] = None
    ip_address: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# --- Veri Kaynağı Şemaları ---
class DataSourceTestRequest(BaseModel):
    source_type: Literal["postgresql", "rest_api", "news_web"]
    connection_meta: dict[str, Any]
    secret: Optional[str] = None  # PG şifresi veya API Bearer token


class DataSourceCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    source_type: Literal["postgresql", "rest_api", "news_web"]
    connection_meta: dict[str, Any]
    secret: Optional[str] = None
    department_id: Optional[int] = None


class DataSourceUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    connection_meta: Optional[dict[str, Any]] = None
    secret: Optional[str] = None  # Dolu gönderilirse şifreyi günceller, boşsa eskisini korur
    department_id: Optional[int] = None


class DataSourceOut(BaseModel):
    id: int
    name: str
    source_type: str
    connection_meta: dict[str, Any]
    has_secret: bool
    created_at: datetime
    department_id: Optional[int] = None

    class Config:
        from_attributes = True


class ColumnSchema(BaseModel):
    name: str
    raw_type: str
    normalized_type: Literal["number", "date", "boolean", "text"]


class TableSchema(BaseModel):
    schema_name: str
    table_name: str
    full_name: str
    columns: list[ColumnSchema]