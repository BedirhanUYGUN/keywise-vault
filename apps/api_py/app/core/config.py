import base64
from functools import lru_cache
from typing import List

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        enable_decoding=False,
    )

    APP_ENV: str = "development"
    APP_NAME: str = "Keywise API"
    API_PREFIX: str = ""
    LOG_LEVEL: str = "INFO"

    DATABASE_URL: str = ""
    DB_POOL_SIZE: int = 5
    DB_MAX_OVERFLOW: int = 10
    DB_POOL_TIMEOUT: int = 30
    DB_POOL_RECYCLE: int = 300
    DB_POOL_PRE_PING: bool = True

    JWT_SECRET_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    SECRET_ENCRYPTION_KEY: str = ""
    CORS_ORIGINS: List[str] = ["http://localhost:5173"]

    ACCESS_TOKEN_COOKIE_NAME: str = "access_token"
    REFRESH_TOKEN_COOKIE_NAME: str = "refresh_token"
    COOKIE_SECURE: bool = True
    COOKIE_SAMESITE: str = "lax"
    # COOKIE_SAMESITE="lax" works when the frontend uses a same-origin proxy
    # (e.g., Cloudflare Pages /api/* -> Render). Set COOKIE_SAMESITE="none" only when the
    # browser must send cookies cross-origin (for example a frontend on a
    # different domain hitting the API directly). "none" requires COOKIE_SECURE=true.
    COOKIE_PATH: str = "/"
    COOKIE_DOMAIN: str = ""

    SUPABASE_AUTH_ENABLED: bool = False
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_AUTO_PROVISION_USERS: bool = False
    SUPABASE_DEFAULT_ROLE: str = "viewer"
    ALLOW_OPEN_REGISTRATION: bool = True

    RESEND_API_KEY: str = ""
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_USE_TLS: bool = True
    PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = 15
    EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES: int = 60 * 24
    SERVICE_TOKEN_EXPIRE_DAYS: int = 90
    FRONTEND_URL: str = "http://localhost:5173"

    @field_validator("COOKIE_SAMESITE", mode="before")
    @classmethod
    def validate_cookie_samesite(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in {"lax", "strict", "none"}:
            raise ValueError("COOKIE_SAMESITE must be 'lax', 'strict', or 'none'")
        return normalized

    @model_validator(mode="after")
    def auto_cookie_secure(self):
        app_env = self.APP_ENV.strip().lower()
        if app_env == "development":
            self.COOKIE_SECURE = False
        if app_env == "production" and not self.COOKIE_SECURE:
            raise ValueError("COOKIE_SECURE must be true in production")
        if self.COOKIE_SAMESITE == "none" and not self.COOKIE_SECURE:
            raise ValueError("COOKIE_SAMESITE='none' requires COOKIE_SECURE=true")
        if app_env == "production" and self.COOKIE_SAMESITE == "none":
            raise ValueError("COOKIE_SAMESITE='none' is disabled until CSRF protection is configured")
        if "*" in self.CORS_ORIGINS:
            raise ValueError("CORS_ORIGINS wildcard ('*') is not allowed")
        return self

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def split_origins(cls, value):
        def normalize(item: str) -> str:
            candidate = item.strip().rstrip("/")
            if not candidate:
                return ""
            if candidate == "*":
                return "*"
            if candidate.startswith("http://") or candidate.startswith("https://"):
                return candidate
            return f"https://{candidate}"

        if isinstance(value, str):
            return [normalize(item) for item in value.split(",") if normalize(item)]
        return value

    @field_validator("DATABASE_URL")
    @classmethod
    def required_values(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Required configuration is missing")

        if normalized.startswith("postgres://"):
            normalized = normalized.replace("postgres://", "postgresql+psycopg://", 1)
        elif normalized.startswith("postgresql://"):
            normalized = normalized.replace(
                "postgresql://", "postgresql+psycopg://", 1
            )
        elif normalized.startswith("postgresql+psycopg2://"):
            normalized = normalized.replace(
                "postgresql+psycopg2://", "postgresql+psycopg://", 1
            )

        return normalized

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def validate_jwt_secret(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("JWT_SECRET_KEY is required")
        if len(normalized) < 32:
            raise ValueError(
                "JWT_SECRET_KEY must be at least 32 characters for security"
            )
        return normalized

    @field_validator("SECRET_ENCRYPTION_KEY")
    @classmethod
    def validate_secret_encryption_key(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("SECRET_ENCRYPTION_KEY is required")

        try:
            decoded = base64.urlsafe_b64decode(normalized.encode("utf-8"))
        except Exception as exc:
            raise ValueError("SECRET_ENCRYPTION_KEY must be valid base64") from exc

        if len(decoded) != 32:
            raise ValueError(
                "SECRET_ENCRYPTION_KEY must decode to exactly 32 bytes (AES-256)"
            )

        return normalized

    @field_validator("SUPABASE_DEFAULT_ROLE")
    @classmethod
    def validate_supabase_default_role(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in {"admin", "member", "viewer"}:
            raise ValueError("SUPABASE_DEFAULT_ROLE must be admin, member or viewer")
        return normalized


@lru_cache()
def get_settings() -> Settings:
    return Settings()
