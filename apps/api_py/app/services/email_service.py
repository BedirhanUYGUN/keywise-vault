import logging
import smtplib
from html import escape
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class EmailSendError(Exception):
    """Raised when email sending fails."""


def _button(url: str, label: str) -> str:
    return (
        f'<a href="{escape(url)}" '
        'style="display:inline-block;background:#111827;color:#ffffff;'
        'text-decoration:none;font-weight:700;border-radius:8px;'
        'padding:13px 18px;margin:8px 0 14px;">'
        f"{escape(label)}</a>"
    )


def _build_email_html(*, title: str, intro: str, button_url: str, button_label: str, body: str) -> str:
    return (
        '<!doctype html><html><body style="margin:0;background:#f6f7f9;'
        'font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif;'
        'color:#111827;">'
        '<div style="display:none;max-height:0;overflow:hidden;color:transparent;">'
        f"{escape(intro)}</div>"
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" '
        'style="background:#f6f7f9;padding:32px 12px;"><tr><td align="center">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" '
        'style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;'
        'border-radius:14px;overflow:hidden;">'
        '<tr><td style="padding:22px 26px;border-bottom:1px solid #eef0f3;">'
        '<div style="font-size:14px;letter-spacing:.08em;text-transform:uppercase;'
        'color:#6b7280;font-weight:700;">Keywise</div>'
        '</td></tr>'
        '<tr><td style="padding:28px 26px 10px;">'
        f'<h1 style="font-size:24px;line-height:1.25;margin:0 0 14px;">{escape(title)}</h1>'
        f'<p style="font-size:15px;line-height:1.65;margin:0 0 18px;color:#374151;">{escape(intro)}</p>'
        f"{_button(button_url, button_label)}"
        f'<div style="font-size:14px;line-height:1.65;color:#4b5563;">{body}</div>'
        '</td></tr>'
        '<tr><td style="padding:18px 26px 26px;">'
        '<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;'
        'padding:14px 16px;font-size:13px;line-height:1.55;color:#4b5563;">'
        '<strong style="color:#111827;">Güvenlik notu:</strong> '
        'Keywise sizden asla şifrenizi veya key değerlerinizi e-posta ile istemez.'
        '</div>'
        '<p style="font-size:12px;line-height:1.55;color:#6b7280;margin:18px 0 0;">'
        'Bu e-posta Keywise güvenlik bildirimleri kapsamında gönderildi.</p>'
        '</td></tr></table></td></tr></table></body></html>'
    )


def _build_reset_email_html(reset_link: str, expire_minutes: int) -> str:
    body = (
        f"<p>Bu bağlantı <strong>{expire_minutes} dakika</strong> boyunca geçerlidir.</p>"
        "<p>Eğer bu isteği siz yapmadıysanız, bu e-postayı yok sayabilirsiniz. "
        "Mevcut şifreniz değişmeyecektir.</p>"
        f'<p style="word-break:break-all;color:#6b7280;">{escape(reset_link)}</p>'
    )
    return _build_email_html(
        title="Şifrenizi sıfırlayın",
        intro="Keywise hesabınız için bir şifre sıfırlama isteği aldık.",
        button_url=reset_link,
        button_label="Şifremi Sıfırla",
        body=body,
    )


def _build_reset_email_text(reset_link: str, expire_minutes: int) -> str:
    return (
        "Keywise\n\n"
        "Sifremi Sifirla\n\n"
        "Keywise hesabiniz icin bir sifre sifirlama istegi aldik.\n"
        f"Baglanti: {reset_link}\n\n"
        f"Bu baglanti {expire_minutes} dakika boyunca gecerlidir.\n"
        "Bu istegi siz yapmadiysaniz, bu e-postayi yok sayabilirsiniz.\n\n"
        "Guvenlik notu: Keywise sizden asla sifrenizi veya key degerlerinizi e-posta ile istemez."
    )


def _build_password_changed_html(settings_url: str) -> str:
    body = (
        "<p>Keywise hesabınızın şifresi başarıyla değiştirildi.</p>"
        "<p>Bu işlemi siz yaptıysanız başka bir işlem yapmanıza gerek yok.</p>"
        "<p>Eğer bu işlemi siz yapmadıysanız, güvenlik ayarlarınıza gidip aktif oturumları sonlandırın.</p>"
    )
    return _build_email_html(
        title="Şifreniz değiştirildi",
        intro="Keywise hesabınızda bir güvenlik değişikliği yapıldı.",
        button_url=settings_url,
        button_label="Güvenlik Ayarlarına Git",
        body=body,
    )


