from typing import Any, Optional
from fastapi import Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog, Department, User


def extract_client_ip(request: Optional[Request]) -> Optional[str]:
    if not request:
        return None
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


async def log_audit(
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
    entry = AuditLog(
        user_id=user.id if user else None,
        user_email=user.email if user else user_email,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        details=details,
        ip_address=extract_client_ip(request),
    )
    db.add(entry)
    if commit:
        await db.commit()


async def get_allowed_department_ids(db: AsyncSession, user: User) -> Optional[set[int]]:
    """
    Admin için None döner (tüm birimlere erişim).
    Diğer roller için kullanıcının kendi birimi ve alt birimlerinin ID kümesini döner.
    """
    if user.role == "admin":
        return None
    if user.department_id is None:
        return set()

    res = await db.execute(select(Department.id, Department.parent_id))
    children_map: dict[Optional[int], list[int]] = {}
    for dept_id, parent_id in res.all():
        children_map.setdefault(parent_id, []).append(dept_id)

    allowed: set[int] = set()
    stack = [user.department_id]
    while stack:
        curr = stack.pop()
        if curr not in allowed:
            allowed.add(curr)
            stack.extend(children_map.get(curr, []))
    return allowed


def can_access_scoped_resource(
    user: User,
    resource_dept_id: Optional[int],
    allowed_dept_ids: Optional[set[int]],
) -> bool:
    if user.role == "admin" or allowed_dept_ids is None:
        return True
    if resource_dept_id is None:
        return True
    return resource_dept_id in allowed_dept_ids