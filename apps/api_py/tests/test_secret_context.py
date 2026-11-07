"""Agent discovery uses explicit public context, never secret payload contents."""

import uuid

import pytest
from sqlalchemy import select

from app.db.models import AuditEvent, Secret
from app.db.models.enums import RoleEnum
from tests.conftest import _assign_member, _auth_header, _login, _make_project, _make_user, _org_of
from tests.test_secrets import _create_secret


@pytest.fixture()
def workspace(client, db):
    owner = _make_user(db)
    project = _make_project(db, slug="context-project", created_by=owner.id)
    _assign_member(db, project_id=project.id, user_id=owner.id)
    return owner, project, _login(client)


def test_context_defaults_to_empty_object_for_existing_clients(client, workspace):
    _, project, token = workspace
    created = _create_secret(client, token, project.slug)
    assert created.status_code == 200, created.text
    assert created.json()["context"] == {}
    listed = client.get("/search", headers=_auth_header(token))
    assert listed.json()["items"][0]["context"] == {}


def test_public_context_is_normalized_persisted_and_exported_without_decryption(
    client, db, workspace, monkeypatch
):
    _, project, token = workspace

    def must_not_decrypt(*args, **kwargs):
        pytest.fail("Public context must not decrypt a secret")

    monkeypatch.setattr("app.core.crypto.decrypt_secret_value", must_not_decrypt)
    response = _create_secret(
        client,
        token,
        project.slug,
        context={
            "description": "  Deployment   DNS changes\nfor staging  ",
            "permissions": [" Zone:Read ", " zone:read ", "Zone:Write"],
            "resource": "  example.com  ",
            "serverName": "  Server   A  ",
            "host": "  203.0.113.7  ",
            "hostedProjects": [{"name": "  Apollo API ", "path": " /srv/apollo ", "url": " "}],
        },
    )
    assert response.status_code == 200, response.text
    expected = {
        "description": "Deployment DNS changes for staging",
        "permissions": ["Zone:Read", "Zone:Write"],
        "resource": "example.com",
        "serverName": "Server A",
        "host": "203.0.113.7",
        "hostedProjects": [{"name": "Apollo API", "path": "/srv/apollo"}],
    }
    assert response.json()["context"] == expected
    stored = db.get(Secret, uuid.UUID(response.json()["id"]))
    db.refresh(stored)
    assert stored.context == expected
    listed = client.get("/search", headers=_auth_header(token))
    assert listed.json()["items"][0]["context"] == expected
    exported = client.get("/me/export", headers=_auth_header(token))
    assert exported.status_code == 200, exported.text
    assert exported.json()["projects"][0]["secrets"][0]["context"] == expected
    audit = db.scalars(select(AuditEvent)).all()
    assert all("context" not in (event.meta or {}) for event in audit)


