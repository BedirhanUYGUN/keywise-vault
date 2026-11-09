"""Centralized authorization checks for project-scoped operations.

Tum yetki kontrolleri tek noktada toplanir. Class metodlari pure (yan etkisiz)
ve sadece DB session uzerinden okuma yapar.
"""

from typing import Union

from sqlalchemy.orm import Session

from app.core.errors import ForbiddenAppError
from app.db.models.enums import EnvironmentEnum, RoleEnum
from app.db.repositories.membership_repo import (
    get_project_member_role,
    has_environment_export_access,
    has_environment_read_access,
    has_project_access,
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

    # ---- Project management (yalnizca proje admin'i) --------------------
    def can_manage(self, actor, project_id: str) -> bool:
        # Global rol kestirmesi (`actor.role == admin` -> her projeye erisim)
        # kaldirildi: cok kiracili kurulumda bir kiracinin admin'ini digerinin
        # projesine sokuyordu. Tek yetki kaynagi proje uyeligidir.
        return can_manage_project(self.db, str(actor.id), project_id)

    def assert_can_manage(self, actor, project_id: str) -> None:
        if not self.can_manage(actor, project_id):
            raise ForbiddenAppError(public_message="Forbidden")

    def assert_can_wrap_project_key(
        self, actor_user_id: str, project_id: str, target_user_id: str
    ) -> None:
        if not can_manage_project(self.db, actor_user_id, project_id):
            raise ForbiddenAppError(public_message="Forbidden")
        if not is_project_member_by_id(self.db, project_id, target_user_id):
            raise ForbiddenAppError(public_message="Forbidden")

    # ---- Project membership --------------------------------------------
    def can_access_project(self, user_id: str, project_slug: str) -> bool:
        return has_project_access(self.db, user_id, project_slug)

    def assert_can_access_project(self, user_id: str, project_slug: str) -> None:
        if not self.can_access_project(user_id, project_slug):
            raise ForbiddenAppError(public_message="Forbidden")

    def assert_can_write_env(self, user_id: str, project_slug: str, env) -> None:
        """Authorize before inspecting tenant budget or write-rate state."""
        if get_project_member_role(self.db, user_id, project_slug) not in (RoleEnum.admin, RoleEnum.member):
            raise ForbiddenAppError(public_message="Forbidden")
        self.assert_can_read_env(user_id, project_slug, env)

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
