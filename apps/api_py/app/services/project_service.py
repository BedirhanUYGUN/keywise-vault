"""Project use-case service."""

from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.errors import (
    ConflictAppError,
    ExternalServiceAppError,
    ForbiddenAppError,
    NotFoundAppError,
    ValidationAppError,
)
from app.db.models import Project, Team
from app.db.models.enums import AccountTypeEnum, EnvironmentEnum, RoleEnum
from app.db.repositories.domain_repo import resolve_project_id
from app.db.repositories.trash_repo import get_project
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.invite_repo import join_by_invite
from app.db.repositories.membership_repo import (
    add_member_to_project,
    remove_member_from_project,
    set_environment_access,
    set_member_project_operations,
)
from app.db.repositories.organization_repo import organization_id_for_project
from app.db.repositories.project_repo import (
    create_project,
    delete_project,
    list_all_projects,
    list_managed_projects_for_user,
    update_project,
)
from app.services.policies import ProjectAccessPolicy
from app.services.policies.resource_budget_policy import ResourceBudgetPolicy
from app.services.trash_service import TrashService


def record_invite_join(db, actor, target, source):
    is_team = isinstance(target, Team)
    add_audit_event(
        db, actor_user_id=str(actor.id), project_slug=None if is_team else target.slug,
        action="team_member_joined" if is_team else "member_joined",
        target_type="team" if is_team else "project_member",
        target_id=str(target.id if is_team else actor.id),
        metadata={"source": source, "role": "member" if is_team else "viewer"},
    )


