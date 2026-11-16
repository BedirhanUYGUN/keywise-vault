import logging

from sqlalchemy import select

from app.core.errors import ConflictAppError, ExternalServiceAppError, ForbiddenAppError, NotFoundAppError, ValidationAppError
from app.db.models import AccountTypeEnum, Organization, Project, Team, TeamMember, User
from app.db.repositories import team_repo
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.invite_repo import create_invite_record, revoke_pending_team_invites
from app.db.repositories.organization_repo import company_admin_organization
from app.services.policies.resource_budget_policy import ResourceBudgetPolicy
from app.services.email_service import EmailSendError, is_email_configured, send_team_invite_email


logger = logging.getLogger(__name__)


class TeamService:
    def __init__(self, db):
        self.db = db

    def _organization(self, actor, *, lock=False):
        organization_id = company_admin_organization(self.db, actor.id)
        if organization_id is None:
            raise ForbiddenAppError(public_message="Ekipleri yalnızca şirket yöneticisi yönetebilir.")
        if lock:
            ResourceBudgetPolicy(self.db).lock(organization_id)
            if company_admin_organization(self.db, actor.id) != organization_id:
                raise ForbiddenAppError(public_message="Şirket yönetici yetkisi gerekli.")
        return organization_id

    def directory(self, actor):
        organization_id = self._organization(actor)
        owner_id = self.db.get(Organization, organization_id).owner_user_id
        return {
            "teams": team_repo.list_teams(self.db, organization_id),
            "people": [
                {"id": user.id, "name": user.display_name, "email": user.email, "isActive": user.is_active,
                 "companyRole": "admin" if user.company_admin or user.id == owner_id else "member"}
                for user in team_repo.team_people(self.db, organization_id)
            ],
            "projects": [
                {"id": project.id, "slug": project.slug, "name": project.name}
                for project in self.db.scalars(
                    select(Project).where(Project.organization_id == organization_id).order_by(Project.name)
                )
            ],
        }

    def pending_vault_access(self, actor, team_id):
        team = self._get(self._organization(actor), team_id)
        return team_repo.pending_vault_access(self.db, team, actor.id)

    def create(self, actor, payload):
        organization_id = self._organization(actor, lock=True)
        name = self._available_name(organization_id, payload.name)
        members = self._validate_members(organization_id, payload.memberIds)
        team = team_repo.create_team(self.db, organization_id, name, name.casefold())
        team_repo.replace_members(self.db, team.id, members)
        result = {"id": team.id, "name": name, "memberIds": members, "grants": []}
        self._commit(actor, "team_created", team)
        return result

    def rename(self, actor, team_id, name):
        organization_id = self._organization(actor, lock=True)
        team = self._get(organization_id, team_id)
        updated = self._available_name(organization_id, name, team_id)
        if team.name != updated:
            team.name = updated
            team.name_key = updated.casefold()
            self._commit(actor, "team_renamed", team)

    def remove(self, actor, team_id):
        team = self._get(self._organization(actor, lock=True), team_id)
        self.db.delete(team)
        self._commit(actor, "team_deleted", team)

    def update_person_teams(self, actor, user_id, team_ids):
        organization_id = self._organization(actor, lock=True)
        person = self.db.scalar(select(User).where(
            User.id == user_id, User.organization_id == organization_id, User.account_type == AccountTypeEnum.company,
        ))
        if person is None:
            raise NotFoundAppError(public_message="Şirket üyesi bulunamadı.")
        selected = set(team_ids)
        owned = set(self.db.scalars(select(Team.id).where(Team.organization_id == organization_id, Team.id.in_(selected))))
        if selected != owned:
            raise NotFoundAppError(public_message="Ekip bulunamadı.")
        removed = team_repo.replace_person_teams(self.db, organization_id, person.id, selected)
        if removed:
            revoke_pending_team_invites(self.db, removed, [person.email.strip().lower()])
        add_audit_event(
            self.db, actor_user_id=str(actor.id), project_slug=None, action="person_teams_updated", target_type="user",
            target_id=str(person.id), metadata={"name": person.display_name, "teamIds": sorted(str(team_id) for team_id in selected)},
        )
        self.db.commit()

    def update_members(self, actor, team_id, members):
        organization_id = self._organization(actor, lock=True)
        team = self._get(organization_id, team_id)
        selected = self._validate_members(organization_id, members)
        removed = list(self.db.scalars(select(User.email).join(TeamMember, TeamMember.user_id == User.id)
                                        .where(TeamMember.team_id == team.id, TeamMember.user_id.not_in(selected))))
        if removed:
            revoke_pending_team_invites(self.db, [team.id], [email.strip().lower() for email in removed])
        team_repo.replace_members(self.db, team.id, selected)
        self._commit(actor, "team_members_updated", team)

    def invite_by_email(self, actor, team_id, payload, background_tasks):
        organization_id = self._organization(actor, lock=True)
        team = self._get(organization_id, team_id)
        if not is_email_configured():
            raise ExternalServiceAppError(status_code=503, public_message="E-posta gönderimi yapılandırılmamış.")
        email = str(payload.email).strip().lower()
        revoke_pending_team_invites(self.db, [team.id], [email])
        invite, code = create_invite_record(
            self.db, team_id=team.id, created_by=actor.id, recipient_email=email,
            expires_in_hours=payload.expiresInHours, max_uses=1,
        )
        add_audit_event(
            self.db, actor_user_id=str(actor.id), project_slug=None, action="team_invite_created", target_type="team_invite",
            target_id=str(invite.id), metadata={"teamId": str(team.id), "name": team.name},
        )
        team_name, inviter_name = team.name, actor.display_name
        self.db.commit()
        background_tasks.add_task(_send_team_invite, email, code, team_name, inviter_name, payload.expiresInHours)
        return {"sent": True, "email": email}

    def update_project(self, actor, team_id, project_id, environments, project_permissions=None):
        organization_id = self._organization(actor, lock=True)
        team = self._get(organization_id, team_id)
        project = self.db.scalar(select(Project).where(Project.id == project_id, Project.organization_id == organization_id))
        if project is None:
            raise NotFoundAppError(public_message="Proje bulunamadı.")
        if len({grant.environment for grant in environments}) != len(environments):
            raise ValidationAppError(public_message="Her ortam için tek bir izin seçin.")
        team_repo.replace_grants(self.db, team.id, project.id, environments)
        if project_permissions is not None:
            team_repo.replace_project_operations(self.db, team.id, project.id, project_permissions)
        self._commit(actor, "team_project_access_updated", team, project.slug)

    def _get(self, organization_id, team_id):
        team = team_repo.get_team(self.db, organization_id, team_id)
        if team is None:
            raise NotFoundAppError(public_message="Ekip bulunamadı.")
        return team

    def _available_name(self, organization_id, value, current_id=None):
        name = " ".join(value.split())
        if not name:
            raise ValidationAppError(public_message="Ekip adı gerekli.")
        match = self.db.scalar(select(Team.id).where(Team.organization_id == organization_id, Team.name_key == name.casefold()))
        if match is not None and match != current_id:
            raise ConflictAppError(public_message="Bu ekip adı zaten kullanılıyor.")
        return name

    def _validate_members(self, organization_id, members):
        unique_members = list(dict.fromkeys(members))
        allowed = {user.id for user in team_repo.team_people(self.db, organization_id)}
        if not allowed.issuperset(unique_members):
            raise NotFoundAppError(public_message="Şirket üyesi bulunamadı.")
        return unique_members

    def _commit(self, actor, action, team, project_slug=None):
        add_audit_event(
            self.db, actor_user_id=str(actor.id), project_slug=project_slug, action=action,
            target_type="team", target_id=str(team.id), metadata={"name": team.name},
        )
        self.db.commit()


def _send_team_invite(email, code, team_name, inviter_name, expire_hours):
    try:
        send_team_invite_email(email, invite_code=code, team_name=team_name,
                               inviter_name=inviter_name, expire_hours=expire_hours)
    except EmailSendError:
        logger.warning("Team invitation email delivery failed")
