from uuid import UUID

from sqlalchemy.orm import Session

from app.core.errors import ConflictAppError, ForbiddenAppError, NotFoundAppError
from app.db.models import AccountTypeEnum, User
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.organization_repo import company_admin_organization, is_organization_owner
from app.db.repositories.vault_repo import (
    company_admin_public_keys,
    company_user_envelopes,
    get_user_vault_profile,
    list_company_projects_with_vault_material,
    lock_vault_public_keys,
    upsert_project_vault_key,
)
from app.schemas.vault import AdminKeyEnvelope, AdminVaultPromotion, CompanyVaultTransferRequest, EcP256PublicKey
from app.services.policies.resource_budget_policy import ResourceBudgetPolicy


class CompanyVaultService:
    def __init__(self, db: Session):
        self.db = db

    def initialization_recipients(self, actor: User):
        keys = company_admin_public_keys(self.db, actor.organization_id)
        if not keys or any(key is None for key in keys.values()):
            raise ConflictAppError(
                code="COMPANY_ADMIN_VAULT_REQUIRED",
                public_message="Önce şirket yöneticileri ilk girişlerini yapıp kasalarını kurmalı.",
            )
        return {user_id: key for user_id, key in keys.items() if user_id != actor.id}

    def stage_initial_admin_keys(
        self, actor: User, project_id: UUID, grants: list[AdminKeyEnvelope], creator_key: EcP256PublicKey | None
    ):
        required = self.initialization_recipients(actor)
        submitted = {grant.userId: grant for grant in grants}
        if len(submitted) != len(grants) or required.keys() != submitted.keys():
            raise ConflictAppError(
                code="COMPANY_VAULT_GRANTS_CHANGED",
                public_message="Şirket yöneticileri için kasa erişimini hazırlayıp tekrar deneyin.",
            )
        current = lock_vault_public_keys(self.db, [actor.id, *required])
        self._assert_current_public_key(current.get(actor.id), creator_key.model_dump() if creator_key else None)
        for grant in grants:
            self._assert_current_public_key(current.get(grant.userId), grant.publicKey.model_dump())
            self._write(actor.id, project_id, grant.userId, grant.encryptedProjectKey.model_dump())

    def promotion_plan(self, actor: User, target: User):
        self._assert_can_promote(actor, target)
        target_profile = get_user_vault_profile(self.db, str(target.id))
        if target_profile is None:
            raise ConflictAppError(
                code="COMPANY_ADMIN_VAULT_REQUIRED",
                public_message="Yönetici atanacak kişi ilk girişini yapıp kasasını kurmalı.",
            )
        return {
            "publicKey": target_profile["publicKey"],
            "projects": [
                {"projectId": project_id, "encryptedProjectKey": envelope}
                for project_id, envelope in self._promotion_sources(actor, target).items()
            ],
        }

    def stage_promotion(self, actor: User, target: User, grant: AdminVaultPromotion | None):
        self._assert_can_promote(actor, target)
        current = lock_vault_public_keys(self.db, [target.id]).get(target.id)
        if current is None:
            raise ConflictAppError(
                code="COMPANY_ADMIN_VAULT_REQUIRED",
                public_message="Yönetici atanacak kişi ilk girişini yapıp kasasını kurmalı.",
            )
        sources = self._promotion_sources(actor, target)
        projects = grant.projects if grant else []
        submitted = {project.projectId: project for project in projects}
        if len(submitted) != len(projects) or submitted.keys() != sources.keys():
            raise ConflictAppError(
                code="COMPANY_VAULT_GRANTS_CHANGED",
                public_message="Yönetici erişimi için proje anahtarlarını yeniden hazırlayın.",
            )
        if grant is not None:
            self._assert_current_public_key(current, grant.publicKey.model_dump())
        for project in projects:
            self._write(actor.id, project.projectId, target.id, project.encryptedProjectKey.model_dump())

    def _promotion_sources(self, actor: User, target: User):
        projects = list_company_projects_with_vault_material(self.db, actor.organization_id)
        target_keys = company_user_envelopes(self.db, target.id, actor.organization_id)
        source_keys = company_user_envelopes(self.db, actor.id, actor.organization_id)
        needed = [project_id for project_id in projects if project_id not in target_keys]
        if any(project_id not in source_keys for project_id in needed):
            raise ConflictAppError(
                code="COMPANY_VAULT_TRANSFER_REQUIRED",
                public_message=(
                    "Bazı proje kasalarına henüz erişiminiz yok. "
                    "Anahtarı olan bir ekip üyesi Ayarlar’dan tek seferlik kasa erişimi aktarımını tamamlamalı."
                ),
            )
        return {project_id: source_keys[project_id] for project_id in needed}

    def legacy_plan(self, actor: User):
        self._require_company(actor)
        holders = self._legacy_sources(actor)
        recipients = self._legacy_recipients(actor)
        tasks = []
        for project_id, envelope in holders.items():
            missing = [
                {"userId": user_id, "publicKey": key}
                for user_id, (key, existing) in recipients.items() if project_id not in existing
            ]
            if missing:
                tasks.append({"projectId": project_id, "encryptedProjectKey": envelope, "recipients": missing})
        return tasks

    def transfer_legacy_keys(self, actor: User, payload: CompanyVaultTransferRequest):
        self._require_company(actor)
        ResourceBudgetPolicy(self.db).lock(actor.organization_id)
        holders = self._legacy_sources(actor)
        recipients = self._legacy_recipients(actor)
        current = lock_vault_public_keys(self.db, recipients)
        for project in payload.projects:
            if project.projectId not in holders:
                raise ForbiddenAppError(public_message="Bu proje için kasa erişiminiz yok.")
            for grant in project.adminEnvelopes:
                if grant.userId not in recipients:
                    raise ConflictAppError(public_message="Şirket yöneticileri değişti. Aktarımı tekrar başlatın.")
                _, existing = recipients[grant.userId]
                if project.projectId in existing:
                    continue
                self._assert_current_public_key(current.get(grant.userId), grant.publicKey.model_dump())
                self._write(actor.id, project.projectId, grant.userId, grant.encryptedProjectKey.model_dump())
                existing.add(project.projectId)
        self.db.commit()

    def _legacy_sources(self, actor: User):
        admin = company_admin_organization(self.db, actor.id) == actor.organization_id
        return company_user_envelopes(self.db, actor.id, actor.organization_id, assigned_only=not admin)

    def _legacy_recipients(self, actor: User):
        return {
            user_id: (key, set(company_user_envelopes(self.db, user_id, actor.organization_id)))
            for user_id, key in company_admin_public_keys(self.db, actor.organization_id).items()
            if user_id != actor.id and key is not None
        }

    def _assert_can_promote(self, actor: User, target: User):
        self._require_company(actor)
        if not is_organization_owner(self.db, str(actor.id), actor.organization_id):
            raise ForbiddenAppError(public_message="Yönetici yetkilerini şirket sahibi düzenleyebilir.")
        if target.organization_id != actor.organization_id:
            raise NotFoundAppError(public_message="Kullanıcı bulunamadı.")
        if target.id == actor.id or target.account_type != AccountTypeEnum.company:
            raise ForbiddenAppError(public_message="Bu hesabın şirket rolü değiştirilemez.")

    @staticmethod
    def _require_company(actor: User):
        if actor.account_type != AccountTypeEnum.company or actor.organization_id is None:
            raise ForbiddenAppError(public_message="Bu işlem şirket hesapları için kullanılabilir.")

    @staticmethod
    def _assert_current_public_key(current, expected):
        if current is None or current != expected:
            raise ConflictAppError(
                code="COMPANY_VAULT_GRANTS_CHANGED",
                public_message="Alıcının kasa anahtarı değişti. İşlemi tekrar başlatın.",
            )

    def _write(self, actor_id, project_id, recipient_id, envelope):
        upsert_project_vault_key(
            self.db,
            project_id=str(project_id),
            actor_user_id=str(actor_id),
            target_user_id=str(recipient_id),
            encrypted_project_key=envelope,
        )
        add_audit_event(
            self.db,
            actor_user_id=str(actor_id),
            project_slug=str(project_id),
            action="project_vault_key_wrapped",
            target_type="user",
            target_id=str(recipient_id),
            metadata={"projectId": str(project_id), "algorithm": envelope["algorithm"]},
        )
