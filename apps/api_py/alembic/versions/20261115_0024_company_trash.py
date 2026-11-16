"""Add company administrator flag and reviewable trash.

Revision ID: 20261115_0024
Revises: 20261109_0023
"""

import sqlalchemy as sa
from alembic import op

revision = "20261115_0024"
down_revision = "20261109_0023"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("company_admin", sa.Boolean(), nullable=False, server_default=sa.false()))
    for table in ("projects", "secrets"):
        op.add_column(table, sa.Column("trashed_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "trash_entries",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("target_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("project_name", sa.String(255), nullable=False),
        sa.Column("environment", sa.String(10)),
        sa.Column("requested_by_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("requested_by", sa.String(255), nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        sa.Column("status", sa.String(10), nullable=False),
    )
    op.create_index("ix_trash_entries_review", "trash_entries", ["organization_id", "status", "requested_at"])
    op.create_index("ix_trash_entries_requester", "trash_entries", ["organization_id", "requested_by_id", "requested_at"])
    op.create_index("ix_trash_entries_project", "trash_entries", ["project_id"])
    op.execute("ALTER TABLE trash_entries ENABLE ROW LEVEL SECURITY")


def downgrade():
    op.drop_table("trash_entries")
    for table in ("secrets", "projects"):
        op.drop_column(table, "trashed_at")
    op.drop_column("users", "company_admin")
