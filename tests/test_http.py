"""Use temporary data and kernel-assigned loopback ports, never sibling applications."""

import asyncio
import os
import socket
import subprocess
import sys
import time
from contextlib import contextmanager

import httpx
import pytest

from pulseops.config import TARGETS, Target, local
from pulseops.probe import probe


@pytest.mark.parametrize(
    "response,expected",
    [
        (httpx.Response(302, headers={"Location": "http://example.org/"}), "redirect"),
        (httpx.Response(503, json={"status": "ok"}), "http_error"),
        (httpx.Response(200, text="bad json"), "invalid_payload"),
        (httpx.Response(200, json=["ok"]), "invalid_payload"),
        (httpx.Response(200, json={"status": "error"}), "invalid_payload"),
        (httpx.Response(200, json={"status": "ok", "service": "other"}), "wrong_service"),
        (httpx.Response(200, json={"status": "ok", "service": "visionflow"}), "ok"),
    ],
)
def test_contract(response, expected):
    calls = []

    def send(request):
        calls.append(request.url)
        return response

    async def exercise():
        async with httpx.AsyncClient(transport=httpx.MockTransport(send)) as client:
            result = await probe(client, TARGETS["visionflow"], 2)
            assert result.outcome == expected
            assert calls == [httpx.URL(TARGETS["visionflow"].url)]

    asyncio.run(exercise())


def test_connection_refusal():
    # A bound, non-listening socket may silently drop traffic on macOS.
    def refuse(request):
        raise httpx.ConnectError("refused", request=request)

    async def exercise():
        async with httpx.AsyncClient(transport=httpx.MockTransport(refuse)) as client:
            result = await probe(client, TARGETS["demo"], 1)
            assert result.outcome == "connection_error" and result.code is None

    asyncio.run(exercise())


def until(read, predicate, budget=12):
    end = time.monotonic() + budget
    while time.monotonic() < end:
        try:
            value = read()
            if predicate(value):
                return value
        except httpx.TransportError:
            pass
        time.sleep(0.05)
    pytest.fail("Timed out waiting for test service")


@contextmanager
def server(module, directory, fixture_port=None):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        env = dict(
            os.environ,
            PULSE_DATA=str(directory),
            FIXTURE_PORT=str(fixture_port or port),
            PULSE_NETWORK="native",
        )
        with subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                f"pulseops.{module}:app",
                "--fd",
                str(sock.fileno()),
                "--no-access-log",
                "--timeout-graceful-shutdown",
                "1",
            ],
            pass_fds=(sock.fileno(),),
            env=env,
        ) as process:
            try:
                with httpx.Client(
                    base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=0.5
                ) as client:
                    until(lambda: client.get("/health"), lambda r: r.status_code == 200)
                    yield client, port
            finally:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    raise


def test_real_fixture_modes_and_wrong_identifier(tmp_path):
    async def check(port, mode, expected="demo"):
        (tmp_path / "fixture-mode").write_text(mode)
        async with httpx.AsyncClient(trust_env=False) as client:
            return await probe(client, Target("demo", local(port), expected), 0.25)

    with server("fixture", tmp_path) as (_, port):
        assert asyncio.run(check(port, "healthy")).outcome == "ok"
        assert asyncio.run(check(port, "healthy", "visionflow")).outcome == "wrong_service"
        assert asyncio.run(check(port, "503")).code == 503
        result = asyncio.run(check(port, "slow"))
        assert result.outcome == "timeout" and 200 <= result.ms < 1500


def test_api_process_restart_during_incident(tmp_path):
    def row():
        return client.get("/api/monitors").json()[0]

    mode = tmp_path / "fixture-mode"
    with server("fixture", tmp_path) as (_, port):
        with server("main", tmp_path, port) as (client, _):
            until(row, lambda r: r["state"] == "healthy")
            headers = {"X-PulseOps": "local"}
            client.post("/api/session", headers=headers).raise_for_status()
            mode.write_text("503")
            client.put(
                "/api/monitors/demo",
                headers=headers,
                json={"enabled": True, "interval": 1, "failures": 2},
            ).raise_for_status()
            before = until(row, lambda r: r["state"] == "down")
            assert before["active"] == 1
        with server("main", tmp_path, port) as (client, _):
            after = until(row, lambda r: r["checks"][0]["id"] > before["checks"][0]["id"])
            assert after["active"] == 1 and after["state"] == "down"
            mode.write_text("healthy")
            until(row, lambda r: r["state"] == "healthy")
            incidents = client.get("/api/incidents").json()
            assert len(incidents) == 1 and incidents[0]["resolved"]
            assert client.get("/health").status_code == 200


def test_opt_in_verifier_only_calls_each_preset_once(monkeypatch, capsys):
    from pulseops import verify
    from pulseops.probe import Result

    seen = []

    async def fake_probe(client, target, deadline):
        seen.append(target.expected)
        return Result("ok" if target.expected == "visionflow" else "connection_error", 1)

    monkeypatch.setattr(verify, "probe", fake_probe)
    assert not asyncio.run(verify.verify())
    assert seen == ["visionflow", "resolveai"]
    assert "connection_error" in capsys.readouterr().out
