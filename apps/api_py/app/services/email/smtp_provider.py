"""SMTP email provider."""

import logging
import smtplib
import ssl
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

from app.core.config import get_settings
from app.services.email.base import EmailProvider, EmailSendError

logger = logging.getLogger(__name__)


class SmtpEmailProvider(EmailProvider):
    def send(
        self,
        *,
        to: str,
        subject: str,
        html: str,
        text: Optional[str] = None,
    ) -> None:
        settings = get_settings()
        if not settings.SMTP_HOST:
            raise EmailSendError("SMTP_HOST yapilandirilmamis.")

        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = settings.SMTP_FROM_EMAIL or settings.SMTP_USER
        msg["To"] = to
        if text:
            msg.attach(MIMEText(text, "plain", "utf-8"))
        msg.attach(MIMEText(html, "html", "utf-8"))

        try:
            server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15)
            if settings.SMTP_USE_TLS:
                server.starttls(context=ssl.create_default_context())
            if settings.SMTP_USER:
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.sendmail(msg["From"], [to], msg.as_string())
            server.quit()
        except Exception:
            logger.error("SMTP_DELIVERY_FAILED")
            raise EmailSendError("SMTP e-posta gönderimi tamamlanamadı.") from None
