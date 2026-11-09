"""Separate administrative suspension from legacy registration and invalidate sessions.

Revision ID: 20261109_0022
Revises: 20261024_0021
"""
from alembic import op
import sqlalchemy as sa

revision = "20261109_0022"
down_revision = "20261024_0021"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("suspended_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("auth_epoch", sa.Integer(), nullable=False, server_default="0"))
    # Historic inactive rows have no trustworthy disable provenance. Fail closed;
    # only the organization owner may restore them after this migration.
    op.execute(sa.text("UPDATE users SET suspended_at = CURRENT_TIMESTAMP, auth_epoch = 1 WHERE is_active = false"))
    op.execute(sa.text("UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE is_active = false)"))


def downgrade():
    op.drop_column("users", "auth_epoch")
    op.drop_column("users", "suspended_at")
