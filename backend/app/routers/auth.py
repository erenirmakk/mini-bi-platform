import os
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import AuditLog, Department, User
from app.report_schemas import LoginRequest
from app.schemas import (
    AdminUserCreate,
    AdminUserUpdate,
    AuditLogOut,
    DepartmentCreate,
    DepartmentOut,
    DepartmentUpdate,
    TokenOut,
    UserOut,
    UserRegister,
)
from app.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
    write_audit_log,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

ALLOW_PUBLIC_REGISTRATION = os.getenv("ALLOW_PUBLIC_REGISTRATION", "false").lower() == "true"


def _normalize_dept_code(code: Optional[str]) -> Optional[str]:
    if code is None:
        return None
    cleaned = code.strip().upper()
    return cleaned if cleaned else None


# --- Kimlik Doğrulama (Login / Logout / Register / Me) ---


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def register(
    payload: UserRegister,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    if not ALLOW_PUBLIC_REGISTRATION:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Açık kullanıcı kaydı kapalıdır. Hesap tanımlaması için sistem yöneticisine başvurun.",
        )

    normalized_email = payload.email.strip().lower()
    existing = await db.execute(select(User).where(User.email == normalized_email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Bu e-posta adresi zaten kayıtlı.")

    user = User(
        email=normalized_email,
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        role="viewer",  # İstemciden rol alınmaz, her zaman izleyici başlar
    )
    db.add(user)
    await db.flush()

    await write_audit_log(
        db,
        action="auth.register",
        user=user,
        resource_type="user",
        resource_id=user.id,
        details={"role": user.role},
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(user)
    return user


@router.post("/login", response_model=TokenOut)
async def login(
    payload: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    normalized_email = payload.email.strip().lower()
    result = await db.execute(select(User).where(User.email == normalized_email))
    user = result.scalar_one_or_none()

    if not user or not verify_password(payload.password, user.hashed_password):
        await write_audit_log(
            db,
            action="auth.login_failed",
            user=user,
            user_email=normalized_email,
            resource_type="user",
            resource_id=user.id if user else None,
            details={"reason": "invalid_credentials"},
            request=request,
            commit=True,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="E-posta veya parola hatalı.",
        )

    user_out = UserOut.model_validate(user)
    token = create_access_token(
        {
            "sub": str(user.id),
            "email": user.email,
            "role": user.role,
            "department_id": user.department_id,
        }
    )
    await write_audit_log(
        db,
        action="auth.login",
        user=user,
        resource_type="user",
        resource_id=user.id,
        details={"role": user.role, "department_id": user.department_id},
        request=request,
        commit=True,
    )
    return TokenOut(access_token=token, user=user_out)


@router.post("/logout")
async def logout(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await write_audit_log(
        db,
        action="auth.logout",
        user=current_user,
        resource_type="user",
        resource_id=current_user.id,
        request=request,
        commit=True,
    )
    return {"success": True, "message": "Oturum kapatıldı."}


@router.get("/me", response_model=UserOut)
async def get_me(current_user: User = Depends(get_current_user)):
    return current_user


# --- Kullanıcı Yönetimi (Yalnızca Admin) ---


@router.get("/users", response_model=list[UserOut])
async def list_users(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(["admin"])),
):
    result = await db.execute(select(User).order_by(User.id.asc()))
    return result.scalars().all()


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def create_user_by_admin(
    payload: AdminUserCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    normalized_email = payload.email.strip().lower()
    existing = await db.execute(select(User).where(User.email == normalized_email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Bu e-posta adresi zaten kayıtlı.")

    if payload.department_id is not None:
        dept = await db.get(Department, payload.department_id)
        if not dept:
            raise HTTPException(status_code=404, detail="Seçilen birim bulunamadı.")

    user = User(
        email=normalized_email,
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
        details={
            "email": user.email,
            "role": user.role,
            "department_id": user.department_id,
        },
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(user)
    return user


@router.put("/users/{user_id}", response_model=UserOut)
async def update_user_by_admin(
    user_id: int,
    payload: AdminUserUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    target_user = await db.get(User, user_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")

    if payload.full_name is not None:
        target_user.full_name = payload.full_name.strip()

    if payload.role is not None:
        if target_user.id == current_user.id and payload.role != "admin":
            raise HTTPException(
                status_code=400,
                detail="Kendi yönetici yetkinizi kaldıramazsınız.",
            )
        target_user.role = payload.role

    if "department_id" in payload.model_fields_set:
        if payload.department_id is not None:
            dept = await db.get(Department, payload.department_id)
            if not dept:
                raise HTTPException(status_code=404, detail="Seçilen birim bulunamadı.")
        target_user.department_id = payload.department_id

    if payload.password:
        target_user.hashed_password = hash_password(payload.password)

    await write_audit_log(
        db,
        action="user.update",
        user=current_user,
        resource_type="user",
        resource_id=target_user.id,
        details={
            "email": target_user.email,
            "role": target_user.role,
            "department_id": target_user.department_id,
            "password_changed": bool(payload.password),
        },
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(target_user)
    return target_user


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user_by_admin(
    user_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Kendi hesabınızı silemezsiniz.")

    target_user = await db.get(User, user_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")

    deleted_email = target_user.email
    await write_audit_log(
        db,
        action="user.delete",
        user=current_user,
        resource_type="user",
        resource_id=user_id,
        details={"email": deleted_email},
        request=request,
        commit=False,
    )
    await db.delete(target_user)
    await db.commit()


# --- Daire Başkanlığı / Birim Yönetimi (Departments) ---


@router.get("/departments", response_model=list[DepartmentOut])
async def list_departments(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    result = await db.execute(select(Department).order_by(Department.name.asc()))
    return result.scalars().all()


@router.post("/departments", response_model=DepartmentOut, status_code=status.HTTP_201_CREATED)
async def create_department(
    payload: DepartmentCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    clean_name = payload.name.strip()
    clean_code = _normalize_dept_code(payload.code)

    existing_name = await db.execute(select(Department).where(Department.name == clean_name))
    if existing_name.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Bu birim adı zaten tanımlı.")

    if clean_code:
        existing_code = await db.execute(select(Department).where(Department.code == clean_code))
        if existing_code.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Bu birim kodu zaten kullanılıyor.")

    if payload.parent_id is not None:
        parent = await db.get(Department, payload.parent_id)
        if not parent:
            raise HTTPException(status_code=404, detail="Üst birim bulunamadı.")

    dept = Department(
        name=clean_name,
        code=clean_code,
        parent_id=payload.parent_id,
    )
    db.add(dept)
    await db.flush()

    await write_audit_log(
        db,
        action="department.create",
        user=current_user,
        resource_type="department",
        resource_id=dept.id,
        details={"name": dept.name, "code": dept.code, "parent_id": dept.parent_id},
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(dept)
    return dept


@router.put("/departments/{dept_id}", response_model=DepartmentOut)
async def update_department(
    dept_id: int,
    payload: DepartmentUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    dept = await db.get(Department, dept_id)
    if not dept:
        raise HTTPException(status_code=404, detail="Birim bulunamadı.")

    if payload.name is not None:
        clean_name = payload.name.strip()
        dup = await db.execute(
            select(Department).where(Department.name == clean_name, Department.id != dept_id)
        )
        if dup.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Bu birim adı zaten tanımlı.")
        dept.name = clean_name

    if "code" in payload.model_fields_set:
        clean_code = _normalize_dept_code(payload.code)
        if clean_code:
            dup_code = await db.execute(
                select(Department).where(Department.code == clean_code, Department.id != dept_id)
            )
            if dup_code.scalar_one_or_none():
                raise HTTPException(status_code=400, detail="Bu birim kodu zaten kullanılıyor.")
        dept.code = clean_code

    if "parent_id" in payload.model_fields_set:
        new_parent_id = payload.parent_id
        if new_parent_id == dept_id:
            raise HTTPException(status_code=400, detail="Bir birim kendisinin üst birimi olamaz.")

        # Döngüsel hiyerarşi (A -> B -> A) kontrolü
        visited = {dept_id}
        cursor_id = new_parent_id
        while cursor_id is not None:
            if cursor_id in visited:
                raise HTTPException(
                    status_code=400,
                    detail="Hiyerarşik döngü oluşturulamaz (alt birim üst birim olarak seçilemez).",
                )
            visited.add(cursor_id)
            parent_obj = await db.get(Department, cursor_id)
            if not parent_obj:
                raise HTTPException(status_code=404, detail="Seçilen üst birim bulunamadı.")
            cursor_id = parent_obj.parent_id

        dept.parent_id = new_parent_id

    await write_audit_log(
        db,
        action="department.update",
        user=current_user,
        resource_type="department",
        resource_id=dept.id,
        details={"name": dept.name, "code": dept.code, "parent_id": dept.parent_id},
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(dept)
    return dept


@router.delete("/departments/{dept_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_department(
    dept_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    dept = await db.get(Department, dept_id)
    if not dept:
        raise HTTPException(status_code=404, detail="Birim bulunamadı.")

    dept_name = dept.name
    await write_audit_log(
        db,
        action="department.delete",
        user=current_user,
        resource_type="department",
        resource_id=dept_id,
        details={"name": dept_name},
        request=request,
        commit=False,
    )
    await db.delete(dept)
    await db.commit()


# --- Denetim Kayıtları (Audit Logs - Yalnızca Admin) ---


@router.get("/audit-logs", response_model=list[AuditLogOut])
async def list_audit_logs(
    action: Optional[str] = Query(None),
    user_email: Optional[str] = Query(None),
    resource_type: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles(["admin"])),
):
    stmt = select(AuditLog)
    if action:
        stmt = stmt.where(AuditLog.action.ilike(f"%{action.strip()}%"))
    if user_email:
        stmt = stmt.where(AuditLog.user_email.ilike(f"%{user_email.strip()}%"))
    if resource_type:
        stmt = stmt.where(AuditLog.resource_type == resource_type.strip())

    stmt = stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit)
    result = await db.execute(stmt)
    return result.scalars().all()