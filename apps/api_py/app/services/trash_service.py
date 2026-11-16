from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.core.errors import ConflictAppError, ForbiddenAppError, NotFoundAppError
from app.db.models import AccountTypeEnum, Environment, TrashEntry
from app.db.repositories import trash_repo
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.organization_repo import company_admin_organization
from app.services.policies.project_access_policy import ProjectAccessPolicy
from app.services.policies.resource_budget_policy import ResourceBudgetPolicy


class TrashService:
    def __init__(self, db: Session):
        self.db = db
        self.access = ProjectAccessPolicy(db)
        self.budget = ResourceBudgetPolicy(db)

    def list_entries(self, actor):
        self._require_company(actor)
        is_admin = company_admin_organization(self.db, actor.id) == actor.organization_id
        return trash_repo.list_entries(self.db, actor.organization_id, None if is_admin else actor.id)

    def move_project(self, actor, project_id):
        self._require_company(actor)
        project = trash_repo.get_project(self.db, project_id)
        if project is None or project.organization_id != actor.organization_id:
            raise NotFoundAppError(public_message="Proje bulunamadı.")
        self.access.assert_can_trash_project(actor, project)
        self.budget.lock(actor.organization_id)
        project = trash_repo.get_project(self.db, project_id)
        if project is None or project.organization_id != actor.organization_id:
            raise NotFoundAppError(public_message="Proje bulunamadı.")
        self.access.assert_can_trash_project(actor, project)
        self._move(actor, project, project, "project", None)

    def move_secret(self, actor, secret_id):
        self._require_company(actor)
        self._authorized_secret(actor, secret_id)
        self.budget.lock(actor.organization_id)
        secret, project, environment = self._authorized_secret(actor, secret_id)
        self._move(actor, project, secret, "secret", environment)

    def _authorized_secret(self, actor, secret_id):
        secret = trash_repo.get_secret(self.db, secret_id)
        if secret is None:
            raise NotFoundAppError(public_message="Kayıt bulunamadı.")
        project = trash_repo.get_project(self.db, secret.project_id)
        if project is None or project.organization_id != actor.organization_id:
            raise NotFoundAppError(public_message="Kayıt bulunamadı.")
        environment = self.db.get(Environment, secret.environment_id).name
        self.access.assert_can_write_env(str(actor.id), project.slug, environment)
        return secret, project, environment.value

    def _move(self, actor, project, resource, kind, environment):
        now = datetime.now(UTC)
        resource.trashed_at = now
        entry = TrashEntry(
            organization_id=project.organization_id,
            project_id=project.id,
            target_id=resource.id,
            kind=kind,
            name=resource.name,
            project_name=project.name,
            environment=environment,
            requested_by_id=actor.id,
            requested_by=actor.display_name,
            requested_at=now,
            status="pending",
        )
        self.db.add(entry)
        self._audit(actor, project, entry, "trashed")
        self.db.commit()

    def review(self, actor, entry_id, *, purge):
        self._require_company(actor)
        self._require_admin(actor)
        self.budget.lock(actor.organization_id)
        self._require_admin(actor)
        entry = trash_repo.find_entry(self.db, actor.organization_id, entry_id)
        if entry is None:
            raise NotFoundAppError(public_message="Silme talebi bulunamadı.")
        if entry.status != "pending":
            raise ConflictAppError(public_message="Bu silme talebi zaten sonuçlandırılmış.")
        project = trash_repo.get_project(self.db, entry.project_id, include_trashed=True)
        if project is None or project.organization_id != actor.organization_id:
            raise NotFoundAppError(public_message="Proje bulunamadı.")
        now = datetime.now(UTC)
        if entry.kind == "project":
            resource = project
            if purge:
                trash_repo.purge_child_entries(self.db, entry, now)
        else:
            if project.trashed_at is not None:
                raise ConflictAppError(public_message="Önce projeyi Çöp Kutusu’ndan geri yükleyin.")
            resource = trash_repo.get_secret(self.db, entry.target_id, include_trashed=True)
            if resource is None or resource.project_id != project.id:
                raise NotFoundAppError(public_message="Kayıt bulunamadı.")
        self._audit(actor, project, entry, "purged" if purge else "restored_from_trash")
        if purge:
            self.db.delete(resource)
        else:
            resource.trashed_at = None
        entry.status = "purged" if purge else "restored"
        entry.reviewed_at = now
        self.db.commit()

    @staticmethod
    def _require_company(actor):
        if actor.account_type != AccountTypeEnum.company or actor.organization_id is None:
            raise ForbiddenAppError(public_message="Çöp Kutusu şirket hesapları için kullanılabilir.")

    def _require_admin(self, actor):
        if company_admin_organization(self.db, actor.id) != actor.organization_id:
            raise ForbiddenAppError(public_message="Bu işlemi yalnızca şirket yöneticisi yapabilir.")

    def _audit(self, actor, project, entry, action):
        add_audit_event(
            self.db,
            actor_user_id=str(actor.id),
            project_slug=project.slug,
            action=f"{entry.kind}_{action}",
            target_type=entry.kind,
            target_id=str(entry.target_id),
            metadata={"slug": project.slug, "secretName" if entry.kind == "secret" else "name": entry.name},
        )
