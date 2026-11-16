from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.core.errors import ForbiddenAppError, ValidationAppError
from app.db.models import AccountTypeEnum, User
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.organization_repo import (
    get_organization_id,
    company_admin_organization,
    is_organization_owner,
)
from app.db.repositories.users_repo import create_user, list_users, update_user
from app.services.policies import QuotaPolicy
from app.services.policies.resource_budget_policy import ResourceBudgetPolicy
from app.schemas.users import UserCreateRequest, UserOut, UserUpdateRequest
from app.schemas.vault import AdminVaultPromotion
from app.services.company_vault_service import CompanyVaultService


router = APIRouter(prefix="/users", tags=["users"])


def _assert_user_management(db: Session, user) -> None:
    allowed = (
        company_admin_organization(db, user.id) is not None
        if user.account_type == AccountTypeEnum.company
        else is_organization_owner(db, str(user.id), user.organization_id)
    )
    if not allowed:
        raise ForbiddenAppError(public_message="Forbidden")


@router.get("", response_model=List[UserOut])
def get_users(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    # Kendi organizasyonundaki kullanicilar: projeye uye eklerken kime
    # ekleyecegini gormek icin herkesin buna ihtiyaci var.
    if user.account_type == AccountTypeEnum.company:
        _assert_user_management(db, user)
    return list_users(db, organization_id=user.organization_id)


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_new_user(
    payload: UserCreateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    _assert_user_management(db, user)
    QuotaPolicy(db).assert_can_add_member(user.organization_id)
    try:
        # Acilan hesap, acan kisinin organizasyonuna girer.
        created = create_user(
            db,
            email=payload.email,
            display_name=payload.displayName,
            password=payload.password,
            organization_id=user.organization_id,
        )
        add_audit_event(
            db,
            actor_user_id=str(user.id),
            project_slug=None,
            action="user_created",
            target_type="user",
            target_id=created["id"],
            metadata={"email": created["email"]},
        )
        db.commit()
        return created
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.get("/{user_id}/admin-vault", response_model=AdminVaultPromotion)
def get_admin_vault_promotion(
    user_id: str,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    _assert_user_management(db, user)
    target = db.get(User, user_id) if get_organization_id(db, user_id) == user.organization_id else None
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return CompanyVaultService(db).promotion_plan(user, target)


@router.patch("/{user_id}", response_model=UserOut)
def patch_user(
    user_id: str,
    payload: UserUpdateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    _assert_user_management(db, user)
    # Hedef kullanici ayni organizasyonda olmali; degilse varligini bile
    # sizdirmamak icin 404.
    hedef_org = get_organization_id(db, user_id)
    if hedef_org is None or hedef_org != user.organization_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    data = payload.model_dump(exclude_unset=True)
    new_role = data.get("companyRole")
    owner_id = None
    if user.account_type == AccountTypeEnum.company:
        org = ResourceBudgetPolicy(db).lock(user.organization_id)
        owner_id = org.owner_user_id
        _assert_user_management(db, user)
        target = db.get(User, user_id, populate_existing=True, with_for_update=True)
        if target is None or target.organization_id != org.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
        if owner_id != user.id and (target.id == owner_id or target.company_admin or new_role is not None):
            raise ForbiddenAppError(public_message="Yönetici yetkilerini şirket sahibi düzenleyebilir.")
        if new_role is not None and (target.id == owner_id or target.account_type != AccountTypeEnum.company):
            raise ForbiddenAppError(public_message="Bu hesabın şirket rolü değiştirilemez.")
        promoting = new_role == "admin" and not target.company_admin
        reactivating_admin = (
            target.company_admin and new_role != "member" and not target.is_active and data.get("isActive") is True
        )
        if promoting or reactivating_admin:
            if (not target.is_active and data.get("isActive") is not True) or data.get("isActive") is False:
                raise ValidationAppError(public_message="Yönetici yetkisi için hesap etkin olmalı.")
            if data.get("password"):
                raise ValidationAppError(public_message="Rolü ve şifreyi ayrı ayrı değiştirin.")
            CompanyVaultService(db).stage_promotion(user, target, payload.adminVault)
    elif new_role is not None:
        raise ForbiddenAppError(public_message="Forbidden")
    updated = update_user(
        db,
        user_id,
        display_name=data.get("displayName"),
        is_active=data.get("isActive"),
        password=data.get("password"),
        company_admin=new_role == "admin" if new_role is not None else None,
        owner_id=owner_id,
    )
    if not updated:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    action = "user_disabled" if data.get("isActive") is False else "user_updated"
    add_audit_event(
        db,
        actor_user_id=str(user.id),
        project_slug=None,
        action=action,
        target_type="user",
        target_id=user_id,
        metadata={
            "changedFields": list(data.keys()),
            "isActive": updated["isActive"],
        },
    )
    db.commit()
    return updated
