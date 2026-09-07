from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import get_current_user
from app.schemas.imports import (
    ImportCommitOut,
    ImportCommitRequest,
    ImportPreviewOut,
    ImportPreviewRequest,
)


router = APIRouter(prefix="/imports", tags=["imports"])


PLAINTEXT_IMPORT_DISABLED_DETAIL = (
    "Plaintext import backend tarafinda devre disidir; "
    "import client tarafinda sifrelenmelidir."
)


@router.post("/preview", response_model=ImportPreviewOut)
def preview_import(
    payload: ImportPreviewRequest,
    user=Depends(get_current_user),
):
    _ = (payload, user)
    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail=PLAINTEXT_IMPORT_DISABLED_DETAIL,
    )


@router.post("/commit", response_model=ImportCommitOut)
def commit_import(
    payload: ImportCommitRequest,
    user=Depends(get_current_user),
):
    _ = (payload, user)
    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail=PLAINTEXT_IMPORT_DISABLED_DETAIL,
    )
