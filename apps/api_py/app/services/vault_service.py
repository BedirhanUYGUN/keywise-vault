"""Vault use-case service."""

from typing import Any, Dict, List, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.errors import ConflictAppError, ForbiddenAppError, NotFoundAppError
from app.db.models import AccountTypeEnum, User
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.domain_repo import resolve_project_id
from app.db.repositories.vault_repo import (
    get_project_vault_key_for_user,
    get_user_vault_profile,
    is_project_member_by_id,
    list_project_vault_member_statuses,
    lock_vault_public_keys,
    lock_project_for_vault_key_write,
    project_has_vault_key_material,
    upsert_project_vault_key,
    upsert_user_vault_profile,
)
from app.schemas.vault import ProjectVaultKeyUpsertRequest
from app.services.company_vault_service import CompanyVaultService
from app.services.policies.project_access_policy import ProjectAccessPolicy
from app.services.policies.resource_budget_policy import ResourceBudgetPolicy


class VaultService:
    def __init__(self, db: Session):
        self.db = db

    def _resolve_project_uuid(self, project_id: str) -> str:
        """Web istemcisi proje kimligi olarak slug gonderir; UUID'ye cevir.

        Slug'in dogrudan `_to_uuid`'e gitmesi vault akisini 404 yerine 403
        ile kiriyordu (zero-knowledge bootstrap production'da hic calismadi).
        """
        project_uuid = resolve_project_id(self.db, project_id)
        if project_uuid is None:
            raise NotFoundAppError(public_message="Project not found")
        return str(project_uuid)

    # ---- User vault profile -------------------------------------------
    def get_user_profile(self, *, user_id: str) -> Dict:
        profile = get_user_vault_profile(self.db, user_id)
        if not profile:
            return {"configured": False}
        return profile

    def upsert_user_profile(
        self,
        *,
        user_id: str,
        public_key: Dict[str, Any],
        encrypted_private_key: Dict[str, Any],
        kdf: Dict[str, Any],
        kdf_name: str,
        public_key_curve: str,
        recovery_envelope: Optional[Dict[str, Any]] = None,
        commit: bool = True,
    ) -> Dict:
        # Capture the previous publicKey before upsert so the audit event can
        # signal whether this call actually rotated the user's vault identity
        # key pair (for example, an explicit forgotten-password reset).
        existing = get_user_vault_profile(self.db, user_id)
        previous_public_key = existing.get("publicKey") if existing else None
        rotated = (
            previous_public_key is not None and previous_public_key != public_key
        )

        profile = upsert_user_vault_profile(
            self.db,
            user_id=user_id,
            public_key=public_key,
            encrypted_private_key=encrypted_private_key,
            kdf=kdf,
            recovery_envelope=recovery_envelope,
        )
        add_audit_event(
            self.db,
            actor_user_id=user_id,
            project_slug=None,
            action="vault_profile_updated",
            target_type="vault_profile",
            target_id=user_id,
            metadata={
                "publicKeyCurve": public_key_curve,
                "kdf": kdf_name,
                "scheme": encrypted_private_key.get("scheme"),
                "hasRecoveryEnvelope": recovery_envelope is not None,
                "rotated": rotated,
            },
        )
        # commit=False: cagiran taraf (ornegin /me/credentials) sifre hash'i ile
        # ayni transaction'da commit eder (UnitOfWork siniri).
        if commit:
            self.db.commit()
        return profile

    # ---- Project vault key (per-member) -------------------------------
    def get_project_vault_key(
        self, *, project_id: str, user_id: str
    ) -> Dict:
        project_id = self._resolve_project_uuid(project_id)
        result = get_project_vault_key_for_user(
            self.db, project_id=project_id, user_id=user_id
        )
        if result is None:
            if not is_project_member_by_id(self.db, project_id, user_id):
                raise ForbiddenAppError(public_message="Forbidden")
            raise NotFoundAppError(public_message="Project vault key not found")
        return result

    def upsert_project_vault_key(
        self,
        *,
        actor: User,
        project_id: str,
        target_user_id: str,
        payload: ProjectVaultKeyUpsertRequest,
        only_if_missing: bool = False,
    ) -> Dict:
        project_id = self._resolve_project_uuid(project_id)
        actor_user_id = str(actor.id)
        policy = ProjectAccessPolicy(self.db)
        company = actor.account_type == AccountTypeEnum.company
        if company:
            policy.assert_can_wrap_project_key(actor_user_id, project_id, target_user_id)
            ResourceBudgetPolicy(self.db).lock(actor.organization_id)
        if not lock_project_for_vault_key_write(self.db, project_id):
            raise NotFoundAppError(public_message="Project not found")
        policy.assert_can_wrap_project_key(actor_user_id, project_id, target_user_id)
        encrypted_project_key = payload.encryptedProjectKey.model_dump()
        # Path UUID spellings are equivalent; authorization above also verifies
        # validity/membership before this canonical self-target comparison.
        actor_user_id = str(UUID(actor_user_id))
        target_user_id = str(UUID(target_user_id))
        actor_key = get_project_vault_key_for_user(
            self.db, project_id=project_id, user_id=actor_user_id
        )
        if only_if_missing:
            if actor_key is None:
                raise ForbiddenAppError(public_message="Forbidden")
            existing = get_project_vault_key_for_user(self.db, project_id=project_id, user_id=target_user_id)
            if existing is not None:
                self.db.commit()
                return existing
        if payload.recipientPublicKey is not None:
            recipient_id = UUID(target_user_id)
            current_public_key = lock_vault_public_keys(self.db, [recipient_id]).get(recipient_id)
            if current_public_key != payload.recipientPublicKey.model_dump():
                raise ConflictAppError(
                    code="PROJECT_VAULT_RECIPIENT_CHANGED",
                    public_message="Üyenin kasa anahtarı değişti. Güncel durumla tekrar deneyin.",
                )
        if actor_user_id == target_user_id and actor_key is not None:
            if actor_key["encryptedProjectKey"] == encrypted_project_key:
                # An identical retry neither rewrites the row nor duplicates audit.
                self.db.commit()
                return actor_key
            # Old clients cache their proposed key after a successful PUT. A
            # silent 200 with the winner's envelope would let them encrypt with
            # the losing key, so a different self-envelope must fail explicitly.
            raise ConflictAppError(
                code="PROJECT_VAULT_KEY_EXISTS",
                public_message=(
                    "Proje kasa anahtarı zaten oluşturulmuş. Mevcut anahtarı yeniden alın."
                ),
            )
        if actor_key is None:
            if project_has_vault_key_material(self.db, project_id):
                raise ConflictAppError(
                    code="PROJECT_VAULT_KEY_SHARE_REQUIRED",
                    public_message="Proje kasa anahtarı paylaşılmalı. Yeni anahtar oluşturulmadı.",
                )
            if company:
                if actor_user_id != target_user_id:
                    raise ForbiddenAppError(public_message="İlk kasa anahtarı oturum sahibi tarafından kurulmalı.")
                CompanyVaultService(self.db).stage_initial_admin_keys(
                    actor, UUID(project_id), payload.adminEnvelopes, payload.creatorPublicKey
                )
        elif payload.adminEnvelopes:
            raise ConflictAppError(public_message="Proje kasası zaten kurulmuş.")
        result = upsert_project_vault_key(
            self.db,
            actor_user_id=actor_user_id,
            project_id=project_id,
            target_user_id=target_user_id,
            encrypted_project_key=encrypted_project_key,
        )
        add_audit_event(
            self.db,
            actor_user_id=actor_user_id,
            project_slug=project_id,
            action="project_vault_key_wrapped",
            target_type="user",
            target_id=target_user_id,
            metadata={"projectId": project_id, "algorithm": payload.encryptedProjectKey.algorithm},
        )
        self.db.commit()
        return result

    def list_initialization_recipients(self, *, actor: User, project_id: str):
        project_uuid = self._resolve_project_uuid(project_id)
        ProjectAccessPolicy(self.db).assert_can_wrap_project_key(str(actor.id), project_uuid, str(actor.id))
        if project_has_vault_key_material(self.db, project_uuid):
            raise ConflictAppError(
                code="PROJECT_VAULT_KEY_SHARE_REQUIRED",
                public_message="Proje kasası zaten kurulmuş. Mevcut anahtar kullanılmalı.",
            )
        if actor.account_type != AccountTypeEnum.company:
            return []
        recipients = CompanyVaultService(self.db).initialization_recipients(actor)
        return [{"userId": user_id, "publicKey": key} for user_id, key in recipients.items()]

    def list_member_statuses(
        self, *, actor_user_id: str, project_id: str
    ) -> List[Dict[str, Any]]:
        project_id = self._resolve_project_uuid(project_id)
        result = list_project_vault_member_statuses(
            self.db,
            actor_user_id=actor_user_id,
            project_id=project_id,
        )
        if result is None:
            raise ForbiddenAppError(public_message="Forbidden")
        return result
