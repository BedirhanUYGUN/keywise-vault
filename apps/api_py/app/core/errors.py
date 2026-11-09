from typing import Any, Dict, Optional


class AppError(Exception):
    status_code = 500
    code = "APP_ERROR"
    public_message = "Islem tamamlanamadi."

    def __init__(
        self,
        *,
        code: Optional[str] = None,
        public_message: Optional[str] = None,
        status_code: Optional[int] = None,
        log_context: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.code = code or self.code
        self.public_message = public_message or self.public_message
        self.status_code = status_code or self.status_code
        self.log_context = log_context or {}
        super().__init__(self.public_message)


class ValidationAppError(AppError):
    status_code = 400
    code = "VALIDATION_ERROR"


class ForbiddenAppError(AppError):
    status_code = 403
    code = "FORBIDDEN"
    public_message = "Bu islem icin yetkiniz yok."


class NotFoundAppError(AppError):
    status_code = 404
    code = "NOT_FOUND"
    public_message = "Kayit bulunamadi."


class ConflictAppError(AppError):
    status_code = 409
    code = "CONFLICT"


class QuotaExceededAppError(AppError):
    """Plan siniri asildi.

    402 secildi: 403 "yetkin yok" demek olurdu, oysa kullanici yetkili ama
    plani yetmiyor. Istemci bu ikisini ayirt edip farkli mesaj gosterebilmeli.
    """

    status_code = 402
    code = "QUOTA_EXCEEDED"
    public_message = "Plan sinirina ulasildi."


class ExternalServiceAppError(AppError):
    status_code = 502
    code = "EXTERNAL_SERVICE_ERROR"
    public_message = "Harici servis yanit vermedi."


class ResourceStorageLimitAppError(AppError):
    status_code = 413
    code = "RESOURCE_STORAGE_LIMIT"
    public_message = "Güvenli depolama sınırına ulaşıldı. Kayıtları azaltın veya yöneticiyle iletişime geçin."


class ResourceWriteRateAppError(AppError):
    status_code = 429
    code = "RESOURCE_WRITE_RATE_LIMIT"
    public_message = "Çok fazla kayıt değişikliği yapıldı. Bir dakika sonra tekrar deneyin."
