"""Email provider factory.

Config'e gore Resend veya SMTP provider donderir. Yapilandirma yoksa
`EmailSendError` firlatir.
"""

from app.core.config import get_settings
from app.services.email.base import EmailProvider, EmailSendError
from app.services.email.resend_provider import ResendEmailProvider
from app.services.email.smtp_provider import SmtpEmailProvider


def is_email_configured() -> bool:
    """Gercek bir gonderimin denenebilecegini bildirir (network yapmaz).

    Resend secildiyse dogrulanmis bir gonderen adresi (SMTP_FROM_EMAIL) sarttir;
    aksi halde Resend gonderimi reddeder, yani sadece RESEND_API_KEY yeterli
    degildir. SMTP icin SMTP_HOST yeterlidir (gonderen SMTP_USER'a duser).

    Bu kontrol, "e-posta hic yapilandirilmamis" durumunu sessiz bir kalici
    kilit yerine senkron ve gurultulu sekilde reddetmek icin kayit / yeniden
    gonderim yollarinda kullanilir (login, e-posta dogrulamasiyla bloke).
    """
    settings = get_settings()
    if settings.RESEND_API_KEY:
        return bool(settings.SMTP_FROM_EMAIL)
    if settings.SMTP_HOST:
        return True
    return False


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
