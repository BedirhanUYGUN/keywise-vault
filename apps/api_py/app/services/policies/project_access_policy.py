"""Centralized authorization checks for project-scoped operations.

Tum yetki kontrolleri tek noktada toplanir. Class metodlari pure (yan etkisiz)
ve sadece DB session uzerinden okuma yapar.
"""

from typing import Union
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ForbiddenAppError
from app.db.models import AccountTypeEnum, EnvironmentEnum, Project, RoleEnum, User
from app.db.repositories.domain_repo import resolve_project_slug
from app.db.repositories.organization_repo import company_admin_organization, organization_id_for_project
from app.db.repositories.membership_repo import (
    get_project_member_role,
    has_environment_export_access,
    has_environment_edit_access,
    has_environment_read_access,
    has_project_access,
    project_operation_permission,
)
from app.db.repositories.project_repo import can_manage_project
from app.db.repositories.vault_repo import is_project_member_by_id


class ProjectAccessPolicy:
    """Project ve environment seviyesinde yetki kararlari.

    Tum metodlar bir DB session aldigi icin instance bazli; her route veya
    service icinde policy = ProjectAccessPolicy(db) ile insa edilir.
    """

    def __init__(self, db: Session):
        self.db = db

    def can_manage(self, actor, project_id: str) -> bool:
        return can_manage_project(self.db, str(actor.id), project_id)

    def assert_can_manage(self, actor, project_id: str) -> None:
        if not self.can_manage(actor, project_id):
            raise ForbiddenAppError(public_message="Forbidden")

    def assert_can_edit_project(self, actor, project) -> None:
        self._assert_project_operation(actor, project, "edit")

    def assert_can_trash_project(self, actor, project) -> None:
        self._assert_project_operation(actor, project, "trash")

    def _assert_project_operation(self, actor, project, operation) -> None:
        if actor.account_type != AccountTypeEnum.company:
            self.assert_can_manage(actor, str(project.id))
            return
        if project.organization_id is None or project.organization_id != actor.organization_id:
            raise ForbiddenAppError(public_message="Forbidden")
        if company_admin_organization(self.db, actor.id) == project.organization_id:
            return
        if not self.db.scalar(select(Project.id).where(Project.id == project.id, project_operation_permission(actor.id, operation))):
            raise ForbiddenAppError(public_message="Forbidden")

    def assert_can_wrap_project_key(
        self, actor_user_id: str, project_id: str, target_user_id: str
    ) -> None:
        if not is_project_member_by_id(self.db, project_id, target_user_id):
            raise ForbiddenAppError(public_message="Forbidden")
        if can_manage_project(self.db, actor_user_id, project_id):
            return
        slug = resolve_project_slug(self.db, UUID(project_id))
        org = organization_id_for_project(self.db, slug)
        company = self.db.scalar(select(User.organization_id).where(
            User.id == UUID(actor_user_id), User.account_type == AccountTypeEnum.company,
        ))
        role = get_project_member_role(self.db, actor_user_id, slug)
        self_target = UUID(actor_user_id) == UUID(target_user_id)
        if company is None or company != org or not self_target or role not in (RoleEnum.member, RoleEnum.admin):
            raise ForbiddenAppError(public_message="Forbidden")

    # ---- Project membership --------------------------------------------
    def can_access_project(self, user_id: str, project_slug: str) -> bool:
        return has_project_access(self.db, user_id, project_slug)

    def assert_can_access_project(self, user_id: str, project_slug: str) -> None:
        if not self.can_access_project(user_id, project_slug):
            raise ForbiddenAppError(public_message="Forbidden")

    def assert_can_write_env(self, user_id: str, project_slug: str, env) -> None:
        """Authorize before inspecting tenant budget or write-rate state."""
        if not has_environment_edit_access(self.db, user_id, project_slug, env):
            raise ForbiddenAppError(public_message="Forbidden")

    # ---- Environment-level access --------------------------------------
    def can_read_env(
        self,
        user_id: str,
        project_slug: str,
        env: Union[EnvironmentEnum, str],
    ) -> bool:
        return has_environment_read_access(self.db, user_id, project_slug, env)

    def assert_can_read_env(
        self,
        user_id: str,
        project_slug: str,
        env: Union[EnvironmentEnum, str],
    ) -> None:
        if not self.can_read_env(user_id, project_slug, env):
            raise ForbiddenAppError(public_message="Forbidden")

    def can_export_env(
        self,
        user_id: str,
        project_slug: str,
        env: Union[EnvironmentEnum, str],
    ) -> bool:
        return has_environment_export_access(self.db, user_id, project_slug, env)

    def assert_can_export_env(
        self,
        user_id: str,
        project_slug: str,
        env: Union[EnvironmentEnum, str],
    ) -> None:
        if not self.can_export_env(user_id, project_slug, env):
            raise ForbiddenAppError(public_message="Forbidden")
