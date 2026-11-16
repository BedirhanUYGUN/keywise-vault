import logging
from typing import List

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.invite_repo import (
    create_project_invite_for_admin,
    list_project_invites_for_admin,
    revoke_project_invite_for_admin,
    rotate_project_invite_for_admin,
)
from app.db.models import Project
from app.db.repositories.domain_repo import resolve_project_id
from app.db.repositories.project_repo import list_managed_organizations_for_user
from app.schemas.projects import (
    InviteAcceptOut,
    InviteAcceptRequest,
    InviteCreateOut,
    InviteCreateRequest,
    InviteEmailOut,
    InviteEmailRequest,
    InviteOut,
    OrganizationSummaryOut,
)
from app.services.project_service import ProjectService
from app.core.rate_limit import check_rate_limit
from app.services.email import EmailSendError
from app.services.email_service import is_email_configured, send_project_invite_email


logger = logging.getLogger(__name__)


router = APIRouter(prefix="/organizations", tags=["organizations"])


@router.get("/managed", response_model=List[OrganizationSummaryOut])
def list_managed_organizations(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return list_managed_organizations_for_user(db, str(user.id))


@router.post("/invites/accept", response_model=InviteAcceptOut, response_model_exclude_unset=True)
def accept_invite(
    payload: InviteAcceptRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Mevcut hesapla davet kabul et.

    Onceden davet yalnizca KAYIT sirasinda kullanilabiliyordu; hesabi olan biri
    ikinci bir projeye katilamiyordu. Kiraci siniri korunur: baska bir
    organizasyona gecis ancak hesap bombosken mumkundur.
    """
    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(
        key=f"invite_accept:{user.id}:{client_ip}", limit=10, window_seconds=300
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Cok fazla deneme yapildi, lutfen biraz sonra tekrar deneyin.",
        )
    return ProjectService(db).accept_invite(actor=user, code=payload.code, background_tasks=background_tasks)


@router.get("/{project_id}/invites", response_model=List[InviteOut])
def list_invites(
    project_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    result = list_project_invites_for_admin(db, str(user.id), project_id)
    if result is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return result


@router.post("/{project_id}/invites", response_model=InviteCreateOut)
def create_invite(
    project_id: str,
    payload: InviteCreateRequest,
    request: Request,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(
        key=f"invite-create:{project_id}:{client_ip}",
        limit=20,
        window_seconds=60,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invite operations. Please try again later.",
        )

    result = create_project_invite_for_admin(
        db,
        user_id=str(user.id),
        project_slug=project_id,
        expires_in_hours=payload.expiresInHours,
        max_uses=payload.maxUses,
    )
    if result is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="invite_created",
        target_type="project_invite",
        metadata={
            "secretName": "Invite",
            "maxUses": payload.maxUses,
            "expiresInHours": payload.expiresInHours,
        },
    )
    db.commit()
    return result


@router.post("/{project_id}/invites/email", response_model=InviteEmailOut)
def invite_by_email(
    project_id: str,
    payload: InviteEmailRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Davet baglantisini e-posta ile gonderir.

    Kod yapistirmak yerine link: alan kisi hesabi varsa giris yapip katilir,
    yoksa kayit ekranina yonlenir. Davet tek kullanimlik uretilir.
    """
    if not is_email_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="E-posta gönderimi yapılandırılmamış; davet kodunu elle paylaşın.",
        )

    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(
        key=f"invite-email:{project_id}:{client_ip}",
        limit=10,
        window_seconds=300,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Çok fazla davet gönderildi, lütfen biraz sonra tekrar deneyin.",
        )

    created = create_project_invite_for_admin(
        db,
        user_id=str(user.id),
        project_slug=project_id,
        expires_in_hours=payload.expiresInHours,
        # E-postayla giden davet tek kisiye aittir; tek kullanimlik uretilir ki
        # ileri gonderilse bile ikinci bir kisiyi ice almasin.
        max_uses=1,
        recipient_email=payload.email,
    )
    if created is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    project_name = _project_display_name(db, project_id)
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="invite_created",
        target_type="project_invite",
        target_id=created["id"],
        metadata={
            "secretName": "Invite",
            "channel": "email",
            "invitee": payload.email,
            "expiresInHours": payload.expiresInHours,
        },
    )
    db.commit()

    # Gonderim arka planda: SMTP yavasligi daveti olusturmayi bloke etmesin.
    background_tasks.add_task(
        _send_invite_email_safely,
        email=payload.email,
        invite_code=created["code"],
        project_name=project_name,
        inviter_name=user.display_name or user.email,
        expire_hours=payload.expiresInHours,
    )
    return {"sent": True, "email": payload.email}


def _project_display_name(db: Session, project_slug: str) -> str:
    """Davet e-postasinda gosterilecek proje adi (slug'a duserse slug)."""
    project_id = resolve_project_id(db, project_slug)
    if project_id is None:
        return project_slug
    project = db.get(Project, project_id)
    return project.name if project else project_slug


def _send_invite_email_safely(**kwargs) -> None:
    try:
        send_project_invite_email(kwargs.pop("email"), **kwargs)
    except EmailSendError:
        logger.exception("Davet e-postasi gonderilemedi")


@router.post("/{project_id}/invites/rotate", response_model=InviteCreateOut)
def rotate_invite(
    project_id: str,
    payload: InviteCreateRequest,
    request: Request,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(
        key=f"invite-rotate:{project_id}:{client_ip}",
        limit=20,
        window_seconds=60,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many invite operations. Please try again later.",
        )

    result = rotate_project_invite_for_admin(
        db,
        user_id=str(user.id),
        project_slug=project_id,
        expires_in_hours=payload.expiresInHours,
        max_uses=payload.maxUses,
    )
    if result is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="invite_rotated",
        target_type="project_invite",
        metadata={
            "secretName": "Invite",
            "maxUses": payload.maxUses,
            "expiresInHours": payload.expiresInHours,
        },
    )
    db.commit()
    return result


@router.delete("/{project_id}/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_invite(
    project_id: str,
    invite_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    result = revoke_project_invite_for_admin(db, str(user.id), project_id, invite_id)
    if result is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    if result is False:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found")

    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="invite_revoked",
        target_type="project_invite",
        target_id=invite_id,
        metadata={"secretName": "Invite"},
    )
    db.commit()
