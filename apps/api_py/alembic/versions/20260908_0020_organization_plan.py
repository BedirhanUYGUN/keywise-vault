"""organizations.plan sutunu (plan/kota altyapisi)

Faz 3 Adim 1. Plan adi burada, sinirlar kodda (`app/services/policies/quota_policy.py`)
tutulur: tek fiyat listesi olan bir urunde plan basina limit tablosu, bakimi
gereken ama karsiligi olmayan bir yonetim yuzeyi acardi.

Mevcut butun organizasyonlar `free` ile baslar; yukseltme su an elle yapilir
(odeme entegrasyonu henuz yok).

Revision ID: 20260908_0020
Revises: 20260907_0019
Create Date: 2026-09-08 00:00:00.000000
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = "20260908_0020"
down_revision: Union[str, None] = "20260907_0019"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("organizations")}
    if "plan" in columns:
        return
    op.add_column(
        "organizations",
        sa.Column(
            "plan",
            sa.String(length=30),
            nullable=False,
            server_default="free",
        ),
    )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("organizations")}
    if "plan" not in columns:
        return
    op.drop_column("organizations", "plan")
