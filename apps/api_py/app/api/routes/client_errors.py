import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.api.deps import get_current_user_optional
from app.core.logging import log_event, redact_sensitive_data
from app.core.rate_limit import check_rate_limit
from app.schemas.client_errors import ClientErrorReport


router = APIRouter(tags=["client-errors"])
logger = logging.getLogger(__name__)


@router.post("/client-errors", status_code=status.HTTP_202_ACCEPTED)
def report_client_error(
    payload: ClientErrorReport,
    request: Request,
    user: Optional[object] = Depends(get_current_user_optional),
):
    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(
        key=f"client_errors:{client_ip}",
        limit=30,
        window_seconds=60,
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many client error reports.",
        )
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
