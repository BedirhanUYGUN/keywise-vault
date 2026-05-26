import logging

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.main import app


@app.get("/__test__/boom")
def _boom_route():
    raise RuntimeError("secret value should not leak")


@app.get("/__test__/http-error")
def _http_error_route():
    raise HTTPException(status_code=418, detail="short and stout")


@app.get("/__test__/app-error")
def _app_error_route():
    from app.core.errors import ConflictAppError

    raise ConflictAppError(
        code="TEST_CONFLICT",
        public_message="Test conflict",
        log_context={"password": "super-secret", "safe": "context"},
    )


def test_request_id_header_is_returned(client):
    response = client.get("/health")

    assert response.status_code == 200
    assert response.headers["X-Request-ID"].startswith("req_")


def test_http_exception_preserves_detail_and_adds_request_id():
    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/__test__/http-error")

    assert response.status_code == 418
    assert response.json()["detail"] == "short and stout"
    assert response.json()["requestId"].startswith("req_")
    assert response.headers["X-Request-ID"] == response.json()["requestId"]


def test_unhandled_exception_returns_generic_error_and_logs_request_id(caplog):
    caplog.set_level(logging.ERROR)

    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/__test__/boom")

    assert response.status_code == 500
    body = response.json()
    assert body["detail"] == "Beklenmeyen bir hata olustu."
    assert body["code"] == "INTERNAL_SERVER_ERROR"
    assert body["requestId"].startswith("req_")
    assert "secret value should not leak" not in response.text
    assert any(body["requestId"] in record.getMessage() for record in caplog.records)
    assert "secret value should not leak" not in "\n".join(
        record.getMessage() for record in caplog.records
    )
    assert "secret value should not leak" not in caplog.text


def test_app_error_returns_standard_shape_and_redacts_log_context(caplog):
    caplog.set_level(logging.WARNING)

    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/__test__/app-error")

    body = response.json()
    assert response.status_code == 409
    assert body == {
        "detail": "Test conflict",
        "code": "TEST_CONFLICT",
        "requestId": response.headers["X-Request-ID"],
    }
    messages = "\n".join(record.getMessage() for record in caplog.records)
    assert "super-secret" not in messages
    assert "[REDACTED]" in messages


def test_redact_sensitive_data_masks_secret_bearing_fields():
    from app.core.logging import redact_sensitive_data

    redacted = redact_sensitive_data(
        {
            "Authorization": "Bearer token",
            "password": "p@ss",
            "nested": {"secretValue": "plaintext", "safe": "ok"},
            "items": [{"refresh_token": "abc"}],
        }
    )

    assert redacted["Authorization"] == "[REDACTED]"
    assert redacted["password"] == "[REDACTED]"
    assert redacted["nested"]["secretValue"] == "[REDACTED]"
    assert redacted["nested"]["safe"] == "ok"
    assert redacted["items"][0]["refresh_token"] == "[REDACTED]"


def test_client_errors_endpoint_logs_safe_payload(caplog):
    caplog.set_level(logging.WARNING)

    with TestClient(app) as client:
        response = client.post(
            "/client-errors",
            json={
                "message": "Render failed",
                "source": "render",
                "path": "/projects",
                "requestId": "req_existing",
                "componentStack": "Component > Child",
                "metadata": {"password": "should-not-leak", "safe": "ok"},
            },
        )

    assert response.status_code == 202
    assert response.json()["ok"] is True
    messages = "\n".join(record.getMessage() for record in caplog.records)
    assert "client.error" in messages
    assert "should-not-leak" not in messages
    assert "[REDACTED]" in messages


def test_authenticated_request_log_includes_user_id(caplog, client, admin_user, admin_token):
    caplog.set_level(logging.INFO)

    response = client.get(
        "/me",
        headers={"Authorization": f"Bearer {admin_token}"},
    )

    assert response.status_code == 200
    messages = "\n".join(record.getMessage() for record in caplog.records)
    assert str(admin_user.id) in messages
