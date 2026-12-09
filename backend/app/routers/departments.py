from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Dashboard, DataSource, Department, Report, User
from app.security import get_current_user, require_roles, write_audit_log

router = APIRouter(tags=["Departments"])


class DepartmentCreatePayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    code: Optional[str] = Field(None, max_length=50)
    parent_id: Optional[int] = None

    @field_validator("parent_id", mode="before")
    @classmethod
    def _empty_parent_to_none(cls, v):
        if v == "" or v is None:
            return None
        return int(v)


class DepartmentUpdatePayload(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=150)
    code: Optional[str] = Field(None, max_length=50)
    parent_id: Optional[int] = None

    @field_validator("parent_id", mode="before")
    @classmethod
    def _empty_parent_to_none(cls, v):
        if v == "" or v is None:
            return None
        return int(v)


class DepartmentOut(BaseModel):
    id: int
    name: str
    code: Optional[str] = None
    parent_id: Optional[int] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


@router.get("/api/auth/departments", response_model=list[DepartmentOut])
@router.get("/api/departments", response_model=list[DepartmentOut])
async def list_departments(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    result = await db.execute(select(Department).order_by(Department.id.asc()))
    return result.scalars().all()


@router.post("/api/auth/departments", response_model=DepartmentOut, status_code=status.HTTP_201_CREATED)
@router.post("/api/departments", response_model=DepartmentOut, status_code=status.HTTP_201_CREATED)
async def create_department(
    payload: DepartmentCreatePayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    clean_name = payload.name.strip()
    clean_code = payload.code.strip().upper() if payload.code and payload.code.strip() else None

    dup_name = await db.execute(select(Department).where(Department.name == clean_name))
    if dup_name.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Bu birim adı zaten kayıtlı.")

    if clean_code:
        dup_code = await db.execute(select(Department).where(Department.code == clean_code))
        if dup_code.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Bu birim kodu zaten kullanılıyor.")

    if payload.parent_id is not None:
        parent = await db.get(Department, payload.parent_id)
        if not parent:
            raise HTTPException(status_code=400, detail="Seçilen üst birim bulunamadı.")

    dept = Department(name=clean_name, code=clean_code, parent_id=payload.parent_id)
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
    )
    await db.commit()
    await db.refresh(dept)
    return dept


@router.put("/api/auth/departments/{dept_id}", response_model=DepartmentOut)
@router.patch("/api/auth/departments/{dept_id}", response_model=DepartmentOut)
@router.put("/api/departments/{dept_id}", response_model=DepartmentOut)
@router.patch("/api/departments/{dept_id}", response_model=DepartmentOut)
async def update_department(
    dept_id: int,
    payload: DepartmentUpdatePayload,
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
            raise HTTPException(status_code=400, detail="Bu birim adı başka bir kayıtta kullanılıyor.")
        dept.name = clean_name

    if payload.code is not None:
        clean_code = payload.code.strip().upper() or None
        if clean_code:
            dup_c = await db.execute(
                select(Department).where(Department.code == clean_code, Department.id != dept_id)
            )
            if dup_c.scalar_one_or_none():
                raise HTTPException(status_code=400, detail="Bu birim kodu başka bir kayıtta kullanılıyor.")
        dept.code = clean_code

    if "parent_id" in payload.model_fields_set:
        if payload.parent_id == dept_id:
            raise HTTPException(status_code=400, detail="Bir birim kendisinin üst birimi olamaz.")
        if payload.parent_id is not None:
            parent = await db.get(Department, payload.parent_id)
            if not parent:
                raise HTTPException(status_code=400, detail="Üst birim bulunamadı.")
        dept.parent_id = payload.parent_id

    await write_audit_log(
        db,
        action="department.update",
        user=current_user,
        resource_type="department",
        resource_id=dept.id,
        details={"name": dept.name, "code": dept.code, "parent_id": dept.parent_id},
        request=request,
    )
    await db.commit()
    await db.refresh(dept)
    return dept


@router.delete("/api/auth/departments/{dept_id}", status_code=status.HTTP_204_NO_CONTENT)
@router.delete("/api/departments/{dept_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_department(
    dept_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(["admin"])),
):
    dept = await db.get(Department, dept_id)
    if not dept:
        raise HTTPException(status_code=404, detail="Birim bulunamadı.")

    child_cnt = await db.scalar(
        select(func.count(Department.id)).where(Department.parent_id == dept_id)
    )
    if child_cnt:
        raise HTTPException(
            status_code=400,
            detail="Bu birime bağlı alt birimler var. Önce alt birimleri taşıyın veya silin.",
        )

    user_cnt = await db.scalar(select(func.count(User.id)).where(User.department_id == dept_id))
    ds_cnt = await db.scalar(select(func.count(DataSource.id)).where(DataSource.department_id == dept_id))
    rep_cnt = await db.scalar(select(func.count(Report.id)).where(Report.department_id == dept_id))
    dash_cnt = await db.scalar(select(func.count(Dashboard.id)).where(Dashboard.department_id == dept_id))

    if any([user_cnt, ds_cnt, rep_cnt, dash_cnt]):
        raise HTTPException(
            status_code=400,
            detail="Bu birime atanmış kullanıcı, veri kaynağı, rapor veya panel bulunduğu için silinemez.",
        )

    dept_name = dept.name
    await db.delete(dept)
    await write_audit_log(
        db,
        action="department.delete",
        user=current_user,
        resource_type="department",
        resource_id=dept_id,
        details={"name": dept_name},
        request=request,
    )
    await db.commit()