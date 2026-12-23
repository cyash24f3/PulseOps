"""Isolated black-box test against a freshly built, non-root release image."""

import os
import subprocess
import time
import uuid
from contextlib import closing

import httpx

tag = os.getenv("PULSE_IMAGE", "pulseops-public:tested")
name = "pulseops-check-" + uuid.uuid4().hex[:10]
volume = name + "-data"


def docker(*args):
    return subprocess.run(
        ["docker", *args], check=True, text=True, capture_output=True, timeout=60
    ).stdout.strip()


def inside(*args):
    return docker("exec", name, *args)


def start(persistent):
    start_time = time.monotonic()
    mount = ["--mount", f"type=volume,source={volume},target=/data"] if persistent else []
    docker(
        "run",
        "--name",
        name,
        "--memory=256m",
        "--cpus=0.5",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "-d",
        "-e",
        "PORT=10000",
        "-e",
        "RENDER=true",
        "-e",
        "RENDER_EXTERNAL_HOSTNAME=pulseops-test.onrender.com",
        "-p",
        "127.0.0.1::10000",
        *mount,
        tag,
    )
    origin = "http://" + docker("port", name, "10000/tcp")
    client = httpx.Client(base_url=origin, timeout=5, trust_env=False)
    for _ in range(150):
        try:
            if client.get("/health").json() == {"service": "pulseops", "status": "ok"}:
                print("Healthy in seconds", round(time.monotonic() - start_time, 3), flush=True)
                return client
        except (httpx.HTTPError, ValueError):
            pass
        time.sleep(0.2)
    raise RuntimeError("Startup failed")


def sample_count():
    return int(
        inside(
            "python",
            "-c",
            "import sqlite3;print(sqlite3.connect('file:/data/pulseops.sqlite3?mode=ro',uri=True).execute('select count(*) from checks').fetchone()[0])",
        )
    )


def test():
    with closing(start(True)) as c:
        assert inside("id", "-u") == "10001"
        assert c.get("/", headers={"Host": "pulseops-test.onrender.com"}).status_code == 200
        assert c.get("/health", headers={"Host": "other.invalid"}).status_code == 400
        assert c.post("/api/session", headers={"X-PulseOps": "local"}).status_code == 405
        assert c.put("/api/monitors/demo", json={"enabled": False}).status_code == 405
        assert c.get("/api/observe/demo", headers={"X-PulseOps": "observe"}).status_code == 403
        assert c.get("/api/monitors/arbitrary/checks").status_code == 404
        for path in ["/docs", "/openapi.json", "/redoc", "/health.json", "/data/pulseops.sqlite3"]:
            assert c.get(path).status_code == 404
        r = c.get("/api/monitors")
        first = r.json()[0]["checks"][0]
        assert str(first["id"]) == r.headers["x-pulseops-sample"]
        assert r.headers["x-request-id"] in docker("logs", name)
        baseline = sample_count()
        # No browser or requests for over three full intervals.
        time.sleep(16)
        count = sample_count()
        assert count >= baseline + 3
        rows = c.get("/api/monitors/demo/checks").json()
        assert len({row["at"] for row in rows}) >= 4 and rows[0]["id"] >= first["id"] + 3
        print("Closed-tab rows", baseline, count, "latest", rows[0]["at"], flush=True)
        inside("touch", "/data/paused")
        time.sleep(1)
        stopped = sample_count()
        time.sleep(6)
        assert sample_count() == stopped
        inside("rm", "/data/paused")
        inside("python", "-m", "pulseops.fixture", "503")
        states = []
        last = rows[0]["id"]
        for _ in range(100):
            row = c.get("/api/monitors").json()[0]
            if row["checks"][0]["id"] != last:
                last = row["checks"][0]["id"]
                states.append(row["state"])
                if states.count("down") == 2:
                    inside("python", "-m", "pulseops.fixture", "healthy")
                if row["state"] == "healthy" and "recovering" in states:
                    break
            time.sleep(0.5)
        assert states[-6:] == ["failing", "failing", "down", "down", "recovering", "healthy"], (
            states
        )
        incidents = c.get("/api/incidents").json()
        assert len(incidents) == 1 and incidents[0]["resolved"]
        saved = c.get("/api/incidents/1").json()
        assert [e["kind"] for e in saved["events"]] == [
            "first_failure",
            "opened",
            "recovery_signal",
            "resolved",
        ]
        print("Incident", saved["id"], states, "resolved", saved["resolved"], flush=True)
        print(
            "Container peak MiB",
            round(int(inside("cat", "/sys/fs/cgroup/memory.peak")) / 1048576, 2),
            flush=True,
        )
    docker("rm", "-f", name)
    with closing(start(True)) as c:
        assert c.get("/api/incidents/1").json() == saved
        assert sample_count() >= last
        print("Recreated with same volume. Incident restored.", flush=True)
    docker("rm", "-f", name)
    with closing(start(False)) as c:
        assert c.get("/api/incidents").json() == []
        assert sample_count() < last
        print("Fresh ephemeral container reset verified.", flush=True)


if __name__ == "__main__":
    docker("volume", "create", volume)
    try:
        test()
    finally:
        subprocess.run(["docker", "rm", "-f", name], check=False)
        docker("volume", "rm", volume)
