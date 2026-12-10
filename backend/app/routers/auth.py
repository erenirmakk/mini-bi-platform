from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import User
from app.report_schemas import LoginRequest
from app.schemas import TokenOut, UserCreate, UserOut
from app.security import (
    VALID_ROLES,
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
    write_audit_log,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def register(
    payload: UserCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    """Kurumsal standart: Yeni kullanıcı hesabı yalnızca sistem yöneticisi (admin) tarafından açılır."""
    clean_email = payload.email.strip().lower()
    requested_role = (payload.role or "viewer").strip().lower()
    if requested_role not in VALID_ROLES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Geçersiz kullanıcı rolü. İzin verilen roller: admin, analyst, viewer.",
        )

    existing = await db.execute(select(User).where(User.email == clean_email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Bu e-posta adresi zaten kayıtlı.")

    user = User(
        email=clean_email,
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        role=requested_role,
        department_id=payload.department_id,
    )
    db.add(user)
    await db.flush()

    await write_audit_log(
        db,
        action="auth.user_register",
        user=current_user,
        resource_type="user",
        resource_id=user.id,
        details={
            "created_email": user.email,
            "role": user.role,
            "department_id": user.department_id,
        },
        request=request,
        commit=False,
    )
    await db.commit()
    await db.refresh(user)
    return user


@router.post("/login", response_model=TokenOut)
async def login(payload: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)):
    clean_email = payload.email.strip().lower()
    result = await db.execute(select(User).where(User.email == clean_email))
    user = result.scalar_one_or_none()
    if (
        not user
        or not getattr(user, "is_active", True)
        or not verify_password(payload.password, user.hashed_password)
    ):
        await write_audit_log(
            db,
            action="auth.login_failed",
            user_email=clean_email,
            resource_type="auth",
            details={"reason": "invalid_credentials"},
            request=request,
            commit=True,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="E-posta veya parola hatalı.",
        )

    token = create_access_token({"sub": str(user.id), "email": user.email, "role": user.role})
    await write_audit_log(
        db,
        action="auth.login",
        user=user,
        resource_type="auth",
        details={"role": user.role, "department_id": user.department_id},
        request=request,
        commit=True,
    )
    return TokenOut(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
async def get_me(current_user: User = Depends(get_current_user)):
    return current_user