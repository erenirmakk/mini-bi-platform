"""Birim hiyerarsisi (departments) ve denetim izi (audit_logs)

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-07
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "departments" not in existing_tables:
        op.create_table(
            "departments",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("name", sa.String(length=150), nullable=False),
            sa.Column("code", sa.String(length=50), nullable=True),
            sa.Column("parent_id", sa.Integer(), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_departments_id", "departments", ["id"])
        op.create_index("ix_departments_name", "departments", ["name"], unique=True)
        op.create_index("ix_departments_code", "departments", ["code"], unique=True)

    if "audit_logs" not in existing_tables:
        op.create_table(
            "audit_logs",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("user_email", sa.String(length=255), nullable=True),
            sa.Column("action", sa.String(length=100), nullable=False),
            sa.Column("resource_type", sa.String(length=50), nullable=True),
            sa.Column("resource_id", sa.Integer(), nullable=True),
            sa.Column("details", sa.JSON(), nullable=True),
            sa.Column("ip_address", sa.String(length=64), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_audit_logs_id", "audit_logs", ["id"])
        op.create_index("ix_audit_logs_action", "audit_logs", ["action"])
        op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])

    for table in ("users", "data_sources", "reports", "dashboards"):
        existing_cols = {c["name"] for c in inspector.get_columns(table)}
        if "department_id" not in existing_cols:
            op.add_column(table, sa.Column("department_id", sa.Integer(), nullable=True))
            op.create_foreign_key(
                f"fk_{table}_department_id",
                table,
                "departments",
                ["department_id"],
                ["id"],
                ondelete="SET NULL",
            )


def downgrade() -> None:
    for table in ("dashboards", "reports", "data_sources", "users"):
        op.drop_constraint(f"fk_{table}_department_id", table, type_="foreignkey")
        op.drop_column(table, "department_id")

    op.drop_table("audit_logs")
    op.drop_table("departments")