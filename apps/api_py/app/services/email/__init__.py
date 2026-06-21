"""Email gonderimi strategy pattern.

`EmailProvider` soyut sinif, `ResendEmailProvider` ve `SmtpEmailProvider`
somut implementasyonlar. `get_email_provider()` factory config'e gore secer.
"""

from app.services.email.base import EmailProvider, EmailSendError
from app.services.email.factory import get_email_provider, is_email_configured

__all__ = ["EmailProvider", "EmailSendError", "get_email_provider", "is_email_configured"]
