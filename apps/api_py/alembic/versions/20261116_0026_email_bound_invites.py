"""Bind emailed invites to recipients and allow teams as invite targets."""

from alembic import op
import sqlalchemy as sa


revision = "20261116_0026"
down_revision = "20261116_0025"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("project_invites", sa.Column("recipient_email", sa.String(255), nullable=True))
    op.add_column("project_invites", sa.Column("team_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_project_invites_team_id", "project_invites", "teams", ["team_id"], ["id"], ondelete="CASCADE")
    op.create_index("ix_project_invites_team_id", "project_invites", ["team_id"])
    op.alter_column("project_invites", "project_id", existing_type=sa.Uuid(), nullable=True)
    op.create_check_constraint(
        "ck_project_invites_target", "project_invites",
        "(project_id is not null and team_id is null) or "
        "(project_id is null and team_id is not null and recipient_email is not null and max_uses = 1)",
    )
    op.add_column("users", sa.Column("pending_invite_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_users_pending_invite_id", "users", "project_invites", ["pending_invite_id"], ["id"], ondelete="SET NULL")

    # PostgreSQL now() is shared by the invitation and its audit entry in the
    # same transaction. Old email entries did not store the invitation ID.
    op.execute("""
        WITH evidence AS (
            SELECT i.id,
                   COUNT(*) AS matches,
                   COUNT(*) FILTER (WHERE a.metadata->>'channel' = 'email') AS emails,
                   MAX(lower(trim(a.metadata->>'invitee'))) FILTER (WHERE a.metadata->>'channel' = 'email') AS recipient
            FROM project_invites i
            JOIN audit_events a ON a.project_id = i.project_id
                AND a.actor_user_id IS NOT DISTINCT FROM i.created_by
                AND a.created_at = i.created_at
                AND a.action IN ('invite_created', 'invite_rotated')
            WHERE i.is_active AND i.max_uses = 1 AND i.used_count = 0
            GROUP BY i.id
        )
        UPDATE project_invites i
        SET recipient_email = CASE WHEN e.matches = 1 AND length(e.recipient) BETWEEN 3 AND 255 THEN e.recipient END,
            is_active = COALESCE(
                e.matches = 1 AND (e.emails = 0 OR (length(e.recipient) BETWEEN 3 AND 255 AND position('@' in e.recipient) > 1)), false
            )
        FROM project_invites pending
        LEFT JOIN evidence e ON e.id = pending.id
        WHERE i.id = pending.id AND pending.is_active AND pending.max_uses = 1 AND pending.used_count = 0
    """)


def downgrade():
    op.drop_constraint("fk_users_pending_invite_id", "users", type_="foreignkey")
    op.drop_column("users", "pending_invite_id")
    op.execute("DELETE FROM project_invites WHERE team_id IS NOT NULL")
    op.execute("UPDATE project_invites SET is_active = false WHERE recipient_email IS NOT NULL")
    op.drop_constraint("ck_project_invites_target", "project_invites", type_="check")
    op.alter_column("project_invites", "project_id", existing_type=sa.Uuid(), nullable=False)
    op.drop_index("ix_project_invites_team_id", table_name="project_invites")
    op.drop_constraint("fk_project_invites_team_id", "project_invites", type_="foreignkey")
    op.drop_column("project_invites", "team_id")
    op.drop_column("project_invites", "recipient_email")
