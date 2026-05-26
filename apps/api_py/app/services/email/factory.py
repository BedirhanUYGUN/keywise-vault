"""Email provider factory.

Config'e gore Resend veya SMTP provider donderir. Yapilandirma yoksa
`EmailSendError` firlatir.
"""

from app.core.config import get_settings
from app.services.email.base import EmailProvider, EmailSendError
from app.services.email.resend_provider import ResendEmailProvider
from app.services.email.smtp_provider import SmtpEmailProvider


def get_email_provider() -> EmailProvider:
    settings = get_settings()
    if settings.RESEND_API_KEY:
        return ResendEmailProvider()
    if settings.SMTP_HOST:
        return SmtpEmailProvider()
    raise EmailSendError(
        "E-posta gonderimi yapilandirilmamis. "
        "RESEND_API_KEY veya SMTP_HOST ayarlayin."
    )
