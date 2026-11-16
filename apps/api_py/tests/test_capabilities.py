from tests.conftest import _auth_header, _login, _make_user


def test_api_capabilities_require_authentication(client):
    assert client.get("/me/capabilities").status_code == 401


def test_api_capabilities_are_explicit_and_do_not_contain_account_data(client, db):
    user = _make_user(db)
    token = _login(client, user.email)
    response = client.get("/me/capabilities", headers=_auth_header(token))
    assert response.status_code == 200, response.text
    assert response.json() == {
        "secretContext": True,
        "secretContextFilters": True,
        "secretIdSearch": True,
        "projectVaultKeyInitialization": True,
        "companyVaultProvisioning": True,
        "environmentExportPermissions": True,
    }
