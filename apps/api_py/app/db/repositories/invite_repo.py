"""Project invite veri erisimi.

Sadece veri erisim katmanidir: `db.commit()` cagrisi yapilmaz; commit/rollback
hizmet veya route katmaninda yapilir.
"""

from datetime import datetime, timedelta, timezone
from dataclasses import dataclass
from hashlib import sha256
import secrets
from typing import Dict, List, Optional

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.models import (
    AccountTypeEnum,
    Environment,
    EnvironmentAccess,
    Project,
    ProjectInvite,
    ProjectMember,
    RoleEnum,
    Team,
    TeamMember,
    User,
)
from app.db.repositories.domain_repo import (
    _to_uuid,
    resolve_project_id,
)


INVITE_CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+"
INVITE_LENGTH = 12


@dataclass(frozen=True)
class InviteJoin:
    target: Project | Team
    pending_verification: bool = False


def _generate_invite_code(length: int = INVITE_LENGTH) -> str:
    return "".join(secrets.choice(INVITE_CHARSET) for _ in range(length))


def _hash_invite_code(value: str) -> str:
    return sha256(value.encode("utf-8")).hexdigest()


def _project_invite_to_out(invite: ProjectInvite) -> Dict:
    return {
        "id": str(invite.id),
        "projectId": str(invite.project_id),
        "isActive": invite.is_active,
        "maxUses": invite.max_uses,
        "usedCount": invite.used_count,
        "expiresAt": invite.expires_at,
        "lastUsedAt": invite.last_used_at,
        "createdAt": invite.created_at,
        "codePreview": "hidden",
    }


def _is_project_admin(db: Session, user_id: str, project_slug: str) -> bool:
    from app.db.repositories.project_repo import can_manage_project

    project_id = resolve_project_id(db, project_slug)
    return project_id is not None and can_manage_project(db, user_id, str(project_id))


def list_project_invites_for_admin(
    db: Session, user_id: str, project_slug: str
) -> Optional[List[Dict]]:
    if not _is_project_admin(db, user_id, project_slug):
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return []

    invites = (
        db.execute(
            select(ProjectInvite)
            .where(ProjectInvite.project_id == project_id)
            .order_by(ProjectInvite.created_at.desc())
            .limit(100)
        )
        .scalars()
        .all()
    )
    return [_project_invite_to_out(inv) for inv in invites]


def create_project_invite_for_admin(
    db: Session,
    *,
    user_id: str,
    project_slug: str,
    expires_in_hours: Optional[int] = 720,
    max_uses: Optional[int] = 0,
    recipient_email: str | None = None,
) -> Optional[Dict]:
    if not _is_project_admin(db, user_id, project_slug):
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return None

    invite, code = create_invite_record(
        db, project_id=project_id, created_by=_to_uuid(user_id),
        expires_in_hours=expires_in_hours, max_uses=max(max_uses or 0, 0),
        recipient_email=recipient_email,
    )
    out = _project_invite_to_out(invite)
    out["code"] = code
    return out


def create_invite_record(db, *, created_by, expires_in_hours, max_uses,
                         project_id=None, team_id=None, recipient_email=None):

    expires_at = None
    if expires_in_hours and expires_in_hours > 0:
        expires_at = datetime.now(timezone.utc) + timedelta(hours=expires_in_hours)

    code = _generate_invite_code()
    code_hash = _hash_invite_code(code)
    while db.scalar(select(ProjectInvite.id).where(ProjectInvite.code_hash == code_hash)):
        code = _generate_invite_code()
        code_hash = _hash_invite_code(code)

    invite = ProjectInvite(
        project_id=project_id,
        team_id=team_id,
        recipient_email=recipient_email.strip().lower() if recipient_email else None,
        code_hash=code_hash,
        created_by=created_by,
        is_active=True,
        max_uses=max_uses,
        used_count=0,
        expires_at=expires_at,
    )
    db.add(invite)
    db.flush()
    return invite, code


def revoke_pending_team_invites(db, team_ids, recipient_emails):
    db.execute(update(ProjectInvite).where(
        ProjectInvite.team_id.in_(team_ids),
        ProjectInvite.recipient_email.in_(recipient_emails),
        ProjectInvite.is_active.is_(True),
        ProjectInvite.used_count == 0,
    ).values(is_active=False))


