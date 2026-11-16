from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.models import Project, Secret, TrashEntry


def list_entries(db: Session, organization_id, requester_id=None):
    query = select(TrashEntry).where(TrashEntry.organization_id == organization_id)
    if requester_id is not None:
        query = query.where(TrashEntry.requested_by_id == requester_id)
    else:
        # A project in the queue stands in for its records until it is restored.
        query = query.join(Project, Project.id == TrashEntry.project_id).where(
            TrashEntry.status == "pending",
            (TrashEntry.kind == "project") | Project.trashed_at.is_(None),
        ).execution_options(include_trashed=True)
    return list(db.scalars(query.order_by(TrashEntry.requested_at.desc(), TrashEntry.id)))


def find_entry(db: Session, organization_id, entry_id):
    return db.scalar(
        select(TrashEntry)
        .where(TrashEntry.organization_id == organization_id, TrashEntry.id == entry_id)
        .execution_options(populate_existing=True)
    )


def get_project(db: Session, project_id, *, include_trashed=False):
    return db.scalar(
        select(Project).where(Project.id == project_id)
        .execution_options(include_trashed=include_trashed, populate_existing=True)
    )


def get_secret(db: Session, secret_id, *, include_trashed=False):
    return db.scalar(
        select(Secret).where(Secret.id == secret_id)
        .execution_options(include_trashed=include_trashed, populate_existing=True)
    )


def purge_child_entries(db: Session, entry: TrashEntry, now):
    db.execute(
        update(TrashEntry)
        .where(
            TrashEntry.organization_id == entry.organization_id,
            TrashEntry.project_id == entry.project_id,
            TrashEntry.kind == "secret",
            TrashEntry.status == "pending",
        )
        .values(status="purged", reviewed_at=now)
    )
