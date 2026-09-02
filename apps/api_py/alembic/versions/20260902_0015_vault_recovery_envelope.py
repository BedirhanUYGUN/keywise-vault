"""vault profile recovery envelope (ADR-009 tek sifre modeli)

Revision ID: 20260902_0015
Revises: 20260630_0014
Create Date: 2026-09-02 00:00:00.000000
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = "20260902_0015"
down_revision: Union[str, None] = "20260630_0014"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Private key'in kurtarma anahtariyla sarili ikinci kopyasi (JSON, sifreli).
    # zkn-v1 profillerde NULL kalir; ilk login'deki migrasyon doldurur.
    op.add_column(
        "user_vault_profiles",
        sa.Column("recovery_envelope", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("user_vault_profiles", "recovery_envelope")
