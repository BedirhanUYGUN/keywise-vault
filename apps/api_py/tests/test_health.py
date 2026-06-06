def test_health_ready_includes_version(client):
    """CI'in post-deploy smoke testi /health/ready icindeki version alanini
    deploy edilen commit SHA'siyla karsilastirir; alan her zaman string olmali."""
    response = client.get("/health/ready")

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert isinstance(body["version"], str)
    assert body["version"] != ""
