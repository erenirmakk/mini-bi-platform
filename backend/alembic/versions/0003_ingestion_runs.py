"""Add ingestion_runs table for ETL tracking and data preparation history

Revision ID: 0003_ingestion_runs
Revises: 0002_departments_and_audit_logs
Create Date: 2026-12-10
"""

from alembic import op
import sqlalchemy as sa

revision = "0003_ingestion_runs"
down_revision = "0002_departments_and_audit_logs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "ingestion_runs" in inspector.get_table_names():
        return

    op.create_table(
        "ingestion_runs",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column(
            "datasource_id",
            sa.Integer(),
            sa.ForeignKey("data_sources.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("trigger_type", sa.String(length=50), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="success"),
        sa.Column("target_table", sa.String(length=120), nullable=True),
        sa.Column("sheet_name", sa.String(length=150), nullable=True),
        sa.Column("source_filename", sa.String(length=255), nullable=True),
        sa.Column("raw_row_count", sa.Integer(), nullable=True),
        sa.Column("loaded_row_count", sa.Integer(), nullable=True),
        sa.Column("applied_steps_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("details", sa.JSON(), nullable=True),
        sa.Column(
            "triggered_by",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("started_at", sa.DateTime(), nullable=False),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_ingestion_runs_id", "ingestion_runs", ["id"])
    op.create_index("ix_ingestion_runs_datasource_id", "ingestion_runs", ["datasource_id"])
    op.create_index("ix_ingestion_runs_status", "ingestion_runs", ["status"])
    op.create_index("ix_ingestion_runs_started_at", "ingestion_runs", ["started_at"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "ingestion_runs" not in inspector.get_table_names():
        return

    op.drop_index("ix_ingestion_runs_started_at", table_name="ingestion_runs")
    op.drop_index("ix_ingestion_runs_status", table_name="ingestion_runs")
    op.drop_index("ix_ingestion_runs_datasource_id", table_name="ingestion_runs")
    op.drop_index("ix_ingestion_runs_id", table_name="ingestion_runs")
    op.drop_table("ingestion_runs")