def _build_password_changed_text(settings_url: str) -> str:
    return (
        "Keywise\n\n"
        "Sifreniz degistirildi\n\n"
        "Keywise hesabinizin sifresi basariyla degistirildi.\n"
        "Bu islemi siz yaptiysaniz baska bir islem yapmaniza gerek yok.\n"
        "Bu islemi siz yapmadiysaniz, aktif oturumlari sonlandirin.\n\n"
        f"Guvenlik ayarlari: {settings_url}\n\n"
        "Guvenlik notu: Keywise sizden asla sifrenizi veya key degerlerinizi e-posta ile istemez."
    )


def _send_via_resend(to: str, subject: str, html: str, text: Optional[str] = None) -> None:
    settings = get_settings()
    if not settings.RESEND_API_KEY:
        raise EmailSendError("RESEND_API_KEY yapilandirilmamis.")

    from_email = settings.SMTP_FROM_EMAIL or "noreply@example.com"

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


def _send_via_smtp(to: str, subject: str, html: str, text: Optional[str] = None) -> None:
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
        server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT)
        if settings.SMTP_USE_TLS:
            server.starttls()
        if settings.SMTP_USER:
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        server.sendmail(msg["From"], [to], msg.as_string())
        server.quit()
    except Exception as exc:
        logger.exception("SMTP gonderim hatasi: %s", to)
        raise EmailSendError(f"SMTP hatasi: {exc}") from exc


def send_email(to: str, subject: str, html: str, text: Optional[str] = None) -> None:
    """Send an email using the configured provider. Raises EmailSendError on failure."""
    settings = get_settings()

    if settings.RESEND_API_KEY:
        _send_via_resend(to, subject, html, text)
    elif settings.SMTP_HOST:
        _send_via_smtp(to, subject, html, text)
    else:
        raise EmailSendError(
            "E-posta gonderimi yapilandirilmamis. "
            "RESEND_API_KEY veya SMTP_HOST ayarlayin."
        )

    logger.info("E-posta gonderildi: %s", to)


def _build_verification_email_html(verify_link: str, expire_hours: int) -> str:
    body = (
        f"<p>Bu bağlantı <strong>{expire_hours} saat</strong> boyunca geçerlidir.</p>"
        "<p>E-postanızı doğrulayana kadar Keywise hesabınıza giriş yapamazsınız.</p>"
        "<p>Eğer bu kaydı siz yapmadıysanız bu e-postayı yok sayabilirsiniz.</p>"
        f'<p style="word-break:break-all;color:#6b7280;">{escape(verify_link)}</p>'
    )
    return _build_email_html(
        title="E-postanızı doğrulayın",
        intro="Keywise hesabınızı oluşturduğunuz için teşekkürler. Hesabınızı kullanmaya başlamak için e-posta adresinizi doğrulayın.",
        button_url=verify_link,
        button_label="E-postamı Doğrula",
        body=body,
    )


def _build_verification_email_text(verify_link: str, expire_hours: int) -> str:
    return (
        "Keywise\n\n"
        "E-postani dogrula\n\n"
        "Keywise hesabini olusturdugun icin tesekkurler. Hesabini kullanmaya baslamak icin e-postani dogrula.\n"
        f"Baglanti: {verify_link}\n\n"
        f"Bu baglanti {expire_hours} saat boyunca gecerlidir.\n"
        "Bu istegi siz yapmadiysaniz, bu e-postayi yok sayabilirsiniz.\n\n"
        "Guvenlik notu: Keywise sizden asla sifrenizi veya key degerlerinizi e-posta ile istemez."
    )


def send_email_verification(email: str, verification_token: str) -> None:
    """Send email verification mail. Raises EmailSendError if sending fails."""
    settings = get_settings()
    verify_link = (
        f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?token={verification_token}"
    )
    expire_hours = max(1, settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES // 60)
    subject = "E-posta Adresinizi Dogrulayin"
    html = _build_verification_email_html(verify_link, expire_hours)
    text = _build_verification_email_text(verify_link, expire_hours)
    send_email(email, subject, html, text)


def send_password_reset_email(email: str, reset_token: str) -> None:
    """Send password reset email. Raises EmailSendError if sending fails."""
    settings = get_settings()
    reset_link = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={reset_token}"
    subject = "Sifre Sifirlama Talebi"
    html = _build_reset_email_html(reset_link, settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES)
    text = _build_reset_email_text(reset_link, settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES)
    send_email(email, subject, html, text)


def send_password_changed_email(email: str) -> None:
    """Send password changed notification. Raises EmailSendError if sending fails."""
    settings = get_settings()
    settings_url = f"{settings.FRONTEND_URL.rstrip('/')}/settings"
    subject = "Sifreniz Degistirildi"
    html = _build_password_changed_html(settings_url)
    text = _build_password_changed_text(settings_url)
    send_email(email, subject, html, text)
