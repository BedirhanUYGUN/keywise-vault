import logging
import re
import secrets
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from typing import Optional

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

from app.core.config import get_settings
from app.core.security import get_password_hash
from app.db.repositories.invite_repo import (
    InviteJoin,
    grant_joined_viewer_access,
    join_by_invite,
)
from app.db.repositories.organization_repo import ensure_organization_for_user
from app.db.models import (
    AccountTypeEnum,
    AuditEvent,
    Environment,
    EnvironmentAccess,
    EnvironmentEnum,
    Project,
    ProjectInvite,
    ProjectMember,
    RoleEnum,
    Team,
    User,
)
from app.db.repositories.users_repo import get_user_by_email
from app.db.repositories.users_repo import revoke_all_refresh_tokens_for_user
from app.schemas.auth import (
    RegisterOut,
    RegisterPurposeEnum,
    RegisterRequest,
)
from app.services.project_service import record_invite_join


INVITE_CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+"
INVITE_LENGTH = 12


def _hash_invite_code(value: str) -> str:
    return sha256(value.encode("utf-8")).hexdigest()


def _generate_invite_code(length: int = INVITE_LENGTH) -> str:
    return "".join(secrets.choice(INVITE_CHARSET) for _ in range(length))


def _slugify(value: str) -> str:
    normalized = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return normalized or "workspace"


def _unique_project_slug(db: Session, preferred: str) -> str:
    base = _slugify(preferred)
    candidate = base
    while db.scalar(select(Project.id).where(Project.slug == candidate)):
        suffix = secrets.token_hex(2)
        candidate = f"{base}-{suffix}"
    return candidate


def _create_default_environments(db: Session, project_id):
    for env_name in EnvironmentEnum:
        db.add(
            Environment(
                project_id=project_id,
                name=env_name,
                restricted=(env_name == EnvironmentEnum.prod),
            )
        )
    db.flush()


def _grant_owner_access(db: Session, project_id, user_id):
    envs = (
        db.execute(select(Environment).where(Environment.project_id == project_id)).scalars().all()
    )
    for env in envs:
        db.add(
            EnvironmentAccess(
                environment_id=env.id,
                user_id=user_id,
                can_read=True,
                can_export=True,
            )
        )


def _create_project_with_owner(
    db: Session,
    *,
    user: User,
    project_name: str,
    description: str = "",
) -> Project:
    project = Project(
        slug=_unique_project_slug(db, project_name),
        name=project_name,
        description=description,
        created_by=user.id,
        organization_id=ensure_organization_for_user(db, user).id,
    )
    db.add(project)
    db.flush()

    _create_default_environments(db, project.id)
    db.add(ProjectMember(project_id=project.id, user_id=user.id, role=RoleEnum.admin,
                         can_edit_project=True, can_trash_project=True))
    _grant_owner_access(db, project.id, user.id)
    return project


def _create_project_invite(db: Session, *, project_id, created_by) -> str:
    code = _generate_invite_code()
    code_hash = _hash_invite_code(code)
    while db.scalar(select(ProjectInvite.id).where(ProjectInvite.code_hash == code_hash)):
        code = _generate_invite_code()
        code_hash = _hash_invite_code(code)

    db.add(
        ProjectInvite(
            project_id=project_id,
            code_hash=code_hash,
            created_by=created_by,
            is_active=True,
            max_uses=0,
            used_count=0,
            expires_at=datetime.now(timezone.utc) + timedelta(hours=720),
        )
    )
    return code


def _join_by_invite(db: Session, *, user: User, invite_code: str) -> InviteJoin:
    try:
        return join_by_invite(db, user=user, code=invite_code, defer_email_verification=True)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


