"""Add company teams and per-environment project grants."""

from alembic import op
import sqlalchemy as sa


revision = "20261116_0025"
down_revision = "20261115_0024"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "teams",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("name_key", sa.String(240), nullable=False),
        sa.UniqueConstraint("organization_id", "name_key", name="uq_team_name"),
    )
    op.create_table(
        "team_members",
        sa.Column("team_id", sa.Uuid(), sa.ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    )
    op.create_table(
        "team_grants",
        sa.Column("team_id", sa.Uuid(), sa.ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("environment", sa.String(5), primary_key=True),
        sa.Column("can_edit", sa.Boolean(), nullable=False),
        sa.Column("can_export", sa.Boolean(), nullable=False),
        sa.CheckConstraint("environment in ('local', 'dev', 'prod')", name="ck_team_grant_env"),
    )
    op.create_index("ix_team_members_user_id", "team_members", ["user_id"])
    op.create_index("ix_team_grants_project_id", "team_grants", ["project_id"])
    if op.get_context().dialect.name == "postgresql":
        for table in ("teams", "team_members", "team_grants"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade():
    op.drop_table("team_grants")
    op.drop_table("team_members")
    op.drop_table("teams")
