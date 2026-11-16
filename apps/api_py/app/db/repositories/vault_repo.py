from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, cast
from uuid import UUID

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.db.models import (
    AccountTypeEnum,
    Organization,
    Project,
    ProjectMember,
    ProjectVaultKey,
    Secret,
    SecretVersion,
    User,
    UserVaultProfile,
)
from app.db.repositories.membership_repo import get_project_member_role
from app.db.repositories.project_repo import can_manage_project
from app.db.repositories.team_repo import team_permission


def _to_uuid(value: str | UUID) -> UUID:
    if isinstance(value, UUID):
        return value
    return UUID(str(value))


def _serialize_json_object(payload: Dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _deserialize_json_object(payload: str) -> Dict[str, Any]:
    return cast(Dict[str, Any], json.loads(payload))


def is_project_member_by_id(db: Session, project_id: str, user_id: str) -> bool:
    try:
        project_uuid = _to_uuid(project_id)
        user_uuid = _to_uuid(user_id)
    except ValueError:
        return False

    slug = db.scalar(select(Project.slug).where(Project.id == project_uuid))
    return slug is not None and get_project_member_role(db, str(user_uuid), slug) is not None


def get_user_vault_profile(db: Session, user_id: str) -> Optional[Dict]:
    row = db.scalar(
        select(UserVaultProfile).where(UserVaultProfile.user_id == _to_uuid(user_id))
    )
    if not row:
        return None
    return {
        "configured": True,
        "publicKey": _deserialize_json_object(row.public_key),
        "encryptedPrivateKey": _deserialize_json_object(row.encrypted_private_key),
        "kdf": _deserialize_json_object(row.kdf),
        "recoveryEnvelope": (
            _deserialize_json_object(row.recovery_envelope) if row.recovery_envelope else None
        ),
        "updatedAt": row.updated_at,
    }


def delete_user_vault_identity(db: Session, user_id: str) -> bool:
    """Kullanicinin vault profilini ve tum project key sargilarini siler.

    Kurtarma anahtari olmadan sifre sifirlamada kullanilir: eski private key
    artik acilamaz; sargilar birakilsa kullanici sessizce kilitlenir.
    """
    user_uuid = _to_uuid(user_id)
    row = db.scalar(select(UserVaultProfile).where(UserVaultProfile.user_id == user_uuid).with_for_update())
    db.query(ProjectVaultKey).filter(ProjectVaultKey.user_id == user_uuid).delete(
        synchronize_session=False
    )
    if row is None:
        return False
    db.delete(row)
    db.flush()
    return True


def upsert_user_vault_profile(
    db: Session,
    *,
    user_id: str,
    public_key: Dict[str, Any],
    encrypted_private_key: Dict[str, Any],
    kdf: Dict[str, Any],
    recovery_envelope: Optional[Dict[str, Any]] = None,
) -> Dict:
    user_uuid = _to_uuid(user_id)
    row = db.scalar(
        select(UserVaultProfile).where(UserVaultProfile.user_id == user_uuid).with_for_update()
    )
    new_public_key_json = _serialize_json_object(public_key)
    recovery_json = _serialize_json_object(recovery_envelope) if recovery_envelope else None
    if not row:
        row = UserVaultProfile(
            user_id=user_uuid,
            public_key=new_public_key_json,
            encrypted_private_key=_serialize_json_object(encrypted_private_key),
            kdf=_serialize_json_object(kdf),
            recovery_envelope=recovery_json,
        )
    else:
        public_key_changed = row.public_key != new_public_key_json
        row.public_key = new_public_key_json
        row.encrypted_private_key = _serialize_json_object(encrypted_private_key)
        row.kdf = _serialize_json_object(kdf)
        row.recovery_envelope = recovery_json
        row.updated_at = datetime.now(timezone.utc)

        if public_key_changed:
            # The user reset their identity key pair after losing the vault
            # password. Every ProjectVaultKey for this user was
            # wrapped against the OLD public key — those envelopes can no
            # longer be opened by the new private key, so leaving them in
            # place would silently lock the user out of their projects and
            # also keep wrap blobs encryptable by a leaked old private key.
            # Drop them; project admins will be prompted to re-wrap on the
            # next reveal attempt (the standard "Project vault key bulunamadi"
            # path in vaultSession.ts).
            db.query(ProjectVaultKey).filter(
                ProjectVaultKey.user_id == user_uuid
            ).delete(synchronize_session=False)
    db.add(row)
    db.flush()
    db.refresh(row)
    return cast(Dict, get_user_vault_profile(db, user_id))


def lock_project_for_vault_key_write(db: Session, project_id: str) -> bool:
    """Serialize envelope decisions on a row that exists before the first key.

    Locking ProjectVaultKey cannot protect an empty project. The service keeps
    this canonical project lock until the envelope and audit transaction ends.
    """
    return db.scalar(
        select(Project.id).where(Project.id == _to_uuid(project_id)).with_for_update()
    ) is not None


def project_has_vault_key_material(db: Session, project_id: str) -> bool:
    """Missing member envelopes do not establish that a project is uninitialized."""
    return bool(db.scalar(select(_has_vault_material(_to_uuid(project_id))).execution_options(include_trashed=True)))


def _has_vault_material(project_id):
    return or_(
        select(ProjectVaultKey.id)
        .where(ProjectVaultKey.project_id == project_id)
        .correlate_except(ProjectVaultKey)
        .exists(),
        select(Secret.id).where(
            Secret.project_id == project_id,
            or_(Secret.encryption_mode == "client", Secret.encrypted_payload.is_not(None)),
        ).correlate_except(Secret).exists(),
        select(SecretVersion.id)
        .join(Secret, Secret.id == SecretVersion.secret_id)
        .where(
            Secret.project_id == project_id,
            or_(
                SecretVersion.encryption_mode == "client",
                SecretVersion.encrypted_payload.is_not(None),
            ),
        )
        .correlate_except(Secret, SecretVersion)
        .exists(),
    )


def list_company_projects_with_vault_material(db: Session, organization_id):
    return list(db.scalars(
        select(Project.id).where(Project.organization_id == organization_id, _has_vault_material(Project.id))
        .order_by(Project.id).execution_options(include_trashed=True)
    ))


def upsert_project_vault_key(
    db: Session,
    *,
    actor_user_id: str,
    project_id: str,
    target_user_id: str,
    encrypted_project_key: Dict[str, Any],
) -> Dict:
    project_uuid = _to_uuid(project_id)
    target_uuid = _to_uuid(target_user_id)
    row = db.scalar(
        select(ProjectVaultKey).where(
            ProjectVaultKey.project_id == project_uuid,
            ProjectVaultKey.user_id == target_uuid,
        )
    )
    if not row:
        row = ProjectVaultKey(
            project_id=project_uuid,
            user_id=target_uuid,
            encrypted_project_key=_serialize_json_object(encrypted_project_key),
            created_by=_to_uuid(actor_user_id),
        )
    else:
        row.encrypted_project_key = _serialize_json_object(encrypted_project_key)
        row.created_by = _to_uuid(actor_user_id)
        row.updated_at = datetime.now(timezone.utc)

    db.add(row)
    db.flush()
    db.refresh(row)
    return _project_vault_key_to_out(row)


def get_project_vault_key_for_user(
    db: Session, *, project_id: str, user_id: str
) -> Optional[Dict]:
    try:
        project_uuid = _to_uuid(project_id)
        user_uuid = _to_uuid(user_id)
    except ValueError:
        return None

    if not is_project_member_by_id(db, project_id, user_id):
        return None

    row = db.scalar(
        select(ProjectVaultKey).where(
            ProjectVaultKey.project_id == project_uuid,
            ProjectVaultKey.user_id == user_uuid,
        )
    )
    if not row:
        return None
    return _project_vault_key_to_out(row)


def company_admin_public_keys(db: Session, organization_id):
    rows = db.execute(
        select(User.id, UserVaultProfile.public_key)
        .join(Organization, Organization.id == User.organization_id)
        .outerjoin(UserVaultProfile, UserVaultProfile.user_id == User.id)
        .where(
            User.organization_id == organization_id,
            User.account_type == AccountTypeEnum.company,
            User.is_active.is_(True),
            or_(User.company_admin.is_(True), User.id == Organization.owner_user_id),
        ).order_by(User.id)
    )
    return {user_id: _deserialize_json_object(public_key) if public_key else None for user_id, public_key in rows}


def lock_vault_public_keys(db: Session, users):
    if not users:
        return {}
    rows = db.execute(
        select(UserVaultProfile.user_id, UserVaultProfile.public_key)
        .where(UserVaultProfile.user_id.in_(users)).order_by(UserVaultProfile.user_id).with_for_update()
    )
    return {user_id: _deserialize_json_object(public_key) for user_id, public_key in rows}


def company_user_envelopes(db: Session, user_id, organization_id, *, assigned_only=False):
    query = select(ProjectVaultKey.project_id, ProjectVaultKey.encrypted_project_key).join(
        Project, Project.id == ProjectVaultKey.project_id
    ).where(ProjectVaultKey.user_id == user_id, Project.organization_id == organization_id)
    if assigned_only:
        query = query.where(or_(
            select(ProjectMember.id).where(
                ProjectMember.project_id == Project.id, ProjectMember.user_id == user_id,
            ).exists(),
            team_permission(user_id, Project.id, Project.organization_id),
        ))
    return {
        project_id: _deserialize_json_object(envelope)
        for project_id, envelope in db.execute(query.order_by(Project.id).execution_options(include_trashed=True))
    }


def list_project_vault_member_statuses(
    db: Session,
    *,
    actor_user_id: str,
    project_id: str,
) -> Optional[List[Dict[str, Any]]]:
    # Salt-okunur listeleme: can_manage_project zaten global admin'i ve proje
    # admin uyesini kapsar. Ayrica is_project_member_by_id sart kosmak, uyesi
    # olmayan global admin'i gereksiz yere disarda birakirdi.
    if not can_manage_project(db, actor_user_id, project_id):
        return None

    try:
        project_uuid = _to_uuid(project_id)
    except ValueError:
        return None

    team_read = team_permission(User.id, Project.id, Project.organization_id)
    team_edit = team_permission(User.id, Project.id, Project.organization_id, operation="edit")
    rows = (
        db.execute(
            select(ProjectMember, User, UserVaultProfile, ProjectVaultKey, team_edit)
            .select_from(Project)
            .join(User, or_(
                select(ProjectMember.id).where(
                    ProjectMember.project_id == Project.id, ProjectMember.user_id == User.id,
                ).correlate(Project, User).exists(),
                and_(User.organization_id == Project.organization_id, User.account_type == AccountTypeEnum.company,
                     User.is_active.is_(True), team_read),
            ))
            .outerjoin(ProjectMember, and_(ProjectMember.project_id == Project.id, ProjectMember.user_id == User.id))
            .outerjoin(UserVaultProfile, UserVaultProfile.user_id == User.id)
            .outerjoin(
                ProjectVaultKey,
                (ProjectVaultKey.project_id == Project.id)
                & (ProjectVaultKey.user_id == User.id),
            )
            .where(Project.id == project_uuid)
            .order_by(User.display_name.asc(), User.email.asc())
        )
        .all()
    )

    return [
        {
            "userId": str(user.id),
            "email": user.email,
            "displayName": user.display_name,
            "role": member.role.value if member else "member" if can_edit else "viewer",
            "vaultConfigured": profile is not None,
            "publicKey": _deserialize_json_object(profile.public_key) if profile else None,
            "hasProjectKey": project_key is not None,
            "projectKeyUpdatedAt": project_key.updated_at if project_key else None,
        }
        for member, user, profile, project_key, can_edit in rows
    ]


def _project_vault_key_to_out(row: ProjectVaultKey) -> Dict:
    return {
        "projectId": str(row.project_id),
        "userId": str(row.user_id),
        "encryptedProjectKey": _deserialize_json_object(row.encrypted_project_key),
        "updatedAt": row.updated_at,
    }
