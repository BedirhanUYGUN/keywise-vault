from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.logging import redact_sensitive_data
from app.db.models import AuditEvent, Project, User

_AUDIT_SAFE_METADATA_KEYS = {
    "secretName",
    "keyName",
    "name",
    "slug",
    "role",
    "environment",
    "projectId",
    "algorithm",
    "changedFields",
    "canRead",
    "canExport",
    "isActive",
}


def _to_uuid(value: str) -> UUID:
    return UUID(value)


def _resolve_project_id(db: Session, project_identifier: str) -> Optional[UUID]:
    try:
        project_uuid = _to_uuid(project_identifier)
    except ValueError:
        project_uuid = None

    if project_uuid is not None:
        existing = db.scalar(select(Project.id).where(Project.id == project_uuid))
        if existing is not None:
            return existing

    return db.scalar(select(Project.id).where(Project.slug == project_identifier))


def add_audit_event(
    db: Session,
    *,
    actor_user_id: Optional[str],
    project_slug: Optional[str],
    action: str,
    target_type: str,
    target_id: Optional[str] = None,
    metadata: Optional[Dict] = None,
) -> None:
    """Stage an audit event in the current transaction.

    This function only flushes. The route/service that performs the business
    mutation must commit or roll back the surrounding transaction.
    """
    raw_metadata = metadata or {}
    redacted_metadata = redact_sensitive_data(raw_metadata)
    if isinstance(redacted_metadata, dict):
        for key in _AUDIT_SAFE_METADATA_KEYS:
            if key in raw_metadata:
                redacted_metadata[key] = raw_metadata[key]

    project_id = _resolve_project_id(db, project_slug) if project_slug else None
    event = AuditEvent(
        actor_user_id=_to_uuid(actor_user_id) if actor_user_id else None,
        project_id=project_id,
        action=action,
        target_type=target_type,
        target_id=_to_uuid(target_id) if target_id else None,
        meta=redacted_metadata,
    )
    db.add(event)
    db.flush()


def get_secret_last_copied_at(db: Session, secret_id: UUID) -> Optional[datetime]:
    return db.scalar(
        select(AuditEvent.created_at)
        .where(
            AuditEvent.action == "secret_copied",
            AuditEvent.target_id == secret_id,
        )
        .order_by(AuditEvent.created_at.desc())
        .limit(1)
    )


def get_secret_last_copied_map(
    db: Session, secret_ids: List[UUID]
) -> Dict[UUID, datetime]:
    if not secret_ids:
        return {}

    rows = db.execute(
        select(
            AuditEvent.target_id,
            func.max(AuditEvent.created_at).label("last_copied"),
        )
        .where(
            AuditEvent.action == "secret_copied",
            AuditEvent.target_id.in_(secret_ids),
        )
        .group_by(AuditEvent.target_id)
    ).all()
    return {target_id: copied_at for target_id, copied_at in rows}


def _audit_rows_to_output(rows) -> List[Dict]:
    return [
        {
            "id": str(event.id),
            "action": event.action,
            "actor": email or "unknown",
            "projectId": slug or "unknown",
            "secretName": (event.meta or {}).get("secretName", ""),
            "occurredAt": event.created_at,
        }
        for event, email, slug in rows
    ]


def list_recent_audit_events(
    db: Session,
    *,
    project_ids_filter: Optional[Any] = None,
    limit: int = 10,
) -> List[Dict]:
    query = (
        select(AuditEvent, User.email, Project.slug)
        .join(User, User.id == AuditEvent.actor_user_id, isouter=True)
        .join(Project, Project.id == AuditEvent.project_id, isouter=True)
    )
    if project_ids_filter is not None:
        query = query.where(AuditEvent.project_id.in_(project_ids_filter))
    rows = db.execute(query.order_by(AuditEvent.created_at.desc()).limit(limit)).all()
    return _audit_rows_to_output(rows)


def list_user_scoped_activity(
    db: Session,
    *,
    user_id: str,
    project_ids: List[UUID],
    limit: int = 10,
    since: Optional[datetime] = None,
) -> List[Dict]:
    """Recent audit events the given user is allowed to see.

    Returns events where either:
      - the event happened on a project the user is a member of, OR
      - the user themselves was the actor (so per-user events like
        ``vault_profile_updated`` or ``password_changed`` show up even
        when they have no project context).

    Sorted by newest first. ``since`` filters strictly newer than the
    given timestamp so the frontend can poll incrementally.
    """
    from sqlalchemy import or_

    user_uuid = _to_uuid(user_id)

    conditions = [AuditEvent.actor_user_id == user_uuid]
    if project_ids:
        conditions.append(AuditEvent.project_id.in_(project_ids))

    query = (
        select(AuditEvent, User.email, Project.slug)
        .join(User, User.id == AuditEvent.actor_user_id, isouter=True)
        .join(Project, Project.id == AuditEvent.project_id, isouter=True)
        .where(or_(*conditions))
    )
    if since is not None:
        query = query.where(AuditEvent.created_at > since)

    rows = db.execute(
        query.order_by(AuditEvent.created_at.desc()).limit(max(1, min(limit, 50)))
    ).all()
    return _audit_rows_to_output(rows)


def list_audit_events(
    db: Session,
    *,
    action: Optional[str] = None,
    project_slug: Optional[str] = None,
    user_email: Optional[str] = None,
    from_dt: Optional[datetime] = None,
    to_dt: Optional[datetime] = None,
) -> List[Dict]:
    query = (
        select(AuditEvent, User.email, Project.slug)
        .join(User, User.id == AuditEvent.actor_user_id, isouter=True)
        .join(Project, Project.id == AuditEvent.project_id, isouter=True)
    )

    if action:
        query = query.where(AuditEvent.action == action)
    if project_slug:
        query = query.where(Project.slug == project_slug)
    if user_email:
        query = query.where(User.email == user_email)
    if from_dt:
        query = query.where(AuditEvent.created_at >= from_dt)
    if to_dt:
        query = query.where(AuditEvent.created_at <= to_dt)

    rows = db.execute(query.order_by(AuditEvent.created_at.desc()).limit(200)).all()
    return _audit_rows_to_output(rows)
