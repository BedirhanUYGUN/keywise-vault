from typing import Optional

from hashlib import sha256

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_db_session
from app.core.rate_limit import check_rate_limit
from app.db.models.enums import EnvironmentEnum
from app.db.repositories.service_token_repo import validate_service_token_for_project


router = APIRouter(prefix="/service-access", tags=["service-access"])

PLAINTEXT_SERVICE_EXPORT_DISABLED_DETAIL = (
    "Plaintext service export backend tarafinda devre disidir; "
    "export client tarafinda yapilmalidir."
)


@router.get("/projects/{project_id}/exports")
def service_export_project(
    request: Request,
    project_id: str,
    env: EnvironmentEnum = Query(...),
    format: str = Query(...),
    tag: Optional[str] = Query(default=None),
    x_service_token: Optional[str] = Header(default=None, alias="X-Service-Token"),
    db: Session = Depends(get_db_session),
):
    _ = (project_id, env, format, tag)
    if not x_service_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="X-Service-Token header is required",
        )

    client_ip = request.client.host if request.client else "unknown"
    token_hash = sha256(x_service_token.encode("utf-8")).hexdigest()
    if not check_rate_limit(
        f"svc:{client_ip}:{token_hash}",
        limit=30,
        window_seconds=60,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded",
        )

    if not validate_service_token_for_project(
        db, service_token=x_service_token, project_slug=project_id
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid service token",
        )

    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail=PLAINTEXT_SERVICE_EXPORT_DISABLED_DETAIL,
    )
