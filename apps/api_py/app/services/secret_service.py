"""Secret use-case service.

Route'lar bu service'i cagirir. Service ic akis:
  1. Repository ile veri erisimi
  2. Audit event yazimi
  3. db.commit() (UnitOfWork siniri)

Servis HTTPException firlatmaz; domain exception (`AppError` ailesi) firlatir
ve FastAPI exception handler bu hatalari HTTP yanitlarina cevirir.
"""

from contextlib import contextmanager
from typing import Dict, List, Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import (
    ConflictAppError,
    ForbiddenAppError,
    NotFoundAppError,
    ValidationAppError,
)
from app.db.models import AccountTypeEnum, Environment, Secret
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.domain_repo import LegacySecretMigrationRequired, resolve_project_slug
from app.db.repositories.organization_repo import organization_id_for_project
from app.db.repositories.secret_repo import (
    create_secret,
    delete_secret,
    get_legacy_secret_value_for_upgrade,
    get_secret_for_user,
    get_secret_value,
    list_secret_versions,
    list_secrets,
    restore_secret_version,
    update_secret,
)
from app.services.policies import QuotaPolicy
from app.services.policies.project_access_policy import ProjectAccessPolicy
from app.services.policies.resource_budget_policy import ResourceBudgetPolicy
from app.services.trash_service import TrashService

# (environment_id, key_name) benzersizligi: normalizasyon sonrasi iki kayit ayni
# ada dusebilir. 500 yerine net bir 409 don.
_DUPLICATE_KEY_MESSAGE = "Bu ortamda ayni ortam degisken adina sahip bir anahtar zaten var."


