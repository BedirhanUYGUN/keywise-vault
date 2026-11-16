from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.db.models.enums import AccountTypeEnum, EnvironmentEnum
from app.db.repositories.secret_repo import list_secrets
from app.schemas.secrets import SecretPageOut


router = APIRouter(tags=["search"])


@router.get("/search", response_model=SecretPageOut)
def search(
    q: str = Query(default=""),
    project: Optional[str] = Query(default=None),
    provider: Optional[str] = Query(default=None),
    tag: Optional[str] = Query(default=None),
    environment: Optional[EnvironmentEnum] = Query(default=None),
    type: Optional[str] = Query(default=None),
    host: Optional[str] = Query(default=None, max_length=255),
    permission: Optional[str] = Query(default=None, max_length=120),
    resource: Optional[str] = Query(default=None, max_length=500),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    return list_secrets(
        db,
        str(user.id),
        q=q,
        project_slug=project,
        provider=provider,
        tag=tag,
        env=environment,
        secret_type=type,
        host=host,
        permission=permission,
        resource=resource,
        limit=limit,
        offset=offset,
        include_encrypted=user.account_type != AccountTypeEnum.company,
    )
