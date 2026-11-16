"""Separate company project operations from environment permissions."""

from alembic import op
import sqlalchemy as sa


revision = "20261116_0027"
down_revision = "20261116_0026"
branch_labels = None
depends_on = None


def upgrade():
    for name in ("can_edit_project", "can_trash_project"):
        op.add_column("project_members", sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.false()))
    # Existing direct company assignments retain the project actions they had.
    op.execute("""
        UPDATE project_members AS pm
        SET can_edit_project = true, can_trash_project = true
        WHERE pm.role IN ('admin', 'member') AND EXISTS (
            SELECT 1 FROM users AS u JOIN projects AS p ON p.organization_id = u.organization_id
            WHERE u.id = pm.user_id AND u.account_type = 'company' AND p.id = pm.project_id
        )
    """)
    op.create_table(
        "team_project_permissions",
        sa.Column("team_id", sa.Uuid(), sa.ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("project_id", sa.Uuid(), sa.ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("can_edit_project", sa.Boolean(), nullable=False),
        sa.Column("can_trash_project", sa.Boolean(), nullable=False),
        sa.CheckConstraint("can_edit_project or can_trash_project", name="ck_team_project_permission_enabled"),
    )
    op.create_index("ix_team_project_permissions_project_id", "team_project_permissions", ["project_id"])
    if op.get_context().dialect.name == "postgresql":
        op.execute("ALTER TABLE team_project_permissions ENABLE ROW LEVEL SECURITY")


def downgrade():
    op.drop_table("team_project_permissions")
    op.drop_column("project_members", "can_trash_project")
    op.drop_column("project_members", "can_edit_project")
