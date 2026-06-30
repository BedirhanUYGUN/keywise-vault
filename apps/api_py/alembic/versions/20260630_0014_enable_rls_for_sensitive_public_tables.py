"""enable rls for sensitive public tables

Revision ID: 20260630_0014
Revises: 20260606_0013
Create Date: 2026-06-30 00:00:00.000000
"""

from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = "20260630_0014"
down_revision: Union[str, None] = "20260606_0013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


SENSITIVE_PUBLIC_TABLES = (
    "email_verification_tokens",
    "password_reset_tokens",
    "project_vault_keys",
    "user_vault_profiles",
)


def upgrade() -> None:
    for table_name in SENSITIVE_PUBLIC_TABLES:
        op.execute(f"ALTER TABLE public.{table_name} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    # Do not disable RLS in downgrade; leaving it enabled is the safer state for
    # exposed Supabase schemas.
    pass
