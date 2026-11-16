from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.core.rate_limit import check_rate_limit
from app.db.models.enums import AccountTypeEnum, EnvironmentEnum
from app.schemas.secrets import (
    SecretCreateRequest,
    SecretOut,
    SecretPageOut,
    SecretRevealOut,
    SecretVersionOut,
    SecretUpdateRequest,
)
from app.services.policies import ProjectAccessPolicy
from app.services.secret_service import LegacySecretMigrationRequired, SecretService


router = APIRouter(tags=["secrets"])


@router.get("/projects/{project_id}/secrets", response_model=SecretPageOut)
def get_project_secrets(
    project_id: str,
    env: Optional[EnvironmentEnum] = Query(default=None),
    provider: Optional[str] = Query(default=None),
    tag: Optional[str] = Query(default=None),
    type: Optional[str] = Query(default=None),
    for_export: bool = Query(default=False, alias="forExport"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    policy = ProjectAccessPolicy(db)
    policy.assert_can_access_project(str(user.id), project_id)
    if for_export and user.account_type == AccountTypeEnum.company:
        if env is None:
            raise HTTPException(status_code=422, detail="Dışa aktarma için ortam seçin.")
        policy.assert_can_read_env(str(user.id), project_id, env)
        policy.assert_can_export_env(str(user.id), project_id, env)
    return SecretService(db).list_for_project(
        user_id=str(user.id),
        project_slug=project_id,
        env=env,
        provider=provider,
        tag=tag,
        secret_type=type,
        limit=limit,
        offset=offset,
        include_encrypted=for_export or user.account_type != AccountTypeEnum.company,
        require_export_permission=for_export and user.account_type == AccountTypeEnum.company,
    )


@router.post("/projects/{project_id}/secrets", response_model=SecretOut)
def create_project_secret(
    project_id: str,
    payload: SecretCreateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return SecretService(db).create(
        user_id=str(user.id),
        project_slug=project_id,
        payload=payload.model_dump(),
    )


@router.patch("/secrets/{secret_id}", response_model=SecretOut)
def patch_secret(
    secret_id: str,
    payload: SecretUpdateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return SecretService(db).update(
        user_id=str(user.id),
        secret_id=secret_id,
        payload=payload.model_dump(exclude_unset=True),
    )


@router.delete("/secrets/{secret_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_secret(
    secret_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    SecretService(db).delete(actor=user, secret_id=secret_id)


@router.get(
    "/secrets/{secret_id}/reveal",
    response_model=SecretRevealOut,
    response_model_exclude_none=True,
)
def reveal_secret(
    secret_id: str,
    request: Request,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(
        key=f"secret_reveal:{user.id}:{client_ip}",
        limit=30,
        window_seconds=60,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many reveal attempts. Please try again later.",
        )

    try:
        return SecretService(db).reveal(user_id=str(user.id), secret_id=secret_id)
    except LegacySecretMigrationRequired as exc:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=str(exc),
        ) from exc


@router.post(
    "/secrets/{secret_id}/legacy-upgrade-value",
    response_model=SecretRevealOut,
    response_model_exclude_none=True,
)
def legacy_upgrade_value(
    secret_id: str,
    request: Request,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Eski (backend) formattaki kaydin degerini, client tarafinda yeniden
    sifrelenip PATCH edilmesi icin bir kez dondurur. Reveal ile ayni rate limit;
    client modundaki kayitlar icin 409."""
    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(
        key=f"secret_reveal:{user.id}:{client_ip}",
        limit=30,
        window_seconds=60,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many reveal attempts. Please try again later.",
        )
    return SecretService(db).reveal_legacy_for_upgrade(user_id=str(user.id), secret_id=secret_id)


@router.get("/secrets/{secret_id}/versions", response_model=List[SecretVersionOut])
def get_versions(
    secret_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return SecretService(db).list_versions(user_id=str(user.id), secret_id=secret_id)


@router.post("/secrets/{secret_id}/versions/{version}/restore", response_model=SecretOut)
def restore_version(
    secret_id: str,
    version: int,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return SecretService(db).restore_version(
        user_id=str(user.id), secret_id=secret_id, version=version
    )
