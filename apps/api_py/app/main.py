from contextlib import asynccontextmanager
import logging
import os
import time

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.deps import get_db_session
from app.api.router import api_router
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import (
    REQUEST_ID_HEADER,
    configure_logging,
    get_request_id,
    log_event,
    normalize_request_id,
    reset_request_id,
    set_request_id,
)
from app.db.session import engine


settings = get_settings()
configure_logging(settings.LOG_LEVEL)
logger = logging.getLogger(__name__)
IS_PRODUCTION = settings.APP_ENV.strip().lower() == "production"

# Render injects the deployed commit SHA into the container; CI's post-deploy
# smoke test polls /health/ready until this matches the commit it just built.
# (Settings ignores extra env vars, so a plain os.getenv keeps this decoupled.)
APP_VERSION = os.getenv("RENDER_GIT_COMMIT", "unknown")

if IS_PRODUCTION and not settings.RESEND_API_KEY and not settings.SMTP_HOST:
    logger.warning(
        "UYARI: E-posta gonderimi yapilandirilmamis. "
        "Sifre sifirlama e-postalari gonderilemeyecek. "
        "RESEND_API_KEY veya SMTP_HOST ayarlayin."
    )

@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    engine.dispose()


app = FastAPI(
    title=settings.APP_NAME,
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix=settings.API_PREFIX)


@app.middleware("http")
async def request_logging_middleware(request: Request, call_next):
    request_id = normalize_request_id(request.headers.get(REQUEST_ID_HEADER))
    token = set_request_id(request_id)
    request.state.request_id = request_id
    started_at = time.perf_counter()
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        return response
    finally:
        duration_ms = round((time.perf_counter() - started_at) * 1000, 2)
        should_log = not (
            request.url.path == "/health" and status_code < 400
        )
        if should_log:
            log_event(
                logger,
                logging.ERROR if status_code >= 500 else logging.INFO,
                "api.request",
                method=request.method,
                path=request.url.path,
                statusCode=status_code,
                durationMs=duration_ms,
                requestId=request_id,
                userId=getattr(request.state, "user_id", None),
            )
        if "response" in locals():
            response.headers[REQUEST_ID_HEADER] = request_id
        reset_request_id(token)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault(
        "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
    )
    response.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    )
    if IS_PRODUCTION:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


@app.exception_handler(AppError)
async def app_error_handler(request: Request, exc: AppError):
    request_id = getattr(request.state, "request_id", None) or get_request_id()
    log_event(
        logger,
        logging.WARNING if exc.status_code < 500 else logging.ERROR,
        "api.app_error",
        code=exc.code,
        statusCode=exc.status_code,
        path=request.url.path,
        requestId=request_id,
        context=exc.log_context,
    )
    response = JSONResponse(
        status_code=exc.status_code,
        content={
            "detail": exc.public_message,
            "code": exc.code,
            "requestId": request_id,
        },
    )
    response.headers[REQUEST_ID_HEADER] = request_id
    return response


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    request_id = getattr(request.state, "request_id", None) or get_request_id()
    response = JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "requestId": request_id},
        headers=exc.headers,
    )
    response.headers[REQUEST_ID_HEADER] = request_id
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    request_id = getattr(request.state, "request_id", None) or get_request_id()
    log_event(
        logger,
        logging.ERROR,
        "api.unhandled_exception",
        path=request.url.path,
        method=request.method,
        requestId=request_id,
        errorType=type(exc).__name__,
    )
    logger.error("Unhandled exception requestId=%s type=%s", request_id, type(exc).__name__)
    response = JSONResponse(
        status_code=500,
        content={
            "detail": "Beklenmeyen bir hata olustu.",
            "code": "INTERNAL_SERVER_ERROR",
            "requestId": request_id,
        },
    )
    response.headers[REQUEST_ID_HEADER] = request_id
    return response


@app.get("/health")
def health(db: Session = Depends(get_db_session)):
    db.execute(text("SELECT 1"))
    return {"ok": True, "version": APP_VERSION}


@app.get("/health/live")
def health_live():
    return {"ok": True}


@app.get("/health/ready")
def health_ready(db: Session = Depends(get_db_session)):
    db.execute(text("SELECT 1"))
    return {
        "ok": True,
        "version": APP_VERSION,
        "checks": {
            "database": "ok",
            "config": "ok",
            "email": "ok" if (settings.RESEND_API_KEY or settings.SMTP_HOST) else "not_configured",
        },
    }
