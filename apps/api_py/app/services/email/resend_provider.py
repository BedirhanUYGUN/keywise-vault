"""Resend API email provider."""

import logging
from typing import Optional

import httpx

from app.core.config import get_settings
from app.services.email.base import EmailProvider, EmailSendError

logger = logging.getLogger(__name__)


class ResendEmailProvider(EmailProvider):
    def send(
        self,
        *,
        to: str,
        subject: str,
        html: str,
        text: Optional[str] = None,
    ) -> None:
        settings = get_settings()
        if not settings.RESEND_API_KEY:
            raise EmailSendError("RESEND_API_KEY yapilandirilmamis.")

        # Yanlis yapilandirmayi gecerli gorunen bir placeholder ("noreply@example.com")
        # ile maskeleme: Resend dogrulanmamis domainden gonderimi reddeder/karantinaya
        # alir, bu da dogrulama/sifirlama maillerinin sessizce dusmesine yol acar.
        # Gonderen adresi yoksa gurultulu hata ver.
        from_email = settings.SMTP_FROM_EMAIL
        if not from_email:
            raise EmailSendError(
                "Gonderen adresi yapilandirilmamis (SMTP_FROM_EMAIL). "
                "Resend dogrulanmis bir gonderen adresi gerektirir."
            )

        try:
            response = httpx.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {settings.RESEND_API_KEY}",
                    "Content-Type": "application/json",
                },
                json={
                    "from": from_email,
                    "to": [to],
                    "subject": subject,
                    "html": html,
                    **({"text": text} if text else {}),
                },
                timeout=10.0,
            )
        except httpx.HTTPError as exc:
            logger.exception("Resend API baglanti hatasi: %s", to)
            raise EmailSendError(f"Resend API baglanti hatasi: {exc}") from exc

        if response.status_code not in (200, 201):
            logger.error("Resend API hata %s: %s", response.status_code, response.text)
            raise EmailSendError(f"Resend API hata: {response.status_code}")
