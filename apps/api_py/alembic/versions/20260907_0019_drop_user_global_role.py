"""users.role sutununu dusur (global rol yetki kaynagi olmaktan cikti)

Faz 1'in son adimi. Yetki artik iki yerden gelir:
  - organizasyon sahipligi (`organizations.owner_user_id`)
  - proje uyeligi (`project_members.role`)

`users.role` bu degisiklikten sonra hicbir kararda okunmuyordu; sutunu birakmak
"admin yaptim ama bir sey degismedi" turu yanilgilara ve ileride yanlislikla
yeniden yetki kaynagi haline getirilmesine acik kapi birakirdi.

Not: `RoleEnum` tipi KALIYOR — proje uyelik rollerinde kullanilmaya devam eder.

Revision ID: 20260907_0019
Revises: 20260906_0018
Create Date: 2026-09-07 00:00:00.000000
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = "20260907_0019"
down_revision: Union[str, None] = "20260906_0018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("users")}
    if "role" not in columns:
        return
    op.drop_column("users", "role")


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("users")}
    if "role" in columns:
        return
    # Geri alinirken herkes en dusuk yetkiyle baslar; dogru degeri geri
    # getirmek mumkun degil cunku bilgi silinmisti.
    op.add_column(
        "users",
        sa.Column(
            "role",
            sa.String(length=20),
            nullable=False,
            server_default="viewer",
        ),
    )
