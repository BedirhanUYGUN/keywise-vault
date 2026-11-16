from typing import List
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.service_token_repo import (
    create_service_token_for_admin,
    list_service_tokens_for_admin,
    revoke_service_token_for_admin,
)
from app.services.vault_service import VaultService
from app.schemas.projects import (
    EnvironmentAccessRequest,
    ManagedProjectDetailOut,
    ProjectCreateRequest,
    ProjectDetailOut,
    ProjectMemberAddRequest,
    ProjectMemberOut,
    ProjectMemberRoleUpdateRequest,
    ProjectOperationPermissions,
    ServiceTokenCreateOut,
    ServiceTokenCreateRequest,
    ServiceTokenOut,
    ProjectUpdateRequest,
)
from app.schemas.vault import (
    ProjectVaultAdminRecipientOut,
    ProjectVaultKeyOut,
    ProjectVaultKeyUpsertRequest,
    ProjectVaultMemberStatusOut,
)
from app.services.project_service import ProjectService


router = APIRouter(prefix="/projects/manage", tags=["project-management"])


@router.get("", response_model=List[ManagedProjectDetailOut])
def get_all_projects(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return ProjectService(db).list_visible(actor=user)


@router.post("", response_model=ProjectDetailOut, status_code=status.HTTP_201_CREATED)
def create_new_project(
    payload: ProjectCreateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return ProjectService(db).create(
        actor=user,
        slug=payload.slug,
        name=payload.name,
        description=payload.description,
        tags=payload.tags,
    )


@router.patch("/{project_id}", response_model=ProjectDetailOut)
def patch_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    data = payload.model_dump(exclude_unset=True)
    return ProjectService(db).update(
        actor=user,
        project_id=project_id,
        name=data.get("name"),
        description=data.get("description"),
        tags=data.get("tags"),
        changed_fields=list(data.keys()),
    )


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_project(
    project_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    ProjectService(db).delete(actor=user, project_id=project_id)


# ---------------------------------------------------------------------------
# Member management
# ---------------------------------------------------------------------------


@router.post("/{project_id}/members", response_model=ProjectMemberOut)
def add_member(
    project_id: str,
    payload: ProjectMemberAddRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return ProjectService(db).add_member(
        actor=user,
        project_id=project_id,
        user_id=payload.userId,
        role=payload.role,
    )


@router.delete(
    "/{project_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT
)
def remove_member(
    project_id: str,
    user_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    ProjectService(db).remove_member(
        actor=user, project_id=project_id, user_id=user_id
    )


@router.patch("/{project_id}/members/{user_id}", response_model=ProjectMemberOut)
def update_member_role(
    project_id: str,
    user_id: str,
    payload: ProjectMemberRoleUpdateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return ProjectService(db).update_member_role(
        actor=user,
        project_id=project_id,
        user_id=user_id,
        role=payload.role,
    )


@router.put("/{project_id}/members/{user_id}/project-permissions", status_code=204)
def update_member_project_permissions(
    project_id: str, user_id: UUID, payload: ProjectOperationPermissions,
    user=Depends(get_current_user), db: Session = Depends(get_db_session),
):
    ProjectService(db).update_member_project_operations(user, project_id, user_id, payload)


@router.get("/{project_id}/vault-key", response_model=ProjectVaultKeyOut)
def get_my_project_vault_key(
    project_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return VaultService(db).get_project_vault_key(
        project_id=project_id, user_id=str(user.id)
    )


@router.get("/{project_id}/vault-members", response_model=List[ProjectVaultMemberStatusOut])
def get_project_vault_members(
    project_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return VaultService(db).list_member_statuses(
        actor_user_id=str(user.id), project_id=project_id
    )


@router.get("/{project_id}/vault-initialization", response_model=list[ProjectVaultAdminRecipientOut])
def get_project_vault_initialization(
    project_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return VaultService(db).list_initialization_recipients(actor=user, project_id=project_id)


@router.put("/{project_id}/vault-keys/{target_user_id}", response_model=ProjectVaultKeyOut)
def put_project_vault_key(
    project_id: str,
    target_user_id: str,
    payload: ProjectVaultKeyUpsertRequest,
    ifMissing: bool = False,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return VaultService(db).upsert_project_vault_key(
        actor=user,
        project_id=project_id,
        target_user_id=target_user_id,
        payload=payload,
        only_if_missing=ifMissing,
    )


# ---------------------------------------------------------------------------
# Environment access
# ---------------------------------------------------------------------------


@router.post("/{project_id}/access")
def set_access(
    project_id: str,
    payload: EnvironmentAccessRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return ProjectService(db).set_environment_access(
        actor=user,
        project_id=project_id,
        user_id=payload.userId,
        environment=payload.environment,
        can_read=payload.canRead,
        can_export=payload.canExport,
    )


@router.get("/{project_id}/service-tokens", response_model=List[ServiceTokenOut])
def get_service_tokens(
    project_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    result = list_service_tokens_for_admin(db, str(user.id), project_id)
    if result is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return result


@router.post(
    "/{project_id}/service-tokens",
    response_model=ServiceTokenCreateOut,
    status_code=status.HTTP_201_CREATED,
)
def create_service_token(
    project_id: str,
    payload: ServiceTokenCreateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    result = create_service_token_for_admin(
        db,
        user_id=str(user.id),
        project_id=project_id,
        name=payload.name,
    )
    if result is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="service_token_created",
        target_type="service_token",
        target_id=result["id"],
        metadata={"name": result["name"]},
    )
    db.commit()
    return result


@router.delete(
    "/{project_id}/service-tokens/{token_id}", status_code=status.HTTP_204_NO_CONTENT
)
def revoke_service_token(
    project_id: str,
    token_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    result = revoke_service_token_for_admin(
        db,
        user_id=str(user.id),
        project_id=project_id,
        token_id=token_id,
    )
    if result is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    if result is False:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Service token not found"
        )
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="service_token_revoked",
        target_type="service_token",
        target_id=token_id,
        metadata={},
    )
    db.commit()
