"""Hesap yasam dongusu: veri disa aktarma ve hesap silme.

KVKK m.7 / GDPR m.17 (silme) ve GDPR m.20 (tasinabilirlik) icin gereken iki
islem burada. Ikisi de kullanicinin kendi hesabi uzerinde calisir; baska bir
kullaniciyi silmek veya disa aktarmak bu servisin isi degildir.
"""

from datetime import datetime
from typing import Any, Dict

from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictAppError, NotFoundAppError
from app.db.models import (
    AuditEvent,
    Environment,
    EnvironmentAccess,
    Organization,
    Project,
    ProjectMember,
    ProjectVaultKey,
    RefreshToken,
    Secret,
    User,
    UserVaultProfile,
)
from app.db.models.enums import EnvironmentEnum
from app.db.repositories.membership_repo import get_assignments
from app.db.repositories.project_repo import list_project_ids_for_user
from app.services.policies.project_access_policy import ProjectAccessPolicy
from app.services.policies.resource_budget_policy import ResourceBudgetPolicy


def _iso(value: Any) -> Any:
    return value.isoformat() if isinstance(value, datetime) else value


class AccountService:
    def __init__(self, db: Session):
        self.db = db
        self.policy = ProjectAccessPolicy(db)

    # ---- Veri disa aktarma ---------------------------------------------

    def iter_export_data(self, *, user: User):
        """Stream the existing JSON shape using bounded keyset batches.

        No decrypted values or unbounded payload/audit collections are built.
        The HTTP adapter must keep its DB dependency alive until completion.
        """
        import json

        def encode(value):
            return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

        organization = (
            self.db.get(Organization, user.organization_id) if user.organization_id else None
        )
        vault_profile = self.db.scalar(
            select(UserVaultProfile).where(UserVaultProfile.user_id == user.id)
        )
        header = {
            "exportedAt": datetime.now().astimezone().isoformat(),
            "notice": "Kayıt değerleri şifreli olarak yer alır; sunucu bunları çözemez. Çözmek için Keywise şifreniz veya kurtarma anahtarınız gerekir.",
            "user": {
                "id": str(user.id),
                "email": user.email,
                "displayName": user.display_name,
                "accountType": user.account_type.value,
                "emailVerified": user.email_verified,
                "createdAt": _iso(user.created_at),
                "preferences": user.preferences or {},
            },
            "organization": {
                "name": organization.name,
                "slug": organization.slug,
                "plan": organization.plan,
                "isOwner": organization.owner_user_id == user.id,
            }
            if organization
            else None,
            "vault": {
                "configured": vault_profile is not None,
                "publicKey": vault_profile.public_key if vault_profile else None,
                "hasRecoveryEnvelope": bool(vault_profile and vault_profile.recovery_envelope),
            },
        }
        yield encode(header)[:-1] + b',"projects":['
        project_ids = list_project_ids_for_user(self.db, str(user.id))
        roles = {assignment["projectId"]: assignment["role"] for assignment in get_assignments(self.db, str(user.id))}
        project_cursor = None
        first_project = True
        while True:
            query = (
                select(ProjectMember, Project).select_from(Project)
                .outerjoin(ProjectMember, and_(ProjectMember.project_id == Project.id, ProjectMember.user_id == user.id))
                .where(Project.id.in_(project_ids))
                .order_by(Project.id)
                .limit(25)
            )
            if project_cursor is not None:
                query = query.where(Project.id > project_cursor)
            memberships = self.db.execute(query).all()
            if not memberships:
                break
            for membership, project in memberships:
                if project.slug not in roles:
                    continue
                allowed_envs = [
                    env
                    for env in EnvironmentEnum
                    if self.policy.can_read_env(str(user.id), project.slug, env)
                    and self.policy.can_export_env(str(user.id), project.slug, env)
                ]
                if not first_project:
                    yield b","
                first_project = False
                yield (
                    encode(
                        {
                            "slug": project.slug,
                            "name": project.name,
                            "description": project.description,
                            "myRole": roles[project.slug],
                            "joinedAt": _iso(membership.created_at) if membership else None,
                        }
                    )[:-1]
                    + b',"secrets":['
                )
                secret_cursor = None
                first_secret = True
                while True:
                    query = (
                        select(Secret, Environment.name)
                        .join(Environment, Environment.id == Secret.environment_id)
                        .where(Secret.project_id == project.id, Environment.name.in_(allowed_envs))
                        .order_by(Secret.key_name, Secret.id)
                        .limit(5)
                    )
                    if secret_cursor is not None:
                        name, identifier = secret_cursor
                        query = query.where(
                            or_(
                                Secret.key_name > name,
                                and_(Secret.key_name == name, Secret.id > identifier),
                            )
                        )
                    rows = self.db.execute(query).all()
                    if not rows:
                        break
                    for secret, env_name in rows:
                        if not first_secret:
                            yield b","
                        first_secret = False
                        yield encode(
                            {
                                "name": secret.name,
                                "keyName": secret.key_name,
                                "provider": secret.provider,
                                "type": secret.type,
                                "environment": getattr(env_name, "value", str(env_name)),
                                "sourceRef": secret.source_ref,
                                "context": secret.context or {},
                                "version": secret.key_version,
                                "updatedAt": _iso(secret.updated_at),
                                "encryptedValue": secret.encrypted_payload,
                                "encryptionMode": secret.encryption_mode,
                            }
                        )
                    secret_cursor = (rows[-1][0].key_name, rows[-1][0].id)
                yield b"]}"
            project_cursor = memberships[-1][1].id
        yield b'],"auditEvents":['
        audit_cursor = None
        first_event = True
        while True:
            query = (
                select(AuditEvent)
                .where(AuditEvent.actor_user_id == user.id)
                .order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
                .limit(100)
            )
            if audit_cursor is not None:
                # Compare stored timestamps to stored timestamps. SQLite's
                # server NOW may omit fractional zeros whereas datetime binds
                # include them; a Python timestamp cursor can repeat a batch.
                stored_time = (
                    select(AuditEvent.created_at)
                    .where(AuditEvent.id == audit_cursor)
                    .scalar_subquery()
                )
                query = query.where(
                    or_(
                        AuditEvent.created_at < stored_time,
                        and_(AuditEvent.created_at == stored_time, AuditEvent.id < audit_cursor),
                    )
                )
            events = list(self.db.scalars(query))
            if not events:
                break
            for event in events:
                if not first_event:
                    yield b","
                first_event = False
                yield encode(
                    {
                        "action": event.action,
                        "targetType": event.target_type,
                        "createdAt": _iso(event.created_at),
                        "metadata": event.meta or {},
                    }
                )
            audit_cursor = events[-1].id
        yield b"]}"

    # ---- Hesap silme ----------------------------------------------------

    def delete_account(self, *, user: User) -> Dict:
        """Kullanicinin kendi hesabini siler.

        Organizasyon sahibi ve baska uyeler varsa islem REDDEDILIR: sahibi
        silmek diger uyeleri sessizce erisimsiz birakirdi. Once uyeleri
        cikarmak (veya sahipligi devretmek) gerekir.

        Tek basina olan sahip silindiginde organizasyonun tamami gider:
        projeler, sirlar ve denetim kaydi. Geri donusu yoktur.
        """
        if user.organization_id is not None:
            ResourceBudgetPolicy(self.db).lock(user.organization_id)
        organization = (
            self.db.get(Organization, user.organization_id) if user.organization_id else None
        )
        sahip_mi = organization is not None and organization.owner_user_id == user.id

        if sahip_mi:
            baska_uye = self.db.scalar(
                select(User.email)
                .where(
                    User.organization_id == organization.id,
                    User.id != user.id,
                )
                .limit(1)
            )
            if baska_uye:
                raise ConflictAppError(
                    public_message=(
                        "Organizasyonda başka kullanıcılar olduğu için hesabınızı "
                        "silemezsiniz. Önce diğer kullanıcıları kaldırın; aksi halde "
                        "onlar projelere erişimini kaybederdi."
                    )
                )

        silinen = {"projects": 0, "secrets": 0}

        if sahip_mi and organization is not None:
            project_ids = list(
                self.db.execute(
                    select(Project.id).where(Project.organization_id == organization.id).execution_options(include_trashed=True)
                ).scalars()
            )
            if project_ids:
                silinen["secrets"] = (
                    self.db.scalar(
                        select(func.count(Secret.id)).where(Secret.project_id.in_(project_ids)).execution_options(include_trashed=True)
                    )
                    or 0
                )
                silinen["projects"] = len(project_ids)
                # Projeye bagli her sey CASCADE ile gider (secrets, members,
                # environments, invites, vault keys).
                self.db.execute(delete(Project).where(Project.id.in_(project_ids)))

        # Kullaniciya bagli kayitlar: uyelikler, ortam erisimleri, kasa
        # anahtarlari, oturumlar ve kasa profili.
        self.db.execute(delete(ProjectMember).where(ProjectMember.user_id == user.id))
        self.db.execute(delete(EnvironmentAccess).where(EnvironmentAccess.user_id == user.id))
        self.db.execute(delete(ProjectVaultKey).where(ProjectVaultKey.user_id == user.id))
        self.db.execute(delete(RefreshToken).where(RefreshToken.user_id == user.id))
        self.db.execute(delete(UserVaultProfile).where(UserVaultProfile.user_id == user.id))
        # Denetim kaydi kisiye ait; silme talebinde o da gitmeli.
        self.db.execute(delete(AuditEvent).where(AuditEvent.actor_user_id == user.id))

        # Sira onemli: `users.organization_id` -> organizations FK'si RESTRICT.
        # Once kullanici silinir (org'un owner_user_id'si SET NULL olur), sonra
        # organizasyon dusulebilir.
        self.db.delete(user)
        self.db.flush()

        if sahip_mi and organization is not None:
            # Sahip ayriliyor ve baska uye yok: organizasyon da gider.
            self.db.delete(organization)

        self.db.commit()
        return {"deleted": True, **silinen}


def get_user_for_deletion(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if not user:
        raise NotFoundAppError(public_message="Kullanıcı bulunamadı")
    return user