class SecretService:
    def __init__(self, db: Session):
        self.db = db

    @contextmanager
    def _admission(self, *, user_id: str, project_slug=None, env=None, secret_id=None):
        if secret_id is not None:
            secret = get_secret_for_user(self.db, user_id, secret_id)
            if secret is None:
                raise NotFoundAppError(public_message="Secret not found")
            project_slug = resolve_project_slug(self.db, secret.project_id)
            env = self.db.scalar(select(Environment.name).where(Environment.id == secret.environment_id))
        policy = ProjectAccessPolicy(self.db)
        policy.assert_can_write_env(user_id, project_slug, env)
        organization_id = organization_id_for_project(self.db, project_slug)
        budget = ResourceBudgetPolicy(self.db)
        try:
            before = budget.begin(organization_id)
            policy.assert_can_write_env(user_id, project_slug, env)
            if secret_id is not None:
                # The row may have changed while another transaction held the
                # admission mutex. Never mutate a pre-lock identity-map copy.
                if self.db.get(Secret, secret.id, populate_existing=True) is None:
                    raise NotFoundAppError(public_message="Secret not found")
            yield organization_id
            budget.finish(organization_id, before)
        except Exception:
            self.db.rollback()
            raise

    def list_for_project(
        self,
        *,
        user_id: str,
        project_slug: str,
        env=None,
        provider: Optional[str] = None,
        tag: Optional[str] = None,
        secret_type: Optional[str] = None,
        limit: int = 20,
        offset: int = 0,
        include_encrypted: bool = True,
        require_export_permission: bool = False,
    ) -> Dict:
        return list_secrets(
            self.db,
            user_id,
            project_slug=project_slug,
            env=env,
            provider=provider,
            tag=tag,
            secret_type=secret_type,
            limit=limit,
            offset=offset,
            include_encrypted=include_encrypted,
            require_export_permission=require_export_permission,
        )

    def create(
        self,
        *,
        user_id: str,
        project_slug: str,
        payload: Dict,
    ) -> Dict:
        try:
            with self._admission(user_id=user_id, project_slug=project_slug, env=payload["environment"]) as organization_id:
                QuotaPolicy(self.db).assert_can_add_secret(organization_id)
                created = create_secret(self.db, user_id, project_slug, payload)
        except PermissionError as exc:
            raise ForbiddenAppError(public_message="Forbidden") from exc
        except ValueError as exc:
            raise ValidationAppError(public_message=str(exc)) from exc
        except IntegrityError as exc:
            self.db.rollback()
            raise ConflictAppError(public_message=_DUPLICATE_KEY_MESSAGE) from exc

        add_audit_event(
            self.db,
            actor_user_id=user_id,
            project_slug=project_slug,
            action="secret_created",
            target_type="secret",
            target_id=created["id"],
            metadata={"secretName": created["name"]},
        )
        self.db.commit()
        return created

    def update(
        self,
        *,
        user_id: str,
        secret_id: str,
        payload: Dict,
    ) -> Dict:
        try:
            with self._admission(user_id=user_id, secret_id=secret_id):
                updated = update_secret(self.db, user_id, secret_id, payload)
        except PermissionError as exc:
            raise ForbiddenAppError(public_message="Forbidden") from exc
        except IntegrityError as exc:
            self.db.rollback()
            raise ConflictAppError(public_message=_DUPLICATE_KEY_MESSAGE) from exc
        if not updated:
            raise NotFoundAppError(public_message="Secret not found")

        add_audit_event(
            self.db,
            actor_user_id=user_id,
            project_slug=updated["projectId"],
            action="secret_updated",
            target_type="secret",
            target_id=updated["id"],
            metadata={"secretName": updated["name"]},
        )
        self.db.commit()
        return updated

    def delete(
        self,
        *,
        actor,
        secret_id: str,
    ) -> None:
        if actor.account_type == AccountTypeEnum.company:
            try:
                target = UUID(secret_id)
            except ValueError as exc:
                raise NotFoundAppError(public_message="Kayıt bulunamadı.") from exc
            TrashService(self.db).move_secret(actor, target)
            return
        user_id = str(actor.id)
        secret = get_secret_for_user(self.db, user_id, secret_id)
        if secret is None:
            raise NotFoundAppError(public_message="Secret not found")
        slug = resolve_project_slug(self.db, secret.project_id)
        ResourceBudgetPolicy(self.db).lock(organization_id_for_project(self.db, slug))
        if self.db.get(Secret, secret.id, populate_existing=True) is None:
            raise NotFoundAppError(public_message="Secret not found")
        try:
            deleted = delete_secret(self.db, user_id, secret_id)
        except PermissionError as exc:
            raise ForbiddenAppError(public_message="Forbidden") from exc
        if not deleted:
            raise NotFoundAppError(public_message="Secret not found")

        add_audit_event(
            self.db,
            actor_user_id=user_id,
            project_slug=deleted["projectId"],
            action="secret_deleted",
            target_type="secret",
            target_id=deleted["id"],
            metadata={"secretName": deleted["name"], "event": "deleted"},
        )
        self.db.commit()

    def reveal(
        self,
        *,
        user_id: str,
        secret_id: str,
    ) -> Dict:
        # LegacySecretMigrationRequired bilincli olarak yakalanmiyor: route
        # 410 Gone'a ozellestirilmis HTTP cevap dondurur.
        value = get_secret_value(self.db, user_id, secret_id)
        # Yalnizca gercek "yok / erisim yok" durumunu 404'e cevir. `if not value`
        # bos/falsy bir yapiyi (ornegin decrypt sonrasi {}) da 404 sayardi ve
        # olasi bir veri-butunlugu sorununu "Secret not found" arkasina gizlerdi.
        if value is None:
            raise NotFoundAppError(public_message="Secret not found")

        add_audit_event(
            self.db,
            actor_user_id=user_id,
            project_slug=value["projectId"],
            action="secret_revealed",
            target_type="secret",
            target_id=secret_id,
            metadata={"secretName": value["keyName"]},
        )
        self.db.commit()
        return value

    def reveal_legacy_for_upgrade(
        self,
        *,
        user_id: str,
        secret_id: str,
    ) -> Dict:
        """Eski (backend) kaydin degerini yukseltme icin bir kez verir; denetime yazar."""
        try:
            value = get_legacy_secret_value_for_upgrade(self.db, user_id, secret_id)
        except ValueError as exc:
            raise ConflictAppError(public_message=str(exc)) from exc
        if value is None:
            raise NotFoundAppError(public_message="Secret not found")
        add_audit_event(
            self.db,
            actor_user_id=user_id,
            project_slug=value["projectId"],
            action="secret_legacy_upgrade_revealed",
            target_type="secret",
            target_id=secret_id,
            metadata={"secretName": value["keyName"]},
        )
        self.db.commit()
        return value

    def list_versions(
        self,
        *,
        user_id: str,
        secret_id: str,
    ) -> List[Dict]:
        versions = list_secret_versions(self.db, user_id, secret_id)
        if versions is None:
            raise NotFoundAppError(public_message="Secret not found")
        return versions

    def restore_version(
        self,
        *,
        user_id: str,
        secret_id: str,
        version: int,
    ) -> Dict:
        try:
            with self._admission(user_id=user_id, secret_id=secret_id):
                restored = restore_secret_version(self.db, user_id, secret_id, version)
        except PermissionError as exc:
            raise ForbiddenAppError(public_message="Forbidden") from exc
        except ValueError as exc:
            raise ValidationAppError(public_message=str(exc)) from exc
        if not restored:
            raise NotFoundAppError(public_message="Secret not found")

        add_audit_event(
            self.db,
            actor_user_id=user_id,
            project_slug=restored["projectId"],
            action="secret_restored",
            target_type="secret",
            target_id=restored["id"],
            metadata={"secretName": restored["name"], "restoredVersion": version},
        )
        self.db.commit()
        return restored


# Re-export for route-level catch.
__all__ = ["SecretService", "LegacySecretMigrationRequired"]
