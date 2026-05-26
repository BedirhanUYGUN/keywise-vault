from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.db.models.enums import EnvironmentEnum, RoleEnum
from app.db.repositories.membership_repo import (
    has_environment_export_access,
    has_project_access,
)


router = APIRouter(tags=["exports"])

PLAINTEXT_EXPORT_DISABLED_DETAIL = (
    "Plaintext export backend tarafinda devre disidir; export client tarafinda "
    "sifrelenmis veriler cozulerek uretilmelidir."
)


@router.get("/exports/{project_id}")
def export_project(
    project_id: str,
    env: EnvironmentEnum = Query(...),
    format: str = Query(...),
    tag: Optional[str] = Query(None),
    reason: Optional[str] = Query(None),
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    normalized_reason = (reason or "").strip()
    if len(normalized_reason) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Export reason is required",
        )

    if user.role == RoleEnum.viewer:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Viewer cannot export by default",
        )

    if not has_project_access(db, str(user.id), project_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    if not has_environment_export_access(db, str(user.id), project_id, env):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail=PLAINTEXT_EXPORT_DISABLED_DETAIL,
    )


@router.get("/exports/{project_id}/all")
def export_project_all_envs(
    project_id: str,
    format: str = Query(...),
    tag: Optional[str] = Query(None),
    reason: Optional[str] = Query(None),
    user=Depends(get_current_user),
    db: Session = Depends(get_db_session),
):
    """Tum ortamlar icin secret'lari export eder."""
    normalized_reason = (reason or "").strip()
    if len(normalized_reason) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Export reason is required",
        )

    if user.role == RoleEnum.viewer:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Viewer cannot export by default",
        )

    if not has_project_access(db, str(user.id), project_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail=PLAINTEXT_EXPORT_DISABLED_DETAIL,
    )
