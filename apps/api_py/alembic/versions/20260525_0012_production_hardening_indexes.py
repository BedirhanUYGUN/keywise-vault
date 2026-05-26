"""production hardening indexes and token metadata

Revision ID: 20260525_0012
Revises: 20260525_0011
Create Date: 2026-05-25 23:30:00
"""

from alembic import op
import sqlalchemy as sa


revision = "20260525_0012"
down_revision = "20260525_0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "refresh_tokens", sa.Column("family_id", sa.String(length=64), nullable=True)
    )
    op.add_column(
        "service_tokens",
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_index(
        "ix_audit_events_project_created_at",
        "audit_events",
        ["project_id", "created_at"],
    )
    op.create_index("ix_audit_events_actor_user_id", "audit_events", ["actor_user_id"])
    op.create_index("ix_audit_events_action", "audit_events", ["action"])

    op.create_index("ix_secrets_updated_at", "secrets", ["updated_at"])
    op.create_index("ix_secrets_project_id", "secrets", ["project_id"])
    op.create_index("ix_project_members_user_id", "project_members", ["user_id"])
    op.create_index("ix_refresh_tokens_user_id", "refresh_tokens", ["user_id"])
    op.create_index("ix_refresh_tokens_family_id", "refresh_tokens", ["family_id"])
    op.create_index("ix_service_tokens_expires_at", "service_tokens", ["expires_at"])


def downgrade() -> None:
    op.drop_index("ix_service_tokens_expires_at", table_name="service_tokens")
    op.drop_index("ix_refresh_tokens_family_id", table_name="refresh_tokens")
    op.drop_index("ix_refresh_tokens_user_id", table_name="refresh_tokens")
    op.drop_index("ix_project_members_user_id", table_name="project_members")
    op.drop_index("ix_secrets_project_id", table_name="secrets")
    op.drop_index("ix_secrets_updated_at", table_name="secrets")

    op.drop_index("ix_audit_events_action", table_name="audit_events")
    op.drop_index("ix_audit_events_actor_user_id", table_name="audit_events")
    op.drop_index("ix_audit_events_project_created_at", table_name="audit_events")

    op.drop_column("service_tokens", "expires_at")
    op.drop_column("refresh_tokens", "family_id")
