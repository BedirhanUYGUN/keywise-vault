import logging
from typing import Optional

from fastapi import APIRouter, Depends, Request, status

from app.api.deps import get_current_user_optional
from app.core.logging import log_event, redact_sensitive_data
from app.schemas.client_errors import ClientErrorReport


router = APIRouter(tags=["client-errors"])
logger = logging.getLogger(__name__)


@router.post("/client-errors", status_code=status.HTTP_202_ACCEPTED)
def report_client_error(
    payload: ClientErrorReport,
    request: Request,
    user: Optional[object] = Depends(get_current_user_optional),
):
    log_event(
        logger,
        logging.WARNING,
        "client.error",
        message=payload.message,
        source=payload.source,
        path=payload.path,
        clientRequestId=payload.requestId,
        componentStack=payload.componentStack,
        metadata=redact_sensitive_data(payload.metadata),
        userId=str(user.id) if user else None,
        requestPath=str(request.url.path),
    )
    return {"ok": True}
