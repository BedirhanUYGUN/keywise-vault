"""Add explicit public discovery context without changing encrypted payloads.

Revision ID: 20261024_0021
Revises: 20260908_0020
Create Date: 2026-10-24
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB


revision: str = "20261024_0021"
down_revision: Union[str, None] = "20260908_0020"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    if "context" in {column["name"] for column in sa.inspect(op.get_bind()).get_columns("secrets")}:
        return
    op.add_column(
        "secrets",
        sa.Column("context", JSONB(), nullable=False, server_default="{}"),
    )


def downgrade() -> None:
    if "context" not in {column["name"] for column in sa.inspect(op.get_bind()).get_columns("secrets")}:
        return
    op.drop_column("secrets", "context")
