from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import AuditLog, Department, User
from app.schemas import AuditLogOut, UserOut
from app.security import get_current_user, hash_password, require_roles, write_audit_log

router = APIRouter(tags=["Administration"])


class UserCreatePayload(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=150)
    password: str = Field(..., min_length=6, max_length=128)
    role: Literal["admin", "analyst", "viewer"] = "viewer"
    department_id: Optional[int] = None

    @field_validator("department_id", mode="before")
    @classmethod
    def _empty_dept_to_none(cls, v):
        if v == "" or v is None:
            return None
        return int(v)


class UserUpdatePayload(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=150)
    role: Optional[Literal["admin", "analyst", "viewer"]] = None
    department_id: Optional[int] = None
    password: Optional[str] = None

    @field_validator("department_id", mode="before")
    @classmethod
    def _empty_dept_to_none(cls, v):
        if v == "" or v is None:
            return None
        return int(v)


@router.post("/api/auth/logout")
async def logout_endpoint(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await write_audit_log(
        db,
        action="auth.logout",
        user=current_user,
        resource_type="auth",
        request=request,
        commit=True,
    )
    return {"status": "ok"}


@router.get("/api/auth/users", response_model=list[UserOut])
@router.get("/api/users", response_model=list[UserOut])
@router.get("/api/admin/users", response_model=list[UserOut])
async def list_users(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(["admin"])),
):
    result = await db.execute(select(User).order_by(User.id.asc()))
    return result.scalars().all()


@router.post("/api/auth/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
@router.post("/api/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
@router.post("/api/admin/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: UserCreatePayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    clean_email = payload.email.strip().lower()
    existing = await db.execute(select(User).where(User.email == clean_email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Bu e-posta adresi zaten kayıtlı.")

    if payload.department_id is not None:
        dept = await db.get(Department, payload.department_id)
        if not dept:
            raise HTTPException(status_code=400, detail="Seçilen birim bulunamadı.")

    user = User(
        email=clean_email,
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        role=payload.role,
        department_id=payload.department_id,
    )
    db.add(user)
    await db.flush()

    await write_audit_log(
        db,
        action="user.create",
        user=current_user,
        resource_type="user",
        resource_id=user.id,
        details={"email": user.email, "role": user.role, "department_id": user.department_id},
        request=request,
    )
    await db.commit()
    await db.refresh(user)
    return user


@router.put("/api/auth/users/{user_id}", response_model=UserOut)
@router.patch("/api/auth/users/{user_id}", response_model=UserOut)
@router.put("/api/users/{user_id}", response_model=UserOut)
@router.put("/api/admin/users/{user_id}", response_model=UserOut)
async def update_user(
    user_id: int,
    payload: UserUpdatePayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()

    if payload.role is not None:
        if user.id == current_user.id and payload.role != "admin":
            raise HTTPException(status_code=400, detail="Kendi yönetici yetkinizi kaldıramazsınız.")
        user.role = payload.role

    if "department_id" in payload.model_fields_set:
        if payload.department_id is not None:
            dept = await db.get(Department, payload.department_id)
            if not dept:
                raise HTTPException(status_code=400, detail="Seçilen birim bulunamadı.")
        user.department_id = payload.department_id

    if payload.password and payload.password.strip():
        if len(payload.password.strip()) < 6:
            raise HTTPException(status_code=400, detail="Parola en az 6 karakter olmalıdır.")
        user.hashed_password = hash_password(payload.password.strip())

    await write_audit_log(
        db,
        action="user.update",
        user=current_user,
        resource_type="user",
        resource_id=user.id,
        details={"email": user.email, "role": user.role, "department_id": user.department_id},
        request=request,
    )
    await db.commit()
    await db.refresh(user)
    return user


@router.delete("/api/auth/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
@router.delete("/api/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
@router.delete("/api/admin/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user(
    user_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Aktif oturumdaki kendi hesabınızı silemezsiniz.")

    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")

    if user.role == "admin":
        admin_count = await db.scalar(select(func.count(User.id)).where(User.role == "admin"))
        if (admin_count or 0) <= 1:
            raise HTTPException(status_code=400, detail="Sistemdeki son yönetici hesabı silinemez.")

    target_email = user.email
    await db.delete(user)
    await write_audit_log(
        db,
        action="user.delete",
        user=current_user,
        resource_type="user",
        resource_id=user_id,
        details={"email": target_email},
        request=request,
    )
    await db.commit()


@router.get("/api/auth/audit-logs", response_model=list[AuditLogOut])
@router.get("/api/audit-logs", response_model=list[AuditLogOut])
@router.get("/api/admin/audit-logs", response_model=list[AuditLogOut])
async def list_audit_logs(
    action: Optional[str] = Query(None),
    user_email: Optional[str] = Query(None),
    resource_type: Optional[str] = Query(None),
    limit: int = Query(150, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(["admin"])),
):
    stmt = select(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
    if action and action.strip():
        stmt = stmt.where(AuditLog.action.ilike(f"%{action.strip()}%"))
    if user_email and user_email.strip():
        stmt = stmt.where(AuditLog.user_email.ilike(f"%{user_email.strip()}%"))
    if resource_type and resource_type.strip():
        stmt = stmt.where(AuditLog.resource_type == resource_type.strip())

    stmt = stmt.offset(offset).limit(limit)
    result = await db.execute(stmt)
    return result.scalars().all()