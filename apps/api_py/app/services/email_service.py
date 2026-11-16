"""Email gonderim fasadi.

Tarihsel olarak tek dosyada toplanmis email akisi. `EmailProvider` strategy
pattern'i `app.services.email` paketine alindi; bu dosya HTML template'leri
ve high-level send_* fonksiyonlarini barindirir, provider secimi factory'ye
delege edilir.
"""

import logging
from html import escape
from typing import Optional
from urllib.parse import quote

from app.core.config import get_settings
from app.services.email import EmailSendError, get_email_provider, is_email_configured

logger = logging.getLogger(__name__)


def _button(url: str, label: str) -> str:
    return (
        f'<a href="{escape(url)}" '
        'style="display:inline-block;background:#111827;color:#ffffff;'
        "text-decoration:none;font-weight:700;border-radius:8px;"
        'padding:13px 18px;margin:8px 0 14px;">'
        f"{escape(label)}</a>"
    )


def _build_email_html(
    *, title: str, intro: str, button_url: str, button_label: str, body: str
) -> str:
    return (
        '<!doctype html><html><body style="margin:0;background:#f6f7f9;'
        "font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif;"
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
        "</td></tr>"
        '<tr><td style="padding:28px 26px 10px;">'
        f'<h1 style="font-size:24px;line-height:1.25;margin:0 0 14px;">{escape(title)}</h1>'
        f'<p style="font-size:15px;line-height:1.65;margin:0 0 18px;color:#374151;">{escape(intro)}</p>'
        f"{_button(button_url, button_label)}"
        f'<div style="font-size:14px;line-height:1.65;color:#4b5563;">{body}</div>'
        "</td></tr>"
        '<tr><td style="padding:18px 26px 26px;">'
        '<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;'
        'padding:14px 16px;font-size:13px;line-height:1.55;color:#4b5563;">'
        '<strong style="color:#111827;">Güvenlik notu:</strong> '
        "Keywise sizden asla şifrenizi veya key değerlerinizi e-posta ile istemez."
        "</div>"
        '<p style="font-size:12px;line-height:1.55;color:#6b7280;margin:18px 0 0;">'
        "Bu e-posta Keywise güvenlik bildirimleri kapsamında gönderildi.</p>"
        "</td></tr></table></td></tr></table></body></html>"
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


def _build_invite_email_html(
    join_link: str, name: str, inviter_name: str, expire_hours: int, *, team: bool = False,
) -> str:
    target = "ekibine" if team else "projesine"
    body = (
        f"<p>Bu davet <strong>{expire_hours} saat</strong> boyunca geçerlidir ve "
        "yalnızca bir kez kullanılabilir.</p>"
        "<p>Hesabınız yoksa bağlantı sizi kayıt ekranına götürür; hesabınız varsa "
        "davetin gönderildiği e-posta adresiyle giriş yapın.</p>"
        "<p>Bu daveti beklemiyorsanız bu e-postayı yok sayabilirsiniz.</p>"
        f'<p style="word-break:break-all;color:#6b7280;">{escape(join_link)}</p>'
    )
    return _build_email_html(
        title=f"{escape(name)} {target} davet edildiniz",
        intro=(
            f"{escape(inviter_name)} sizi Keywise üzerinde "
            f"<strong>{escape(name)}</strong> {target} davet etti."
        ),
        button_url=join_link,
        button_label="Ekibe Katıl" if team else "Projeye Katıl",
        body=body,
    )


def _build_invite_email_text(
    join_link: str, name: str, inviter_name: str, expire_hours: int, *, team: bool = False,
) -> str:
    target = "ekibine" if team else "projesine"
    return (
        "Keywise\n\n"
        f"{name} {target} davet edildiniz\n\n"
        f"{inviter_name} sizi Keywise üzerinde {name} {target} davet etti.\n"
        "Davetin gönderildiği e-posta adresini kullanın.\n"
        f"Baglanti: {join_link}\n\n"
        f"Bu davet {expire_hours} saat boyunca gecerlidir ve yalnizca bir kez"
        f" kullanilabilir.\n"
        "Bu daveti beklemiyorsaniz bu e-postayi yok sayabilirsiniz.\n\n"
        "Guvenlik notu: Keywise sizden asla sifrenizi veya key degerlerinizi"
        " e-posta ile istemez."
    )


def send_project_invite_email(
    email: str, *, invite_code: str, project_name: str, inviter_name: str, expire_hours: int
) -> None:
    _send_invite(email, invite_code, project_name, inviter_name, expire_hours, team=False)


def send_team_invite_email(
    email: str, *, invite_code: str, team_name: str, inviter_name: str, expire_hours: int
) -> None:
    _send_invite(email, invite_code, team_name, inviter_name, expire_hours, team=True)


def _send_invite(email, invite_code, name, inviter_name, expire_hours, *, team):
    settings = get_settings()
    join_link = f"{settings.FRONTEND_URL.rstrip('/')}/join?code={quote(invite_code, safe='')}"
    target = "ekibine" if team else "projesine"
    subject = f"{name} {target} davet edildiniz"
    html = _build_invite_email_html(join_link, name, inviter_name, expire_hours, team=team)
    text = _build_invite_email_text(join_link, name, inviter_name, expire_hours, team=team)
    send_email(email, subject, html, text)


def send_email(to: str, subject: str, html: str, text: Optional[str] = None) -> None:
    """Send an email using the configured provider. Raises EmailSendError on failure."""
    provider = get_email_provider()
    provider.send(to=to, subject=subject, html=html, text=text)
    logger.info("E-posta gonderildi: %s", to)


def send_email_verification(email: str, verification_token: str) -> None:
    """Send email verification mail. Raises EmailSendError if sending fails."""
    settings = get_settings()
    verify_link = f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?token={verification_token}"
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


__all__ = [
    "EmailSendError",
    "is_email_configured",
    "send_email",
    "send_email_verification",
    "send_project_invite_email",
    "send_password_reset_email",
    "send_password_changed_email",
]
