"""Add serialized admission and public-only normalized SQL search keys.

Revision ID: 20261109_0023
Revises: 20261109_0022
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261109_0023"
down_revision = "20261109_0022"
branch_labels = None
depends_on = None

SEARCH_COLUMNS = ("search_document", "search_host", "search_permissions", "search_resource")


def _keys(row, tags):
    # Freeze this migration's normalization; it must not drift with app updates.
    context = row["context"] or {}
    values = [str(row["id"]), row["name"], row["provider"], row["key_name"], *tags]
    values.extend(context.get(key, "") for key in ("description", "resource", "serverName", "host"))
    values.extend(context.get("permissions", []))
    for project in context.get("hostedProjects", []):
        values.extend(project.get(key, "") for key in ("name", "path", "url"))
    return {
        "search_document": "\n".join(
            " ".join(value.split()).casefold() for value in values if isinstance(value, str)
        ),
        "search_host": context.get("host", "").casefold(),
        "search_permissions": "\n"
        + "\n".join(item.casefold() for item in context.get("permissions", []))
        + "\n",
        "search_resource": context.get("resource", "").casefold(),
    }


def upgrade():
    op.add_column("organizations", sa.Column("secret_write_window_at", sa.DateTime(timezone=True)))
    op.add_column(
        "organizations",
        sa.Column("secret_write_window_count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_table("resource_admission", sa.Column("id", sa.Integer(), primary_key=True))
    mutex = sa.table("resource_admission", sa.column("id", sa.Integer()))
    op.get_bind().execute(mutex.insert().values(id=1))
    for name in SEARCH_COLUMNS:
        op.add_column("secrets", sa.Column(name, sa.Text(), nullable=False, server_default=""))
    secrets = sa.table(
        "secrets",
        sa.column("id", sa.Uuid()),
        sa.column("name", sa.Text()),
        sa.column("provider", sa.Text()),
        sa.column("key_name", sa.Text()),
        sa.column("context", JSONB()),
        *(sa.column(name, sa.Text()) for name in SEARCH_COLUMNS),
    )
    tags = sa.table("secret_tags", sa.column("secret_id", sa.Uuid()), sa.column("tag", sa.Text()))
    connection = op.get_bind()
    cursor = None
    while True:
        query = (
            sa.select(
                secrets.c.id,
                secrets.c.name,
                secrets.c.provider,
                secrets.c.key_name,
                secrets.c.context,
            )
            .order_by(secrets.c.id)
            .limit(100)
        )
        if cursor is not None:
            query = query.where(secrets.c.id > cursor)
        rows = connection.execute(query).mappings().all()
        if not rows:
            break
        tag_map = {}
        for secret_id, tag in connection.execute(
            sa.select(tags.c.secret_id, tags.c.tag).where(
                tags.c.secret_id.in_([row["id"] for row in rows])
            )
        ):
            tag_map.setdefault(secret_id, []).append(tag)
        for row in rows:
            connection.execute(
                secrets.update()
                .where(secrets.c.id == row["id"])
                .values(**_keys(row, tag_map.get(row["id"], [])))
            )
        cursor = rows[-1]["id"]


def downgrade():
    for name in reversed(SEARCH_COLUMNS):
        op.drop_column("secrets", name)
    op.drop_table("resource_admission")
    op.drop_column("organizations", "secret_write_window_count")
    op.drop_column("organizations", "secret_write_window_at")
