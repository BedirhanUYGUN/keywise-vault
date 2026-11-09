"""Large encrypted account exports must not spool into Nginx's tmpfs."""
from tests.conftest import _auth_header, _login


def test_account_export_disables_proxy_buffering(client, admin_user):
    token = _login(client, admin_user.email)
    response = client.get("/me/export", headers=_auth_header(token))
    assert response.status_code == 200
    assert response.headers.get("X-Accel-Buffering") == "no"
    assert response.headers.get("Cache-Control") == "no-store"
    assert response.json()["user"]["id"] == str(admin_user.id)
