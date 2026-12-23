import pytest
from fastapi.testclient import TestClient

from pulseops.main import create_app
from pulseops.probe import Result

base = "http://127.0.0.1:8013"
headers = {"X-PulseOps": "local"}


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path, schedule=False), base_url=base) as c:
        yield c


def test_presets_and_status(client):
    rows = client.get("/api/monitors").json()
    assert [m["id"] for m in rows] == ["demo", "visionflow", "resolveai"]
    assert [m["enabled"] for m in rows] == [True, False, False]
    assert not client.get("/api/incidents").json()
    assert set(client.get("/api/status").json()[0]) == {"name", "state", "simulated"}
    for path in ["/", "/status", "/docs", "/openapi.json"]:
        assert client.get(path).status_code == 200


def test_health_during_incident_and_storage_failure(client):
    db = client.app.state.store
    for _ in range(3):
        client.portal.call(db.record, "demo", Result("timeout", 2000), 0)
    assert client.portal.call(db.active, "demo")
    assert client.get("/health").json() == {"service": "pulseops", "status": "ok"}
    client.portal.call(db.db.close)
    res = client.get("/health")
    assert res.status_code == 503 and res.json() == {"service": "pulseops", "status": "unavailable"}


def test_storage_startup_failure(tmp_path):
    f = tmp_path / "file"
    f.touch()
    with TestClient(create_app(f), base_url=base) as c:
        assert c.get("/health").status_code == 503


def test_settings_session_and_bounds(client):
    path = "/api/monitors/demo"
    assert client.put(path, json={"enabled": False}, headers=headers).status_code == 401
    assert client.post("/api/session").status_code == 403
    assert (
        client.post(
            "/api/session", headers={**headers, "Origin": "https://example.org"}
        ).status_code
        == 403
    )
    assert client.get("/health", headers={"host": "example.org"}).status_code == 400
    assert client.post("/api/session", headers=headers).status_code == 200
    assert client.put(path, json={"enabled": False}, headers=headers).json()["state"] == "paused"
    for invalid in [
        {"interval": 0},
        {"deadline": 12},
        {"failures": 0},
        {"successes": 99},
        {"url": "http://example.org"},
        {"enabled": "yes"},
    ]:
        assert (
            client.put(path, json={"enabled": True, **invalid}, headers=headers).status_code == 422
        )
    assert (
        client.put("/api/monitors/unknown", json={"enabled": True}, headers=headers).status_code
        == 404
    )
    assert client.get("/api/monitors/unknown/checks").status_code == 404
    assert client.get("/api/incidents?monitor=unknown").status_code == 404


def test_pagination_and_detail(client):
    db = client.app.state.store
    for _ in range(2):
        for outcome in ["timeout"] * 3 + ["ok"] * 2:
            client.portal.call(db.record, "demo", Result(outcome, 10), 0)
    assert client.get("/api/incidents?limit=1&offset=1").json()[0]["id"] == 1
    assert client.get("/api/incidents/2").json()["events"][-1]["kind"] == "resolved"
    assert client.get("/api/incidents/3").status_code == 404
    assert client.get("/api/monitors/demo/checks?limit=1&offset=2").json()[0]["id"] == 8
    assert client.get("/api/monitors/demo/summary").json()["rate"] == 0.4
    assert client.get("/api/incidents?limit=201").status_code == 422
    assert client.get("/api/incidents?offset=-1").status_code == 422


def test_scheduler_lock(tmp_path):
    with (
        TestClient(create_app(tmp_path, False), base_url=base),
        pytest.raises(RuntimeError, match="already owns"),
        TestClient(create_app(tmp_path, False), base_url=base),
    ):
        pytest.fail("Second scheduler acquired the lock")
