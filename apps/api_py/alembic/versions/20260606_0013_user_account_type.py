"""add user account_type column (personal | company)

Revision ID: 20260606_0013
Revises: 20260525_0012
Create Date: 2026-06-06 00:01:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "20260606_0013"
down_revision: Union[str, None] = "20260525_0012"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Mevcut tum kullanicilar bireysel sayilir (2026-06 karari); yeni
    # kayitlar registration purpose secimine gore yazilir.
    op.add_column(
        "users",
        sa.Column(
            "account_type",
            sa.Enum("personal", "company", name="account_type", native_enum=False),
            nullable=False,
            server_default="personal",
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "account_type")
