"""add zero-knowledge secret payload columns

Revision ID: 20260525_0008
Revises: 20260325_0007
Create Date: 2026-05-25 21:20:00
"""

from alembic import op
import sqlalchemy as sa


revision = "20260525_0008"
down_revision = "20260325_0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "secrets",
        sa.Column(
            "encryption_mode",
            sa.String(length=32),
            nullable=False,
            server_default="backend",
        ),
    )
    op.add_column("secrets", sa.Column("encrypted_payload", sa.Text(), nullable=True))
    op.add_column(
        "secret_versions",
        sa.Column(
            "encryption_mode",
            sa.String(length=32),
            nullable=False,
            server_default="backend",
        ),
    )
    op.add_column(
        "secret_versions", sa.Column("encrypted_payload", sa.Text(), nullable=True)
    )
    op.create_check_constraint(
        "ck_secrets_client_payload_present",
        "secrets",
        "encryption_mode != 'client' OR encrypted_payload IS NOT NULL",
    )
    op.create_check_constraint(
        "ck_secret_versions_client_payload_present",
        "secret_versions",
        "encryption_mode != 'client' OR encrypted_payload IS NOT NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_secret_versions_client_payload_present",
        "secret_versions",
        type_="check",
    )
    op.drop_constraint("ck_secrets_client_payload_present", "secrets", type_="check")
    op.drop_column("secret_versions", "encrypted_payload")
    op.drop_column("secret_versions", "encryption_mode")
    op.drop_column("secrets", "encrypted_payload")
    op.drop_column("secrets", "encryption_mode")
