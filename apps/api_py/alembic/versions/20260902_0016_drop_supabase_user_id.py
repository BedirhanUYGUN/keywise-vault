"""supabase user id kolonunu dusur (Supabase auth modu kaldirildi)

Revision ID: 20260902_0016
Revises: 20260902_0015
Create Date: 2026-09-02 00:00:00.000000
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = "20260902_0016"
down_revision: Union[str, None] = "20260902_0015"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Supabase Auth modu tamamen kaldirildi; kolon ve benzersizlik kisiti olu.
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("users")}
    if "supabase_user_id" not in columns:
        return

    constraints = {c["name"] for c in inspector.get_unique_constraints("users")}
    if "uq_users_supabase_user_id" in constraints:
        op.drop_constraint("uq_users_supabase_user_id", "users", type_="unique")
    op.drop_column("users", "supabase_user_id")


def downgrade() -> None:
    op.add_column(
        "users",
        sa.Column("supabase_user_id", sa.String(length=64), nullable=True),
    )
    op.create_unique_constraint(
        "uq_users_supabase_user_id", "users", ["supabase_user_id"]
    )