def revoke_project_invite_for_admin(
    db: Session, user_id: str, project_slug: str, invite_id: str
) -> Optional[bool]:
    if not _is_project_admin(db, user_id, project_slug):
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return False

    invite = db.scalar(
        select(ProjectInvite).where(
            ProjectInvite.id == _to_uuid(invite_id),
            ProjectInvite.project_id == project_id,
        )
    )
    if not invite:
        return False

    invite.is_active = False
    db.add(invite)
    db.flush()
    return True


def rotate_project_invite_for_admin(
    db: Session,
    *,
    user_id: str,
    project_slug: str,
    expires_in_hours: Optional[int] = 720,
    max_uses: Optional[int] = 0,
) -> Optional[Dict]:
    if not _is_project_admin(db, user_id, project_slug):
        return None

    project_id = resolve_project_id(db, project_slug)
    if not project_id:
        return None

    active_invites = (
        db.execute(
            select(ProjectInvite).where(
                ProjectInvite.project_id == project_id,
                ProjectInvite.is_active.is_(True),
            )
        )
        .scalars()
        .all()
    )
    for invite in active_invites:
        invite.is_active = False
        db.add(invite)
    db.flush()

    return create_project_invite_for_admin(
        db,
        user_id=user_id,
        project_slug=project_slug,
        expires_in_hours=expires_in_hours,
        max_uses=max_uses,
    )


# ---------------------------------------------------------------------------
# Davet kabul etme (kayit akisi ve mevcut kullanici ortak kullanir)
# ---------------------------------------------------------------------------


def _organization_is_empty(db: Session, organization_id, except_user_id) -> bool:
    """Organizasyonda hic proje ve baska kullanici var mi.

    Yeni acilmis tek kisilik bir hesap "bos"tur; davet kabul edip baska bir
    organizasyona gecmesi kimseyi veri kaybina ugratmaz.
    """
    if organization_id is None:
        return True
    proje_var = db.scalar(
        select(Project.id).where(Project.organization_id == organization_id).limit(1).execution_options(include_trashed=True)
    )
    if proje_var:
        return False
    if db.scalar(select(Team.id).where(Team.organization_id == organization_id).limit(1)):
        return False
    baska_kullanici = db.scalar(
        select(User.id)
        .where(User.organization_id == organization_id, User.id != except_user_id)
        .limit(1)
    )
    return baska_kullanici is None


def _assert_target_org_has_room(db: Session, organization_id) -> None:
    """Hedef organizasyonda uye kotasi kaldi mi (yoksa ValueError)."""
    from app.services.policies.quota_policy import QuotaPolicy

    from app.core.errors import QuotaExceededAppError

    try:
        QuotaPolicy(db).assert_can_add_member(organization_id)
    except QuotaExceededAppError as exc:
        raise ValueError(exc.public_message) from exc


