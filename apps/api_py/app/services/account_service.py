"""Hesap yasam dongusu: veri disa aktarma ve hesap silme.

KVKK m.7 / GDPR m.17 (silme) ve GDPR m.20 (tasinabilirlik) icin gereken iki
islem burada. Ikisi de kullanicinin kendi hesabi uzerinde calisir; baska bir
kullaniciyi silmek veya disa aktarmak bu servisin isi degildir.
"""

from datetime import datetime
from typing import Any, Dict, List

from sqlalchemy import delete, func, select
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
from app.services.policies.project_access_policy import ProjectAccessPolicy


def _iso(value: Any) -> Any:
    return value.isoformat() if isinstance(value, datetime) else value


class AccountService:
    def __init__(self, db: Session):
        self.db = db
        self.policy = ProjectAccessPolicy(db)

    # ---- Veri disa aktarma ---------------------------------------------

    def export_data(self, *, user: User) -> Dict:
        """Sunucunun bu kullanici hakkinda tuttugu her seyi tek JSON'da doner.

        Sir DEGERLERI sifreli olarak cikar: zero-knowledge mimaride sunucu
        onlari zaten cozemez. Kullanici kendi kasasiyla cozebilsin diye sifreli
        payload oldugu gibi verilir; bu, tasinabilirlik icin yeterlidir ve
        sunucunun bilmedigi bir seyi bildigi izlenimi vermez.
        """
        organization = (
            self.db.get(Organization, user.organization_id) if user.organization_id else None
        )

        membership_rows = self.db.execute(
            select(ProjectMember, Project)
            .join(Project, Project.id == ProjectMember.project_id)
            .where(ProjectMember.user_id == user.id)
        ).all()

        projects: List[Dict] = []
        for membership, project in membership_rows:
            # Ciphertext and public metadata share the same authorization boundary.
            # Export permission alone must not bypass a restricted environment's read gate.
            allowed_envs = [
                env
                for env in EnvironmentEnum
                if self.policy.can_read_env(str(user.id), project.slug, env)
                and self.policy.can_export_env(str(user.id), project.slug, env)
            ]
            secrets = self.db.execute(
                select(Secret, Environment.name)
                .join(Environment, Environment.id == Secret.environment_id)
                .where(Secret.project_id == project.id, Environment.name.in_(allowed_envs))
                .order_by(Secret.key_name.asc())
            ).all()
            projects.append(
                {
                    "slug": project.slug,
                    "name": project.name,
                    "description": project.description,
                    "myRole": membership.role.value,
                    "joinedAt": _iso(membership.created_at),
                    "secrets": [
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
                            # Sifreli payload: kullanici kendi kasasiyla cozer.
                            "encryptedValue": secret.encrypted_payload,
                            "encryptionMode": secret.encryption_mode,
                        }
                        for secret, env_name in secrets
                    ],
                }
            )

        audit_rows = (
            self.db.execute(
                select(AuditEvent)
                .where(AuditEvent.actor_user_id == user.id)
                .order_by(AuditEvent.created_at.desc())
            )
            .scalars()
            .all()
        )

        vault_profile = self.db.scalar(
            select(UserVaultProfile).where(UserVaultProfile.user_id == user.id)
        )

        return {
            "exportedAt": datetime.now().astimezone().isoformat(),
            "notice": (
                "Kayıt değerleri şifreli olarak yer alır; sunucu bunları çözemez. "
                "Çözmek için Keywise şifreniz veya kurtarma anahtarınız gerekir."
            ),
            "user": {
                "id": str(user.id),
                "email": user.email,
                "displayName": user.display_name,
                "accountType": user.account_type.value,
                "emailVerified": user.email_verified,
                "createdAt": _iso(user.created_at),
                "preferences": user.preferences or {},
            },
            "organization": (
                {
                    "name": organization.name,
                    "slug": organization.slug,
                    "plan": organization.plan,
                    "isOwner": organization.owner_user_id == user.id,
                }
                if organization
                else None
            ),
            "vault": {
                "configured": vault_profile is not None,
                "publicKey": vault_profile.public_key if vault_profile else None,
                "hasRecoveryEnvelope": bool(vault_profile and vault_profile.recovery_envelope),
            },
            "projects": projects,
            "auditEvents": [
                {
                    "action": event.action,
                    "targetType": event.target_type,
                    "createdAt": _iso(event.created_at),
                    "metadata": event.meta or {},
                }
                for event in audit_rows
            ],
        }

    # ---- Hesap silme ----------------------------------------------------

    def delete_account(self, *, user: User) -> Dict:
        """Kullanicinin kendi hesabini siler.

        Organizasyon sahibi ve baska uyeler varsa islem REDDEDILIR: sahibi
        silmek diger uyeleri sessizce erisimsiz birakirdi. Once uyeleri
        cikarmak (veya sahipligi devretmek) gerekir.

        Tek basina olan sahip silindiginde organizasyonun tamami gider:
        projeler, sirlar ve denetim kaydi. Geri donusu yoktur.
        """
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
                    select(Project.id).where(Project.organization_id == organization.id)
                ).scalars()
            )
            if project_ids:
                silinen["secrets"] = (
                    self.db.scalar(
                        select(func.count(Secret.id)).where(Secret.project_id.in_(project_ids))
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