def test_patch_context_preserves_ciphertext_and_omission_preserves_context(client, workspace):
    _, project, token = workspace
    created = _create_secret(client, token, project.slug, context={"description": "DNS read"})
    assert created.status_code == 200, created.text
    original = created.json()
    headers = _auth_header(token)
    response = client.patch(
        f"/secrets/{original['id']}",
        json={"context": {"description": "DNS write", "permissions": ["dns:write"]}},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["context"] == {"description": "DNS write", "permissions": ["dns:write"]}
    assert updated["encryptedValue"] == original["encryptedValue"]
    assert updated["version"] == original["version"]
    omitted = client.patch(f"/secrets/{original['id']}", json={"notes": "updated"}, headers=headers)
    assert omitted.json()["context"] == updated["context"]
    cleared = client.patch(f"/secrets/{original['id']}", json={"context": {}}, headers=headers)
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["context"] == {}


@pytest.mark.parametrize(
    "context",
    [
        None,
        {"password": "never-public"},
        {"description": "x" * 2001},
        {"description": None},
        {"permissions": ["x"] * 51},
        {"permissions": ["x" * 121]},
        {"resource": "x" * 501},
        {"serverName": "x" * 256},
        {"host": "x" * 256},
        {"hostedProjects": [{"name": "x"}] * 51},
        {"hostedProjects": [{"name": "   "}]},
        {"hostedProjects": [{"name": "x" * 256}]},
        {"hostedProjects": [{"name": "A", "path": "x" * 501}]},
        {"hostedProjects": [{"name": "A", "url": "x" * 1001}]},
        {"hostedProjects": [{"name": "A", "password": "never-public"}]},
        {"hostedProjects": [{"name": "A", "path": None}]},
    ],
)
def test_context_rejects_unknown_null_and_oversized_fields(client, workspace, context):
    _, project, token = workspace
    response = _create_secret(client, token, project.slug, context=context)
    assert response.status_code == 422, response.text


def test_patch_rejects_explicit_null_context(client, workspace):
    _, project, token = workspace
    created = _create_secret(client, token, project.slug)
    response = client.patch(
        f"/secrets/{created.json()['id']}", json={"context": None}, headers=_auth_header(token)
    )
    assert response.status_code == 422, response.text


@pytest.mark.parametrize(
    "query",
    ["203.0.113.7", "DNS inventory", "zone:read", "example.com", "Server A", "Apollo", "/srv", "app.example", "payment"],
)
def test_search_matches_public_context_and_tags_without_decrypting(client, workspace, monkeypatch, query):
    _, project, token = workspace
    created = _create_secret(
        client, token, project.slug,
        context={
            "description": "DNS inventory",
            "permissions": ["Zone:Read"],
            "resource": "example.com",
            "serverName": "Server A",
            "host": "203.0.113.7",
            "hostedProjects": [{"name": "Apollo", "path": "/srv/apollo", "url": "https://app.example"}],
        },
    )
    assert created.status_code == 200, created.text

    def must_not_decrypt(*args, **kwargs):
        pytest.fail("Metadata search must not decrypt a secret")

    monkeypatch.setattr("app.core.crypto.decrypt_secret_value", must_not_decrypt)
    response = client.get("/search", params={"q": query.upper()}, headers=_auth_header(token))
    assert response.status_code == 200, response.text
    assert [item["id"] for item in response.json()["items"]] == [created.json()["id"]]


def test_search_filters_are_exact_for_host_and_permission_and_combine(client, workspace):
    _, project, token = workspace
    expected = _create_secret(
        client, token, project.slug, keyName="EXACT",
        context={"host": "API.Example.COM", "permissions": ["Zone:Read"], "resource": "DNS/example.com"},
    )
    assert expected.status_code == 200, expected.text
    other = _create_secret(
        client, token, project.slug, keyName="OTHER",
        context={"host": "api.example.com.backup", "permissions": ["Zone:Read:All"], "resource": "other"},
    )
    assert other.status_code == 200, other.text
    response = client.get(
        "/search", params={"host": " api.example.com ", "permission": " zone:READ ", "resource": "EXAMPLE"},
        headers=_auth_header(token),
    )
    assert response.status_code == 200, response.text
    assert [item["id"] for item in response.json()["items"]] == [expected.json()["id"]]
    for params in ({"host": "example.com"}, {"permission": "read"}, {"host": "api.example.com", "permission": "Zone:Read:All"}):
        assert client.get("/search", params=params, headers=_auth_header(token)).json()["total"] == 0


def test_search_context_respects_tenant_and_environment_scope(client, db, workspace):
    owner, project, token = workspace
    public_context = {"host": "203.0.113.7", "description": "Shared search phrase"}
    dev = _create_secret(client, token, project.slug, context=public_context)
    prod = _create_secret(client, token, project.slug, environment="prod", context=public_context)
    assert dev.status_code == prod.status_code == 200
    viewer = _make_user(db, email="viewer@test.com", organization=_org_of(db, owner))
    _assign_member(db, project_id=project.id, user_id=viewer.id, role=RoleEnum.viewer, grant_envs=False)
    viewer_token = _login(client, viewer.email)
    other_owner = _make_user(db, email="other@test.com")
    other = _make_project(db, slug="other", created_by=other_owner.id)
    _assign_member(db, project_id=other.id, user_id=other_owner.id)
    other_token = _login(client, other_owner.email)
    hidden = _create_secret(client, other_token, other.slug, context=public_context)
    assert hidden.status_code == 200, hidden.text
    response = client.get(
        "/search", params={"q": "Shared search phrase", "host": "203.0.113.7"}, headers=_auth_header(viewer_token)
    )
    assert response.status_code == 200, response.text
    assert [item["id"] for item in response.json()["items"]] == [dev.json()["id"]]
    rejected = client.patch(
        f"/secrets/{dev.json()['id']}", json={"context": {"host": "modified"}}, headers=_auth_header(viewer_token)
    )
    assert rejected.status_code == 403


def test_search_matches_context_values_literally_without_matching_schema_keys(client, workspace):
    _, project, token = workspace
    response = _create_secret(client, token, project.slug, context={"description": "Cost_100%", "host": "example.com"})
    assert response.status_code == 200, response.text
    for query, total in [("%", 1), ("_", 1), ("hostedProjects", 0), ("description", 0), ("ciphertext", 0)]:
        found = client.get("/search", params={"q": query}, headers=_auth_header(token))
        assert found.json()["total"] == total, (query, found.text)


def test_search_can_select_record_id_for_ambiguous_key_names(client, workspace):
    _, project, token = workspace
    created = _create_secret(client, token, project.slug)
    record_id = created.json()["id"]
    response = client.get("/search", params={"q": record_id.upper()}, headers=_auth_header(token))
    assert response.status_code == 200, response.text
    assert [item["id"] for item in response.json()["items"]] == [record_id]


def test_hosted_project_paths_and_urls_preserve_internal_whitespace(client, workspace):
    _, project, token = workspace
    response = _create_secret(
        client, token, project.slug,
        context={
            "hostedProjects": [{
                "name": "  Apollo   API  ",
                "path": "  /srv/My  Project\tFiles  ",
                "url": "  https://example.com/My  Project  ",
            }],
        },
    )
    assert response.status_code == 200, response.text
    expected = [{
        "name": "Apollo API",
        "path": "/srv/My  Project\tFiles",
        "url": "https://example.com/My  Project",
    }]
    assert response.json()["context"]["hostedProjects"] == expected
    listed = client.get("/search", headers=_auth_header(token))
    assert listed.json()["items"][0]["context"]["hostedProjects"] == expected
    found = client.get("/search", params={"q": "/srv/My  Project\tFiles"}, headers=_auth_header(token))
    assert [item["id"] for item in found.json()["items"]] == [response.json()["id"]]


@pytest.mark.parametrize(
    "filters",
    [
        {"provider": " cloudflare "},
        {"type": " SSH "},
        {
            "provider": " CLOUDFLARE ", "type": " SSH ", "host": " 203.0.113.7 ",
            "permission": " zone:READ ", "resource": " EXAMPLE.COM ",
        },
    ],
)
def test_search_provider_and_type_filters_are_exact_case_insensitive_and_trimmed(client, workspace, filters):
    _, project, token = workspace
    expected = _create_secret(
        client, token, project.slug, provider="Cloudflare", type="ssh",
        context={"host": "203.0.113.7", "permissions": ["Zone:Read"], "resource": "DNS/example.com"},
    )
    assert expected.status_code == 200, expected.text
    other = _create_secret(client, token, project.slug, keyName="OTHER", provider="AWS", type="token")
    assert other.status_code == 200, other.text
    response = client.get("/search", params=filters, headers=_auth_header(token))
    assert response.status_code == 200, response.text
    assert [item["id"] for item in response.json()["items"]] == [expected.json()["id"]]
    for partial in ({"provider": "cloudfl"}, {"type": "sh"}):
        assert client.get("/search", params=partial, headers=_auth_header(token)).json()["total"] == 0