def join_by_invite(
    db: Session, *, user: User, code: str = "", defer_email_verification: bool = False,
    verified_with_token: bool = False,
) -> InviteJoin:
    """Validate and apply one invitation. Email-bound signups reserve no access before verification."""
    if verified_with_token:
        condition = ProjectInvite.id == user.pending_invite_id
    else:
        normalized = code.strip()
        if len(normalized) != INVITE_LENGTH:
            raise ValueError("Davet kodu geçersiz")
        condition = ProjectInvite.code_hash == _hash_invite_code(normalized)

    statement = select(ProjectInvite).where(condition, ProjectInvite.is_active.is_(True))
    invite = db.scalar(statement)
    if invite is None:
        raise ValueError("Davet kodu geçersiz")
    target = db.get(Team, invite.team_id) if invite.team_id else db.get(Project, invite.project_id)
    if target is None:
        raise ValueError("Davetin bağlı olduğu proje veya ekip bulunamadı")
    if invite.recipient_email and target.organization_id is not None:
        from app.services.policies.resource_budget_policy import ResourceBudgetPolicy

        ResourceBudgetPolicy(db).lock(target.organization_id)

    # Serialize this user's joins too: parallel invitations must not migrate one
    # empty identity into two different tenants.
    user = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    if user is None or not user.is_active or user.suspended_at is not None:
        raise ValueError("Davet kodu geçersiz")
    invite = db.scalar(statement.with_for_update().execution_options(populate_existing=True))
    if not invite:
        raise ValueError("Davet kodu geçersiz")
    if verified_with_token and user.pending_invite_id != invite.id:
        raise ValueError("Davet artık doğrulama beklemiyor")
    if invite.recipient_email and user.email.strip().lower() != invite.recipient_email:
        raise PermissionError("Bu davet başka bir e-posta adresine bağlı. Davetin gönderildiği hesapla giriş yapın.")
    verified_address = user.email_verified and user.email_verified_at is not None
    if invite.recipient_email and not (verified_address or defer_email_verification or verified_with_token):
        raise PermissionError("Daveti kabul etmek için e-posta adresinizi doğrulayın.")

    now = datetime.now(timezone.utc)
    if invite.expires_at:
        expires_at = invite.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at <= now:
            raise ValueError("Davet kodunun süresi dolmuş")
    if invite.team_id:
        target = db.get(Team, invite.team_id, populate_existing=True)
        existing = db.get(TeamMember, (invite.team_id, user.id))
    else:
        target = db.get(Project, invite.project_id, populate_existing=True)
        existing = db.scalar(select(ProjectMember).where(
            ProjectMember.project_id == invite.project_id, ProjectMember.user_id == user.id,
        ))
    if target is None:
        raise ValueError("Davetin bağlı olduğu proje veya ekip bulunamadı")
    if invite.max_uses > 0 and invite.used_count >= invite.max_uses:
        if existing and not invite.recipient_email:
            return InviteJoin(target)
        raise ValueError("Davet kodu kullanım sınırına ulaşmış")

    # Kiraci siniri: bir kullanici tam olarak bir organizasyona aittir. Baska
    # bir organizasyona gecis, ancak mevcut hesap bombosken guvenlidir; aksi
    # halde kendi projelerine erisimini kaybederdi.
    organization_id = target.organization_id
    moving = organization_id is not None and organization_id != user.organization_id
    if moving:
        # Hedef organizasyonun uye kotasi dolu ise katilim reddedilir; aksi
        # halde plan siniri davet uzerinden sessizce asilabilirdi.
        _assert_target_org_has_room(db, organization_id)
        if not _organization_is_empty(db, user.organization_id, user.id):
            raise PermissionError(
                "Bu davet başka bir organizasyona ait. Mevcut hesabınızda projeler "
                "veya ekip arkadaşlarınız olduğu için taşınamazsınız; bu ekip için "
                "ayrı bir hesap açın."
            )
    if invite.recipient_email and defer_email_verification and not verified_address:
        user.pending_invite_id = invite.id
        return InviteJoin(target, pending_verification=True)

    if moving:
        user.organization_id = organization_id
        user.company_admin = False
        # Bir ekibe katilan kisi bireysel gorunumde kalmasin; ekip ekranlarini
        # gormeli. Geri donusu yok, ekip uyeligi kalicidir.
        user.account_type = AccountTypeEnum.company
        db.add(user)
        db.flush()

    if not existing:
        if invite.team_id:
            db.add(TeamMember(team_id=invite.team_id, user_id=user.id))
        else:
            db.add(ProjectMember(project_id=invite.project_id, user_id=user.id, role=RoleEnum.viewer))
            grant_joined_viewer_access(db, invite.project_id, user.id)
    elif not invite.recipient_email:
        return InviteJoin(target)
    invite.used_count += 1
    invite.last_used_at = now
    if user.pending_invite_id == invite.id:
        user.pending_invite_id = None
    db.add(invite)
    db.flush()
    return InviteJoin(target)


def grant_joined_viewer_access(db: Session, project_id, user_id) -> None:
    """Davetle katilana varsayilan ortam erisimi: kisitli olmayanlari okuyabilir."""
    envs = (
        db.execute(select(Environment).where(Environment.project_id == project_id)).scalars().all()
    )
    for env in envs:
        db.add(
            EnvironmentAccess(
                environment_id=env.id,
                user_id=user_id,
                can_read=not env.restricted,
                can_export=False,
            )
        )