def register_with_profile(
    db: Session,
    payload: RegisterRequest,
    background_tasks: Optional[BackgroundTasks] = None,
) -> RegisterOut:
    email = payload.email.strip().lower()
    first_name = payload.firstName.strip()
    last_name = payload.lastName.strip()
    display_name = f"{first_name} {last_name}".strip()

    if not first_name or not last_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="firstName and lastName are required",
        )

    settings = get_settings()
    is_join_flow = (
        payload.purpose == RegisterPurposeEnum.organization and payload.organizationMode == "join"
    )
    # Kayit amaci kalici hesap tipine cevrilir: bireysel kullanici company
    # yuklerini (ekip & erisim, roller, davetler) hic gormez.
    account_type = (
        AccountTypeEnum.personal
        if payload.purpose == RegisterPurposeEnum.personal
        else AccountTypeEnum.company
    )
    if not getattr(settings, "ALLOW_OPEN_REGISTRATION", True) and not is_join_flow:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Open registration is disabled. Use an organization invite.",
        )

    # E-posta dogrulamasi login'i bloke eden bir gate (bkz. email_verification
    # policy). Mail saglayici hic yapilandirilmamissa, asla dogrulanamayacak ve
    # bu yuzden kalici olarak 403 alacak bir kullanici olusturmak yerine kaydi
    # gurultulu sekilde reddet. Boylece sessiz kalici kilit yerine net bir 503.
    from app.services.email_service import is_email_configured

    if not is_email_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "E-posta dogrulama gonderimi su an yapilandirilmamis; "
                "kayit gecici olarak alinamiyor. Lutfen yonetici ile iletisime gecin."
            ),
        )

    existing = get_user_by_email(db, email)
    if existing:
        if not existing.is_active and existing.suspended_at is None:
            existing.password_hash = get_password_hash(payload.password)
            existing.display_name = display_name
            existing.is_active = True
            existing.account_type = account_type
            # Inaktif bir hesabin yeniden kaydi e-posta sahipligini yeniden
            # kanitlamali (e-posta el degistirmis olabilir): dogrulama
            # bayragini sifirla ki asagidaki akis dogrulama mailini yeniden
            # tetiklesin ve login dogrulanana kadar bloke kalsin.
            existing.email_verified = False
            existing.email_verified_at = None
            existing.auth_epoch += 1
            revoke_all_refresh_tokens_for_user(db, str(existing.id))
            db.add(existing)
            db.flush()
            user = existing
        else:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Bu e-posta adresi zaten kayitli. Sifrenizi hatirlamiyorsaniz, giris sayfasindaki 'Sifremi unuttum' secenegini kullanin.",
            )
    else:
        user = None

    if user is None:
        user = User(
            email=email,
            display_name=display_name,
            account_type=account_type,
            password_hash=get_password_hash(payload.password),
            is_active=True,
        )
        db.add(user)
        db.flush()

    # Her kullanici bir organizasyona ait olmali. Davetle katilan kullanici
    # asagida davet edenin organizasyonuna tasinir; simdilik kendi org'unu alir
    # ki hicbir noktada org'suz kullanici olusmasin.
    ensure_organization_for_user(db, user)

    invite_code = None
    membership_role = RoleEnum.admin
    team = None

    if payload.purpose == RegisterPurposeEnum.personal:
        project = _create_project_with_owner(
            db,
            user=user,
            project_name=f"{display_name} Workspace",
            description="Personal workspace",
        )
    elif payload.organizationMode == "create":
        project = _create_project_with_owner(
            db,
            user=user,
            project_name=(payload.organizationName or "").strip(),
            description="Organization workspace",
        )
        invite_code = _create_project_invite(db, project_id=project.id, created_by=user.id)
        db.add(
            AuditEvent(
                actor_user_id=user.id,
                project_id=project.id,
                action="invite_created",
                target_type="project_invite",
                meta={"source": "register", "maxUses": 0, "expiresInHours": 720},
            )
        )
    else:
        joined = _join_by_invite(
            db,
            user=user,
            invite_code=(payload.inviteCode or "").strip(),
        )
        target = joined.target
        team = target if isinstance(target, Team) else None
        project = None if team else target
        membership_role = RoleEnum.member if team else RoleEnum.viewer
        if not joined.pending_verification:
            record_invite_join(db, user, target, "invite")

    db.commit()

    if not user.email_verified:
        from app.services.auth_service import issue_email_verification
        from app.services.email_service import EmailSendError

        try:
            issue_email_verification(db, user, background_tasks=background_tasks)
        except EmailSendError:
            logger.exception("Dogrulama e-postasi gonderilemedi: %s", user.email)

    return RegisterOut(
        userId=str(user.id),
        name=user.display_name,
        email=user.email,
        projectId=project.slug if project else None,
        projectName=project.name if project else None,
        teamName=team.name if team else None,
        membershipRole=membership_role,
        inviteCode=invite_code,
    )