class ProjectService:
    def __init__(self, db: Session):
        self.db = db
        self.policy = ProjectAccessPolicy(db)

    # ---- Listing -------------------------------------------------------
    def list_visible(self, *, actor) -> List[Dict]:
        return list_managed_projects_for_user(self.db, str(actor.id))

    # ---- Authorization helper -----------------------------------------
    def _assert_can_manage(self, actor, project_id: str) -> None:
        self.policy.assert_can_manage(actor, project_id)

    # ---- Davet kabulu ---------------------------------------------------
    def accept_invite(self, *, actor, code: str, background_tasks) -> Dict:
        """Accept an invitation using an existing authenticated account."""
        try:
            joined = join_by_invite(self.db, user=actor, code=code, defer_email_verification=True)
        except PermissionError as exc:
            raise ForbiddenAppError(public_message=str(exc)) from exc
        except ValueError as exc:
            raise ValidationAppError(public_message=str(exc)) from exc

        target = joined.target
        if joined.pending_verification:
            from app.services.auth_service import issue_email_verification
            from app.services.email_service import EmailSendError

            try:
                issue_email_verification(self.db, actor, background_tasks=background_tasks)
            except EmailSendError as exc:
                raise ExternalServiceAppError(status_code=503, public_message="Doğrulama e-postası gönderilemedi.") from exc
        else:
            record_invite_join(self.db, actor, target, "invite_accept")
            self.db.commit()
        pending = {"pendingVerification": True} if joined.pending_verification else {}
        if isinstance(target, Team):
            return {"teamName": target.name, "role": RoleEnum.member.value, **pending}
        return {
            "projectId": target.slug,
            "projectName": target.name,
            "role": RoleEnum.viewer.value,
            **pending,
        }

    # ---- Project CRUD --------------------------------------------------
    def create(
        self,
        *,
        actor,
        slug: str,
        name: str,
        description: str,
        tags: List[str],
    ) -> Dict:
        try:
            created = create_project(
                self.db,
                slug=slug,
                name=name,
                description=description,
                tags=tags,
                created_by=str(actor.id),
            )
        except ValueError as exc:
            raise ConflictAppError(public_message=str(exc)) from exc

        add_audit_event(
            self.db,
            actor_user_id=str(actor.id),
            project_slug=created["slug"],
            action="project_created",
            target_type="project",
            target_id=created["id"],
            metadata={"slug": created["slug"], "name": created["name"]},
        )
        self.db.commit()
        return created

    def update(
        self,
        *,
        actor,
        project_id: str,
        name: Optional[str],
        description: Optional[str],
        tags: Optional[List[str]],
        changed_fields: List[str],
    ) -> Dict:
        if actor.account_type == AccountTypeEnum.company:
            resolved = resolve_project_id(self.db, project_id)
            if resolved is None:
                raise NotFoundAppError(public_message="Project not found")
            project = get_project(self.db, resolved)
            if project is None:
                raise NotFoundAppError(public_message="Project not found")
            self.policy.assert_can_edit_project(actor, project)
            ResourceBudgetPolicy(self.db).lock(actor.organization_id)
            project = get_project(self.db, resolved)
            if project is None:
                raise NotFoundAppError(public_message="Project not found")
            self.policy.assert_can_edit_project(actor, project)
            project_id = str(project.id)
        else:
            self._assert_can_manage(actor, project_id)
        updated = update_project(
            self.db,
            project_id,
            name=name,
            description=description,
            tags=tags,
        )
        if not updated:
            raise NotFoundAppError(public_message="Project not found")
        if not self.policy.can_manage(actor, project_id):
            updated["members"] = []
        add_audit_event(
            self.db,
            actor_user_id=str(actor.id),
            project_slug=project_id,
            action="project_updated",
            target_type="project",
            target_id=project_id,
            metadata={"changedFields": changed_fields},
        )
        self.db.commit()
        return updated

    def delete(self, *, actor, project_id: str) -> None:
        if actor.account_type == AccountTypeEnum.company:
            resolved = resolve_project_id(self.db, project_id)
            if resolved is None:
                raise NotFoundAppError(public_message="Proje bulunamadı.")
            TrashService(self.db).move_project(actor, resolved)
            return
        self._assert_can_manage(actor, project_id)

        project = self.db.get(Project, project_id)
        if not project:
            raise NotFoundAppError(public_message="Project not found")

        ResourceBudgetPolicy(self.db).lock(organization_id_for_project(self.db, project_id))

        add_audit_event(
            self.db,
            actor_user_id=str(actor.id),
            project_slug=project_id,
            action="project_deleted",
            target_type="project",
            target_id=project_id,
            metadata={"slug": project.slug, "name": project.name},
        )
        if not delete_project(self.db, project_id):
            raise NotFoundAppError(public_message="Project not found")
        self.db.commit()

    # ---- Member management --------------------------------------------
    def update_member_project_operations(self, actor, project_id, user_id, permissions):
        if actor.account_type != AccountTypeEnum.company:
            raise ForbiddenAppError(public_message="Bu izinler şirket projeleri içindir.")
        self._assert_can_manage(actor, project_id)
        ResourceBudgetPolicy(self.db).lock(actor.organization_id)
        self._assert_can_manage(actor, project_id)
        project_uuid = resolve_project_id(self.db, project_id)
        if project_uuid is None or not set_member_project_operations(
            self.db, project_uuid, actor.organization_id, user_id,
            can_edit=permissions.canEditProject, can_trash=permissions.canTrashProject,
        ):
            raise NotFoundAppError(public_message="Doğrudan proje üyesi bulunamadı.")
        add_audit_event(
            self.db, actor_user_id=str(actor.id), project_slug=project_id,
            action="member_project_permissions_updated", target_type="user", target_id=str(user_id),
            metadata=permissions.model_dump(),
        )
        self.db.commit()

    def add_member(
        self,
        *,
        actor,
        project_id: str,
        user_id: str,
        role: RoleEnum,
    ) -> Dict:
        self._assert_can_manage(actor, project_id)
        result = add_member_to_project(self.db, project_id, user_id, role.value)
        if not result:
            raise NotFoundAppError(public_message="Project or user not found")
        add_audit_event(
            self.db,
            actor_user_id=str(actor.id),
            project_slug=project_id,
            action="member_added",
            target_type="user",
            target_id=user_id,
            metadata={"role": role.value},
        )
        self.db.commit()
        return result

    def update_member_role(
        self,
        *,
        actor,
        project_id: str,
        user_id: str,
        role: RoleEnum,
    ) -> Dict:
        self._assert_can_manage(actor, project_id)
        result = add_member_to_project(self.db, project_id, user_id, role.value)
        if not result:
            raise NotFoundAppError(public_message="Project or user not found")
        add_audit_event(
            self.db,
            actor_user_id=str(actor.id),
            project_slug=project_id,
            action="member_role_changed",
            target_type="user",
            target_id=user_id,
            metadata={"role": role.value},
        )
        self.db.commit()
        return result

    def remove_member(
        self,
        *,
        actor,
        project_id: str,
        user_id: str,
    ) -> None:
        self._assert_can_manage(actor, project_id)
        if actor.account_type == AccountTypeEnum.company:
            ResourceBudgetPolicy(self.db).lock(actor.organization_id)
            self._assert_can_manage(actor, project_id)
        if not remove_member_from_project(self.db, project_id, user_id):
            raise NotFoundAppError(public_message="Member not found")
        add_audit_event(
            self.db,
            actor_user_id=str(actor.id),
            project_slug=project_id,
            action="member_removed",
            target_type="user",
            target_id=user_id,
            metadata={},
        )
        self.db.commit()

    # ---- Environment access -------------------------------------------
    def set_environment_access(
        self,
        *,
        actor,
        project_id: str,
        user_id: str,
        environment: EnvironmentEnum,
        can_read: bool,
        can_export: bool,
    ) -> Dict:
        self._assert_can_manage(actor, project_id)
        success = set_environment_access(
            self.db,
            project_id,
            user_id,
            environment,
            can_read,
            can_export,
        )
        if not success:
            raise NotFoundAppError(public_message="Project or environment not found")
        add_audit_event(
            self.db,
            actor_user_id=str(actor.id),
            project_slug=project_id,
            action="env_access_changed",
            target_type="user",
            target_id=user_id,
            metadata={
                "environment": environment.value,
                "canRead": can_read,
                "canExport": can_export,
            },
        )
        self.db.commit()
        return {"ok": True}
