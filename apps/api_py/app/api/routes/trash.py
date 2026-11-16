from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db_session
from app.schemas.trash import TrashEntryOut
from app.services.trash_service import TrashService

router = APIRouter(prefix="/trash", tags=["trash"])


@router.get("", response_model=list[TrashEntryOut])
def list_trash(user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    return TrashService(db).list_entries(user)


@router.post("/{entry_id}/restore", status_code=204)
def restore_from_trash(entry_id: UUID, user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    TrashService(db).review(user, entry_id, purge=False)


@router.delete("/{entry_id}", status_code=204)
def purge_from_trash(entry_id: UUID, user=Depends(get_current_user), db: Session = Depends(get_db_session)):
    TrashService(db).review(user, entry_id, purge=True)
