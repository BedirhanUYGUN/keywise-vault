"""kiraci siniri: organizations tablosu + users/projects baglantisi

Faz 1 Adim 1. Mevcut veri tek kiracili varsayimla yazilmisti; burada her
proje bir sahibe, her sahip bir organizasyona baglanir.

Backfill kurali (belirsizlikte DURUR, tahmin etmez):
  1. Her projenin sahibi = en eski `admin` rollu uyesi; yoksa `created_by`.
  2. Ayni sahibin tum projeleri tek organizasyona girer.
  3. Sahip olmayan kullanici, uyesi oldugu projelerin organizasyonuna girer.
  4. Bir kullanici BIRDEN COK organizasyonun projesinde uyeyse migration
     HATA verir ve o kullanicilari listeler. Boyle bir durumda karar insana
     aittir; migration kendi basina birini secmez.
  5. Hicbir projeye ait olmayan kullanici kendi tek kisilik organizasyonunu alir.

Revision ID: 20260906_0018
Revises: 20260903_0017
Create Date: 2026-09-06 00:00:00.000000
"""

import re
import uuid
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = "20260906_0018"
down_revision: Union[str, None] = "20260903_0017"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (value or "").lower()).strip("-")
    return slug[:80] or "org"


def _benzersiz_slug(taban: str, kullanilan: set) -> str:
    slug = taban
    n = 2
    while slug in kullanilan:
        slug = f"{taban}-{n}"[:100]
        n += 1
    kullanilan.add(slug)
    return slug


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if "organizations" not in inspector.get_table_names():
        op.create_table(
            "organizations",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("name", sa.String(length=255), nullable=False),
            sa.Column("slug", sa.String(length=100), nullable=False, unique=True),
            sa.Column("owner_user_id", sa.Uuid(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
        )
        op.create_foreign_key(
            "fk_organizations_owner_user_id",
            "organizations",
            "users",
            ["owner_user_id"],
            ["id"],
            ondelete="SET NULL",
        )

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "organization_id" not in user_cols:
        op.add_column("users", sa.Column("organization_id", sa.Uuid(), nullable=True))
        op.create_index("ix_users_organization_id", "users", ["organization_id"])
        op.create_foreign_key(
            "fk_users_organization_id",
            "users",
            "organizations",
            ["organization_id"],
            ["id"],
            ondelete="RESTRICT",
        )

    project_cols = {c["name"] for c in inspector.get_columns("projects")}
    if "organization_id" not in project_cols:
        op.add_column("projects", sa.Column("organization_id", sa.Uuid(), nullable=True))
        op.create_index("ix_projects_organization_id", "projects", ["organization_id"])
        op.create_foreign_key(
            "fk_projects_organization_id",
            "projects",
            "organizations",
            ["organization_id"],
            ["id"],
            ondelete="RESTRICT",
        )

    _backfill(bind)


def _backfill(bind) -> None:
    kullanicilar = {
        row.id: row
        for row in bind.execute(
            sa.text("SELECT id, email, display_name FROM users")
        ).fetchall()
    }
    if not kullanicilar:
        return

    projeler = bind.execute(
        sa.text("SELECT id, slug, name, created_by FROM projects")
    ).fetchall()

    # --- 1) Her projenin sahibi ---------------------------------------------
    proje_sahibi = {}
    for proje in projeler:
        sahip = bind.execute(
            sa.text(
                "SELECT user_id FROM project_members "
                "WHERE project_id = :pid AND role = 'admin' "
                "ORDER BY created_at ASC LIMIT 1"
            ),
            {"pid": proje.id},
        ).scalar()
        if sahip is None:
            sahip = proje.created_by
        if sahip is not None and sahip in kullanicilar:
            proje_sahibi[proje.id] = sahip

    # --- 2) Sahip basina bir organizasyon -----------------------------------
    kullanilan_slugler = {
        row[0] for row in bind.execute(sa.text("SELECT slug FROM organizations")).fetchall()
    }
    org_id_by_sahip = {}

    def _org_olustur(user_id) -> uuid.UUID:
        if user_id in org_id_by_sahip:
            return org_id_by_sahip[user_id]
        kullanici = kullanicilar[user_id]
        yerel = (kullanici.email or "").split("@")[0]
        ad = kullanici.display_name or yerel or "Organizasyon"
        org_id = uuid.uuid4()
        bind.execute(
            sa.text(
                "INSERT INTO organizations (id, name, slug, owner_user_id) "
                "VALUES (:id, :name, :slug, :owner)"
            ),
            {
                "id": org_id,
                "name": ad,
                "slug": _benzersiz_slug(_slugify(yerel or ad), kullanilan_slugler),
                "owner": user_id,
            },
        )
        org_id_by_sahip[user_id] = org_id
        return org_id

    for sahip in dict.fromkeys(proje_sahibi.values()):
        _org_olustur(sahip)

    # --- 3) Projeleri organizasyona bagla -----------------------------------
    for proje_id, sahip in proje_sahibi.items():
        bind.execute(
            sa.text("UPDATE projects SET organization_id = :org WHERE id = :pid"),
            {"org": org_id_by_sahip[sahip], "pid": proje_id},
        )

    # Sahibi cozulemeyen proje varsa (uyesi ve created_by'i olmayan) sessizce
    # birakma; insan karari gerekir.
    sahipsiz = bind.execute(
        sa.text("SELECT slug FROM projects WHERE organization_id IS NULL")
    ).fetchall()
    if sahipsiz:
        raise RuntimeError(
            "Sahibi belirlenemeyen proje(ler) var, migration durdu: "
            + ", ".join(r[0] for r in sahipsiz)
            + ". Bu projelere bir admin uye atayin veya silin, sonra tekrar calistirin."
        )

    # --- 4) Sahipleri kendi organizasyonlarina ata --------------------------
    for sahip, org_id in org_id_by_sahip.items():
        bind.execute(
            sa.text("UPDATE users SET organization_id = :org WHERE id = :uid"),
            {"org": org_id, "uid": sahip},
        )

    # --- 5) Kalan kullanicilar ----------------------------------------------
    belirsiz = []
    for user_id, kullanici in kullanicilar.items():
        if user_id in org_id_by_sahip:
            continue

        org_idleri = {
            row[0]
            for row in bind.execute(
                sa.text(
                    "SELECT DISTINCT p.organization_id FROM project_members pm "
                    "JOIN projects p ON p.id = pm.project_id "
                    "WHERE pm.user_id = :uid AND p.organization_id IS NOT NULL"
                ),
                {"uid": user_id},
            ).fetchall()
        }

        if len(org_idleri) > 1:
            belirsiz.append(kullanici.email)
            continue

        hedef = org_idleri.pop() if org_idleri else _org_olustur(user_id)
        bind.execute(
            sa.text("UPDATE users SET organization_id = :org WHERE id = :uid"),
            {"org": hedef, "uid": user_id},
        )

    if belirsiz:
        raise RuntimeError(
            "Birden cok organizasyonun projesinde uye olan kullanici(lar) var, "
            "migration durdu: " + ", ".join(sorted(belirsiz)) + ". "
            "Faz 1'de bir kullanici tek organizasyona aittir; bu kisileri hangi "
            "organizasyonda birakacaginiza karar verip fazla uyelikleri kaldirin."
        )

    kalan = bind.execute(
        sa.text("SELECT count(*) FROM users WHERE organization_id IS NULL")
    ).scalar()
    if kalan:
        raise RuntimeError(
            f"{kalan} kullanici organizasyona baglanamadi; migration durdu."
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    project_cols = {c["name"] for c in inspector.get_columns("projects")}
    if "organization_id" in project_cols:
        op.drop_constraint("fk_projects_organization_id", "projects", type_="foreignkey")
        op.drop_index("ix_projects_organization_id", table_name="projects")
        op.drop_column("projects", "organization_id")

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "organization_id" in user_cols:
        op.drop_constraint("fk_users_organization_id", "users", type_="foreignkey")
        op.drop_index("ix_users_organization_id", table_name="users")
        op.drop_column("users", "organization_id")

    if "organizations" in inspector.get_table_names():
        op.drop_constraint(
            "fk_organizations_owner_user_id", "organizations", type_="foreignkey"
        )
        op.drop_table("organizations")
