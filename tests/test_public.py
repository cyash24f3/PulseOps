from collections import deque
from time import monotonic

import pytest
from fastapi.testclient import TestClient

from pulseops import main
from pulseops.config import public_targets
from pulseops.gateway import ReadOnly


def test_operator_targets(monkeypatch):
    monkeypatch.delenv("RENDER", raising=False)
    assert public_targets("")["visionflow"].url is None
    assert public_targets("visionflow")["visionflow"].url == "http://visionflow:8011/health"
    for bad in ("http://example.com", "localhost", "resolveai:8012", "demo", "visionflow/"):
        with pytest.raises(ValueError):
            public_targets(bad)
    monkeypatch.setenv("RENDER", "true")
    with pytest.raises(ValueError):
        public_targets("resolveai")


def test_public_guards(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "PUBLIC", True)
    monkeypatch.setenv("PULSE_HOST", "pulseops.example.org")
    app = main.create_app(tmp_path, schedule=False)
    with TestClient(app, base_url="https://pulseops.example.org") as c:
        assert c.post("/api/session", headers={"X-PulseOps": "local"}).status_code == 405
        assert c.put("/api/monitors/demo", json={"enabled": False}).status_code == 405
        assert c.get("/api/monitors", headers={"Host": "untrusted.test"}).status_code == 400
        assert c.request("GET", "/api/status", content=b"x").status_code == 413
        assert c.get("/api/status?" + "a" * 520).status_code == 414
        assert c.get("/health").status_code == 503
        assert c.get("/api/status").headers["x-request-id"]
        assert c.get("/api/monitors/arbitrary/checks").status_code == 404
        for path in ("/docs", "/openapi.json", "/redoc", "/health.json", "/data/pulseops.sqlite3"):
            assert c.get(path).status_code == 404
        layer = app.middleware_stack
        while not isinstance(layer, ReadOnly):
            layer = layer.app
        layer.recent = deque([monotonic()] * 300)
        assert c.get("/api/status").status_code == 429


def test_sleeping_hosts_require_exact_operator_origin(monkeypatch):
    for origin in (
        "http://visionflow.onrender.com",
        "https://resolveai.onrender.com",
        "https://visionflow.onrender.com/x",
        "https://visionflow.onrender.com?x=y",
        "https://127.0.0.1",
    ):
        monkeypatch.setenv("PULSE_VISIONFLOW_ORIGIN", origin)
        with pytest.raises(ValueError):
            public_targets("")
    monkeypatch.setenv("PULSE_VISIONFLOW_ORIGIN", "https://visionflow-test.onrender.com")
    target = public_targets("")["visionflow"]
    assert target.manual and target.url == "https://visionflow-test.onrender.com/health"
