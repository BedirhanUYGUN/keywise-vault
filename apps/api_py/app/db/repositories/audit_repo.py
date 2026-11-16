import logging
from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.core.logging import redact_sensitive_data
from app.db.models import AccountTypeEnum, AuditEvent, Environment, Project, Secret, User
from app.db.repositories.membership_repo import environment_permission
from app.db.repositories.organization_repo import company_admin_organization

logger = logging.getLogger(__name__)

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


def _safe_to_uuid(value: Optional[str]) -> Optional[UUID]:
    """UUID'e cevir; cevrilemiyorsa None don (firlatma).

    Audit yazimi, bir id beklenmedik sekilde UUID degilse parent transaction'i
    (ve dolayisiyla gecerli is mutasyonunu) 500 ile cokertmemeli. Ham deger
    cagiran tarafindan metadata'ya yazilir, kolon None birakilir.
    """
    if not value:
        return None
    try:
        return UUID(str(value))
    except (ValueError, AttributeError, TypeError):
        return None


def _resolve_project_id(db: Session, project_identifier: str) -> Optional[UUID]:
    try:
        project_uuid = _to_uuid(project_identifier)
    except ValueError:
        project_uuid = None

    if project_uuid is not None:
        existing = db.scalar(select(Project.id).where(Project.id == project_uuid).execution_options(include_trashed=True))
        if existing is not None:
            return existing

    return db.scalar(select(Project.id).where(Project.slug == project_identifier).execution_options(include_trashed=True))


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

    # Id'leri savunmaci cevir: gecersiz bir id, is mutasyonu zaten staged iken
    # add_audit_event'i (ve onunla birlikte tum istegi) 500 ile cokertmesin.
    actor_uuid = _safe_to_uuid(actor_user_id)
    target_uuid = _safe_to_uuid(target_id)
    if actor_user_id and actor_uuid is None:
        logger.warning("audit: gecersiz actor_user_id=%r action=%s", actor_user_id, action)
        if isinstance(redacted_metadata, dict):
            redacted_metadata.setdefault("actorUserIdRaw", str(actor_user_id))
    if target_id and target_uuid is None:
        logger.warning("audit: gecersiz target_id=%r action=%s", target_id, action)
        if isinstance(redacted_metadata, dict):
            redacted_metadata.setdefault("targetIdRaw", str(target_id))

    project_id = None
    if project_slug:
        project_id = _resolve_project_id(db, project_slug)
        if project_id is None:
            # Slug acikca verildi ama proje cozumlenemedi: olayi yine de yaz
            # (audit kaybolmamali) ama orphan satiri loglayarak teshis edilebilir
            # kil (programlama/veri hatasi sinyali).
            logger.warning(
                "audit: project cozumlenemedi slug=%r action=%s (orphan audit row)",
                project_slug,
                action,
            )

    event = AuditEvent(
        actor_user_id=actor_uuid,
        project_id=project_id,
        action=action,
        target_type=target_type,
        target_id=target_uuid,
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
            "projectId": slug or (event.meta or {}).get("slug") or "unknown",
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
        project_events = AuditEvent.project_id.in_(project_ids)
        account_type = db.scalar(select(User.account_type).where(User.id == user_uuid))
        if account_type == AccountTypeEnum.company and company_admin_organization(db, user_uuid) is None:
            visible_secret = (
                select(Secret.id).join(Environment, Environment.id == Secret.environment_id)
                .where(
                    Secret.id == AuditEvent.target_id, Secret.project_id == Project.id,
                    environment_permission(user_uuid, None),
                ).correlate(Project, AuditEvent).exists()
            )
            project_events = and_(project_events, or_(AuditEvent.target_type != "secret", visible_secret))
        conditions.append(project_events)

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
    organization_id=None,
) -> List[Dict]:
    query = (
        select(AuditEvent, User.email, Project.slug)
        .join(User, User.id == AuditEvent.actor_user_id, isouter=True)
        .join(Project, Project.id == AuditEvent.project_id, isouter=True)
    )

    # Kiraci siniri: yalnizca bu organizasyonun projelerine ait olaylar ve
    # projesiz olaylarda yalnizca bu organizasyonun kullanicilarinin eylemleri.
    if organization_id is None:
        return []
    query = query.where(
        or_(
            Project.organization_id == organization_id,
            and_(
                AuditEvent.project_id.is_(None),
                User.organization_id == organization_id,
            ),
        )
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

    rows = db.execute(query.order_by(AuditEvent.created_at.desc()).limit(200).execution_options(include_trashed=True)).all()
    return _audit_rows_to_output(rows)
