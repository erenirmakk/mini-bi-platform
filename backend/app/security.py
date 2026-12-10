from datetime import datetime, timedelta
from typing import Any, Optional

from cryptography.fernet import Fernet
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import AuditLog, User

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")
ALGORITHM = "HS256"
VALID_ROLES = {"admin", "analyst", "viewer"}


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def encrypt_secret(plain_text: Optional[str]) -> Optional[str]:
    if not plain_text:
        return None
    if not settings.FERNET_KEY:
        raise RuntimeError("FERNET_KEY yapılandırması eksik.")
    f = Fernet(settings.FERNET_KEY.encode())
    return f.encrypt(plain_text.encode()).decode()


def decrypt_secret(cipher_text: Optional[str]) -> Optional[str]:
    if not cipher_text:
        return None
    if not settings.FERNET_KEY:
        raise RuntimeError("FERNET_KEY yapılandırması eksik.")
    f = Fernet(settings.FERNET_KEY.encode())
    return f.decrypt(cipher_text.encode()).decode()


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=ALGORITHM)


async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Kimlik doğrulama başarısız veya oturum süresi doldu.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        sub = payload.get("sub")
        if sub is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    if str(sub).isdigit():
        result = await db.execute(select(User).where(User.id == int(sub)))
    else:
        result = await db.execute(select(User).where(User.email == str(sub)))

    user = result.scalar_one_or_none()
    if user is None or not getattr(user, "is_active", True):
        raise credentials_exception
    return user


def require_roles(*allowed_roles):
    roles: set[str] = set()
    for item in allowed_roles:
        if isinstance(item, (list, tuple, set)):
            roles.update(item)
        else:
            roles.add(item)

    async def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Bu işlem için yetkiniz bulunmamaktadır.",
            )
        return current_user

    return role_checker


# --- Kurumsal Birim Kapsamı (Department Scoping) ve Merkezi Yetki Yardımcıları ---


def apply_department_scope(stmt, model, user: User):
    """Kullanıcının rolüne ve birim (department_id) bilgisine göre liste sorgusunu filtreler."""
    if user.role == "admin":
        return stmt
    if user.department_id is not None:
        return stmt.where(
            or_(model.department_id == user.department_id, model.department_id.is_(None))
        )
    return stmt.where(model.department_id.is_(None))


def check_department_access(resource_department_id: Optional[int], user: User) -> None:
    """Tekil bir kaynağa (veri kaynağı, rapor, panel) birim bazlı erişim yetkisini doğrular."""
    if user.role == "admin":
        return
    if resource_department_id is None:
        return
    if user.department_id != resource_department_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu kaynağa erişim yetkiniz bulunmamaktadır (farklı birim kapsamı).",
        )


def resolve_target_department_id(requested_department_id: Optional[int], user: User) -> Optional[int]:
    """Yeni kayıt oluşturulurken atanacak department_id değerini düz birim kuralına göre belirler."""
    if user.role == "admin":
        return requested_department_id
    if requested_department_id is not None and requested_department_id != user.department_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Yalnızca kendi biriminiz adına kayıt oluşturabilirsiniz.",
        )
    return user.department_id


def resolve_scoped_department_id(
    requested_department_id: Optional[int],
    user: User,
    allowed_ids: Optional[set[int]],
) -> Optional[int]:
    """
    Hiyerarşik birim yapısına göre oluşturma/güncelleme sırasında hedef department_id değerini doğrular.
    - Admin: Kurumsal genel (None) veya herhangi bir birim seçebilir.
    - Admin dışı: Kurumsal genel kayıt açamaz; boş gönderirse kendi birimi atanır.
      Seçilen birim kendi birim ağacında (allowed_ids) değilse 403 döner.
    """
    if user.role == "admin":
        return requested_department_id

    if user.department_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Kayıt oluşturmak için hesabınıza bir birim atanmış olmalıdır.",
        )

    if requested_department_id is None:
        return user.department_id

    valid_scope = allowed_ids if allowed_ids is not None else {user.department_id}
    if requested_department_id not in valid_scope:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Yalnızca yetkili olduğunuz birim kapsamı adına işlem yapabilirsiniz.",
        )
    return requested_department_id


def ensure_can_manage_scoped_resource(
    user: User,
    resource_department_id: Optional[int],
    created_by: Optional[int],
    allowed_ids: Optional[set[int]],
    *,
    resource_label: str = "kaynak",
) -> None:
    """
    Rapor veya dashboard üzerinde düzenleme/silme yetkisini tek merkezden doğrular.
    - Admin her kaynağı yönetebilir.
    - Viewer hiçbir kaynağı değiştiremez.
    - Kurumsal genel (department_id=None) kaynakları yalnızca admin (veya oluşturan analist) değiştirebilir.
    - Birime ait kaynakları yalnızca o birim hiyerarşisindeki analist/admin değiştirebilir.
    """
    if user.role == "admin":
        return

    if user.role != "analyst":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Bu {resource_label} üzerinde değişiklik yapma yetkiniz bulunmuyor.",
        )

    if resource_department_id is None:
        if created_by != user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Kurumsal genel kapsamlı {resource_label} yalnızca yöneticiler tarafından değiştirilebilir.",
            )
        return

    valid_scope = allowed_ids if allowed_ids is not None else ({user.department_id} if user.department_id else set())
    if resource_department_id not in valid_scope:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Farklı birime ait {resource_label} üzerinde değişiklik yapamazsınız.",
        )


def extract_client_ip(request: Optional[Request]) -> Optional[str]:
    if request is None:
        return None
    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()[:64]
    if request.client and request.client.host:
        return request.client.host[:64]
    return None


async def write_audit_log(
    db: AsyncSession,
    *,
    action: str,
    user: Optional[User] = None,
    user_email: Optional[str] = None,
    resource_type: Optional[str] = None,
    resource_id: Optional[int] = None,
    details: Optional[dict[str, Any]] = None,
    request: Optional[Request] = None,
    commit: bool = False,
) -> None:
    """Kurumsal denetim izini (audit_logs) veritabanına kaydeder."""
    log_entry = AuditLog(
        user_id=user.id if user else None,
        user_email=(user.email if user else user_email),
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        details=details,
        ip_address=extract_client_ip(request),
    )
    db.add(log_entry)
    if commit:
        await db.commit()