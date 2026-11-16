from datetime import datetime
from typing import Generator, List, Optional

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import decode_token, is_current_session
from app.db.repositories.membership_repo import get_assignments
from app.db.repositories.users_repo import get_user_by_id
from app.db.session import get_db


def get_db_session() -> Generator[Session, None, None]:
    yield from get_db()


def _extract_token(request: Request) -> str:
    auth_header = request.headers.get("authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:]

    settings = get_settings()
    cookie_token = request.cookies.get(settings.ACCESS_TOKEN_COOKIE_NAME)
    if cookie_token:
        return cookie_token

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    request: Request, db: Session = Depends(get_db_session)
):
    token = _extract_token(request)
    payload = decode_token(token)
    if not payload or payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token"
        )

    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token"
        )

    user = get_user_by_id(db, user_id)
    if not is_current_session(payload, user):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found"
        )
    request.state.user_id = str(user.id)
    return user


def get_current_user_optional(
    request: Request, db: Session = Depends(get_db_session)
):
    try:
        return get_current_user(request, db)
    except HTTPException:
        return None


def parse_optional_datetime(value: Optional[str] = None):
    if not value:
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid datetime format"
        )


def user_profile_response(user, db: Session):
    from app.db.models import AccountTypeEnum
    from app.db.repositories.organization_repo import company_admin_organization, is_organization_owner

    company_role = None
    if user.account_type == AccountTypeEnum.company:
        company_role = "admin" if company_admin_organization(db, user.id) else "member"

    return {
        "id": str(user.id),
        "email": user.email,
        "name": user.display_name,
        "accountType": user.account_type,
        "organizationId": str(user.organization_id) if user.organization_id else None,
        "isOwner": is_organization_owner(db, str(user.id), user.organization_id),
        "companyRole": company_role,
        "assignments": get_assignments(db, str(user.id)),
        "preferences": user.preferences or {},
    }
