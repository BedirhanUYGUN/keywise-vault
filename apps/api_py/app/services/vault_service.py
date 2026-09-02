"""Vault use-case service."""

from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.errors import ForbiddenAppError, NotFoundAppError
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.domain_repo import resolve_project_id
from app.db.repositories.vault_repo import (
    get_project_vault_key_for_user,
    get_user_vault_profile,
    is_project_member_by_id,
    list_project_vault_member_statuses,
    upsert_project_vault_key,
    upsert_user_vault_profile,
)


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
        actor_user_id: str,
        project_id: str,
        target_user_id: str,
        encrypted_project_key: Dict[str, Any],
        algorithm: str,
    ) -> Dict:
        project_id = self._resolve_project_uuid(project_id)
        result = upsert_project_vault_key(
            self.db,
            actor_user_id=actor_user_id,
            project_id=project_id,
            target_user_id=target_user_id,
            encrypted_project_key=encrypted_project_key,
        )
        if result is None:
            raise ForbiddenAppError(public_message="Forbidden")
        add_audit_event(
            self.db,
            actor_user_id=actor_user_id,
            project_slug=project_id,
            action="project_vault_key_wrapped",
            target_type="user",
            target_id=target_user_id,
            metadata={"projectId": project_id, "algorithm": algorithm},
        )
        self.db.commit()
        return result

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
