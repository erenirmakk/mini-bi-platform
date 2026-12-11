"""Add catalog metadata, publishing workflow fields, alerts tables and imported_data schema

Revision ID: 0004_catalog_publishing_and_schema_sync
Revises: 0003_ingestion_runs
Create Date: 2026-12-11
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from app.database import Base
import app.models  # noqa: F401

revision: str = "0004_catalog_and_publishing"
down_revision: Union[str, None] = "0003_ingestion_runs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    # 1. Veri Kataloğu alanları (data_sources)
    ds_cols = {c["name"] for c in inspector.get_columns("data_sources")}
    if "description" not in ds_cols:
        op.add_column("data_sources", sa.Column("description", sa.Text(), nullable=True))
    if "data_steward" not in ds_cols:
        op.add_column("data_sources", sa.Column("data_steward", sa.String(length=150), nullable=True))

    # 2. Taslak / Yayında / Arşiv yayın akışı alanları (reports & dashboards)
    for tbl in ("reports", "dashboards"):
        cols = {c["name"] for c in inspector.get_columns(tbl)}
        if "status" not in cols:
            op.add_column(
                tbl,
                sa.Column("status", sa.String(length=20), nullable=False, server_default="published"),
            )
        if "published_at" not in cols:
            op.add_column(tbl, sa.Column("published_at", sa.DateTime(), nullable=True))

        op.execute(
            sa.text(
                f"UPDATE {tbl} SET published_at = created_at "
                f"WHERE status = 'published' AND published_at IS NULL"
            )
        )

    # 3. reports.datasource_id yabancı anahtarını CASCADE yerine RESTRICT yap
    op.execute(
        sa.text(
            """
            DO $$
            DECLARE
                fk_name TEXT;
            BEGIN
                SELECT conname INTO fk_name
                FROM pg_constraint
                WHERE conrelid = 'reports'::regclass
                  AND confrelid = 'data_sources'::regclass
                  AND contype = 'f'
                  AND confdeltype = 'c'
                LIMIT 1;

                IF fk_name IS NOT NULL THEN
                    EXECUTE format('ALTER TABLE reports DROP CONSTRAINT %I', fk_name);
                    ALTER TABLE reports
                        ADD CONSTRAINT reports_datasource_id_fkey
                        FOREIGN KEY (datasource_id) REFERENCES data_sources(id) ON DELETE RESTRICT;
                END IF;
            END
            $$;
            """
        )
    )

    # 4. Modellerde tanımlı olup henüz migrasyonu olmayan tabloları (örn. alert_rules, alert_events) oluştur
    Base.metadata.create_all(bind=bind, checkfirst=True)

    # 5. Staging şeması ve salt-okunur rol yetkileri
    op.execute(sa.text("CREATE SCHEMA IF NOT EXISTS imported_data"))
    op.execute(
        sa.text(
            """
            DO $$
            BEGIN
                IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'bi_readonly') THEN
                    GRANT USAGE ON SCHEMA imported_data TO bi_readonly;
                    GRANT SELECT ON ALL TABLES IN SCHEMA imported_data TO bi_readonly;
                    ALTER DEFAULT PRIVILEGES IN SCHEMA imported_data GRANT SELECT ON TABLES TO bi_readonly;
                END IF;
            END
            $$;
            """
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    for alert_tbl in ("alert_events", "alert_rules"):
        if alert_tbl in existing_tables:
            op.drop_table(alert_tbl)

    for tbl in ("dashboards", "reports"):
        cols = {c["name"] for c in inspector.get_columns(tbl)}
        if "published_at" in cols:
            op.drop_column(tbl, "published_at")
        if "status" in cols:
            op.drop_column(tbl, "status")

    ds_cols = {c["name"] for c in inspector.get_columns("data_sources")}
    if "data_steward" in ds_cols:
        op.drop_column("data_sources", "data_steward")
    if "description" in ds_cols:
        op.drop_column("data_sources", "description")