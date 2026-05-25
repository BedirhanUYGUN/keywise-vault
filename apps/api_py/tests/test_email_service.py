from app.services import email_service


def test_password_reset_email_uses_branded_html_and_plain_text(monkeypatch):
    sent = {}

    monkeypatch.setattr(
        email_service,
        "get_settings",
        lambda: type(
            "Settings",
            (),
            {
                "FRONTEND_URL": "https://app.keywise.bedirhanuygun.com",
                "PASSWORD_RESET_TOKEN_EXPIRE_MINUTES": 15,
            },
        )(),
    )
    monkeypatch.setattr(
        email_service,
        "send_email",
        lambda to, subject, html, text=None: sent.update(
            {"to": to, "subject": subject, "html": html, "text": text}
        ),
    )

    email_service.send_password_reset_email("user@example.com", "reset-token")

    assert sent["to"] == "user@example.com"
    assert "sifre sifirlama" in sent["subject"].lower()
    assert "Keywise" in sent["html"]
    assert "Şifremi Sıfırla" in sent["html"]
    assert "https://app.keywise.bedirhanuygun.com/reset-password?token=reset-token" in sent["html"]
    assert "Keywise sizden asla şifrenizi" in sent["html"]
    assert sent["text"] is not None
    assert "Sifremi Sifirla" in sent["text"]


def test_password_changed_email_uses_security_notification(monkeypatch):
    sent = {}

    monkeypatch.setattr(
        email_service,
        "get_settings",
        lambda: type(
            "Settings",
            (),
            {"FRONTEND_URL": "https://app.keywise.bedirhanuygun.com"},
        )(),
    )
    monkeypatch.setattr(
        email_service,
        "send_email",
        lambda to, subject, html, text=None: sent.update(
            {"to": to, "subject": subject, "html": html, "text": text}
        ),
    )

    email_service.send_password_changed_email("user@example.com")

    assert sent["to"] == "user@example.com"
    assert "sifreniz degistirildi" in sent["subject"].lower()
    assert "Şifreniz değiştirildi" in sent["html"]
    assert "Güvenlik Ayarlarına Git" in sent["html"]
    assert "https://app.keywise.bedirhanuygun.com/settings" in sent["html"]
    assert sent["text"] is not None
    assert "Sifreniz degistirildi" in sent["text"]
