"""secrets tablosuna kaynak/runbook isaretcisi ekle

Revision ID: 20260903_0017
Revises: 20260902_0016
Create Date: 2026-09-03 00:00:00.000000
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = "20260903_0017"
down_revision: Union[str, None] = "20260902_0016"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # "Bu anahtar nerede kullaniliyor" isaretcisi (Kapsam genisletme plani Adim 4).
    # Runbook'lar Keywise'a tasinmaz; kayit yalnizca onlara isaret eder.
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("secrets")}
    if "source_ref" in columns:
        return
    op.add_column("secrets", sa.Column("source_ref", sa.String(length=300), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("secrets")}
    if "source_ref" not in columns:
        return
    op.drop_column("secrets", "source_ref")
