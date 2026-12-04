from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

# --- Auth Şemaları ---
class UserCreate(BaseModel):
    email: str
    full_name: str
    password: str
    role: Literal["admin", "analyst", "viewer"] = "viewer"

class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    created_at: datetime

    class Config:
        from_attributes = True

class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut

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

class DataSourceUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    connection_meta: Optional[dict[str, Any]] = None
    secret: Optional[str] = None  # Dolu gönderilirse şifreyi günceller, boşsa eskisini korur

class DataSourceOut(BaseModel):
    id: int
    name: str
    source_type: str
    connection_meta: dict[str, Any]
    has_secret: bool
    created_at: datetime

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
