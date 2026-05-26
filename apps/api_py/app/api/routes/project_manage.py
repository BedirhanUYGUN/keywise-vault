from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_db_session, require_roles
from app.db.models import Project
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.service_token_repo import (
    create_service_token_for_admin,
    list_service_tokens_for_admin,
    revoke_service_token_for_admin,
)
from app.db.repositories.membership_repo import (
    add_member_to_project,
    remove_member_from_project,
    set_environment_access,
)
from app.db.repositories.project_repo import (
    can_manage_project,
    create_project,
    delete_project,
    list_all_projects,
    list_managed_projects_for_user,
    update_project,
)
from app.db.repositories.vault_repo import (
    get_project_vault_key_for_user,
    is_project_member_by_id,
    list_project_vault_member_statuses,
    upsert_project_vault_key,
)
from app.schemas.projects import (
    EnvironmentAccessRequest,
    ProjectCreateRequest,
    ProjectDetailOut,
    ProjectMemberAddRequest,
    ProjectMemberOut,
    ProjectMemberRoleUpdateRequest,
    ServiceTokenCreateOut,
    ServiceTokenCreateRequest,
    ServiceTokenOut,
    ProjectUpdateRequest,
)
from app.schemas.vault import (
    ProjectVaultKeyOut,
    ProjectVaultKeyUpsertRequest,
    ProjectVaultMemberStatusOut,
)


router = APIRouter(prefix="/projects/manage", tags=["project-management"])


@router.get("", response_model=List[ProjectDetailOut])
def get_all_projects(
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    if user.role.value == "admin":
        return list_all_projects(db)
    return list_managed_projects_for_user(db, str(user.id))


@router.post("", response_model=ProjectDetailOut, status_code=status.HTTP_201_CREATED)
def create_new_project(
    payload: ProjectCreateRequest,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    try:
        created = create_project(
            db,
            slug=payload.slug,
            name=payload.name,
            description=payload.description,
            tags=payload.tags,
            created_by=str(user.id),
        )
        add_audit_event(
            db,
            actor_user_id=str(user.id),
            project_slug=created["slug"],
            action="project_created",
            target_type="project",
            target_id=created["id"],
            metadata={"slug": created["slug"], "name": created["name"]},
        )
        db.commit()
        return created
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc)
        ) from exc


@router.patch("/{project_id}", response_model=ProjectDetailOut)
def patch_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    if user.role.value != "admin" and not can_manage_project(db, str(user.id), project_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    data = payload.model_dump(exclude_unset=True)
    updated = update_project(
        db,
        project_id,
        name=data.get("name"),
        description=data.get("description"),
        tags=data.get("tags"),
    )
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found"
        )
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="project_updated",
        target_type="project",
        target_id=project_id,
        metadata={"changedFields": list(data.keys())},
    )
    db.commit()
    return updated


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_project(
    project_id: str,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    if user.role.value != "admin" and not can_manage_project(db, str(user.id), project_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found"
        )
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="project_deleted",
        target_type="project",
        target_id=project_id,
        metadata={"slug": project.slug, "name": project.name},
    )
    if not delete_project(db, project_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found"
        )
    db.commit()


# ---------------------------------------------------------------------------
# Member management
# ---------------------------------------------------------------------------


@router.post("/{project_id}/members", response_model=ProjectMemberOut)
def add_member(
    project_id: str,
    payload: ProjectMemberAddRequest,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    if user.role.value != "admin" and not can_manage_project(db, str(user.id), project_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    result = add_member_to_project(db, project_id, payload.userId, payload.role.value)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project or user not found",
        )
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="member_added",
        target_type="user",
        target_id=payload.userId,
        metadata={"role": payload.role.value},
    )
    db.commit()
    return result


@router.delete(
    "/{project_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT
)
def remove_member(
    project_id: str,
    user_id: str,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    if user.role.value != "admin" and not can_manage_project(db, str(user.id), project_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    if not remove_member_from_project(db, project_id, user_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Member not found"
        )
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="member_removed",
        target_type="user",
        target_id=user_id,
        metadata={},
    )
    db.commit()


@router.patch("/{project_id}/members/{user_id}", response_model=ProjectMemberOut)
def update_member_role(
    project_id: str,
    user_id: str,
    payload: ProjectMemberRoleUpdateRequest,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    if user.role.value != "admin" and not can_manage_project(db, str(user.id), project_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    result = add_member_to_project(db, project_id, user_id, payload.role.value)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project or user not found",
        )
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="member_role_changed",
        target_type="user",
        target_id=user_id,
        metadata={"role": payload.role.value},
    )
    db.commit()
    return result


@router.get("/{project_id}/vault-key", response_model=ProjectVaultKeyOut)
def get_my_project_vault_key(
    project_id: str,
    user=Depends(require_roles(["admin", "member", "viewer"])),
    db: Session = Depends(get_db_session),
):
    result = get_project_vault_key_for_user(
        db, project_id=project_id, user_id=str(user.id)
    )
    if result is None:
        if not is_project_member_by_id(db, project_id, str(user.id)):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project vault key not found"
        )
    return result


@router.get("/{project_id}/vault-members", response_model=List[ProjectVaultMemberStatusOut])
def get_project_vault_members(
    project_id: str,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    result = list_project_vault_member_statuses(
        db,
        actor_user_id=str(user.id),
        project_id=project_id,
    )
    if result is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return result


@router.put("/{project_id}/vault-keys/{target_user_id}", response_model=ProjectVaultKeyOut)
def put_project_vault_key(
    project_id: str,
    target_user_id: str,
    payload: ProjectVaultKeyUpsertRequest,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    result = upsert_project_vault_key(
        db,
        actor_user_id=str(user.id),
        project_id=project_id,
        target_user_id=target_user_id,
        encrypted_project_key=payload.encryptedProjectKey.model_dump(),
    )
    if result is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="project_vault_key_wrapped",
        target_type="user",
        target_id=target_user_id,
        metadata={"projectId": project_id, "algorithm": payload.encryptedProjectKey.algorithm},
    )
    db.commit()
    return result


# ---------------------------------------------------------------------------
# Environment access
# ---------------------------------------------------------------------------


@router.post("/{project_id}/access")
def set_access(
    project_id: str,
    payload: EnvironmentAccessRequest,
    user=Depends(require_roles(["admin", "member"])),
    db: Session = Depends(get_db_session),
):
    if user.role.value != "admin" and not can_manage_project(db, str(user.id), project_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    success = set_environment_access(
        db,
        project_id,
        payload.userId,
        payload.environment,
        payload.canRead,
        payload.canExport,
    )
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project or environment not found",
        )
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=project_id,
        action="env_access_changed",
        target_type="user",
        target_id=payload.userId,
        metadata={
            "environment": payload.environment.value,
            "canRead": payload.canRead,
            "canExport": payload.canExport,
        },
    )
    db.commit()
    return {"ok": True}


@router.get("/{project_id}/service-tokens", response_model=List[ServiceTokenOut])
def get_service_tokens(
    project_id: str,
    user=Depends(require_roles(["admin", "member"])),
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
    user=Depends(require_roles(["admin", "member"])),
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
    user=Depends(require_roles(["admin", "member"])),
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
