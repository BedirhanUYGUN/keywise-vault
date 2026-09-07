from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.core.errors import ForbiddenAppError
from app.db.repositories.audit_repo import add_audit_event
from app.db.repositories.organization_repo import (
    get_organization_id,
    is_organization_owner,
)
from app.db.repositories.users_repo import create_user, list_users, update_user
from app.schemas.users import UserCreateRequest, UserOut, UserUpdateRequest


router = APIRouter(prefix="/users", tags=["users"])


def _assert_org_owner(db: Session, user) -> None:
    """Kullanici yonetimi organizasyon sahibine aittir.

    Eskiden global `admin` rolune bakiliyordu; o rol kiraci tanimadigi icin bir
    kiracinin admin'i digerinin kullanicilarini yonetebiliyordu.
    """
    if not is_organization_owner(db, str(user.id), user.organization_id):
        raise ForbiddenAppError(public_message="Forbidden")


@router.get("", response_model=List[UserOut])
def get_users(
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    # Kendi organizasyonundaki kullanicilar: projeye uye eklerken kime
    # ekleyecegini gormek icin herkesin buna ihtiyaci var.
    return list_users(db, organization_id=user.organization_id)


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_new_user(
    payload: UserCreateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    _assert_org_owner(db, user)
    try:
        # Acilan hesap, acan kisinin organizasyonuna girer.
        created = create_user(
            db,
            email=payload.email,
            display_name=payload.displayName,
            role=payload.role.value,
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
            metadata={"email": created["email"], "role": created["role"].value},
        )
        db.commit()
        return created
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(exc)
        ) from exc


@router.patch("/{user_id}", response_model=UserOut)
def patch_user(
    user_id: str,
    payload: UserUpdateRequest,
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    _assert_org_owner(db, user)
    # Hedef kullanici ayni organizasyonda olmali; degilse varligini bile
    # sizdirmamak icin 404.
    hedef_org = get_organization_id(db, user_id)
    if hedef_org is None or hedef_org != user.organization_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    data = payload.model_dump(exclude_unset=True)
    role_raw = data.get("role")
    role_value = getattr(role_raw, "value", role_raw)
    updated = update_user(
        db,
        user_id,
        display_name=data.get("displayName"),
        role=role_value,
        is_active=data.get("isActive"),
        password=data.get("password"),
    )
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )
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
