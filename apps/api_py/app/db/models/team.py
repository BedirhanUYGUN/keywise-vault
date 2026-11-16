from uuid import UUID, uuid4

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Team(Base):
    __tablename__ = "teams"
    __table_args__ = (UniqueConstraint("organization_id", "name_key", name="uq_team_name"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    organization_id: Mapped[UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(80))
    name_key: Mapped[str] = mapped_column(String(240))


class TeamMember(Base):
    __tablename__ = "team_members"

    team_id: Mapped[UUID] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)


class TeamGrant(Base):
    __tablename__ = "team_grants"
    __table_args__ = (CheckConstraint("environment in ('local', 'dev', 'prod')", name="ck_team_grant_env"),)

    team_id: Mapped[UUID] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True)
    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True, index=True)
    environment: Mapped[str] = mapped_column(String(5), primary_key=True)
    can_edit: Mapped[bool] = mapped_column(Boolean)
    can_export: Mapped[bool] = mapped_column(Boolean)


class TeamProjectPermission(Base):
    __tablename__ = "team_project_permissions"
    __table_args__ = (CheckConstraint("can_edit_project or can_trash_project", name="ck_team_project_permission_enabled"),)

    team_id: Mapped[UUID] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True)
    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True, index=True)
    can_edit_project: Mapped[bool] = mapped_column(Boolean)
    can_trash_project: Mapped[bool] = mapped_column(Boolean)
