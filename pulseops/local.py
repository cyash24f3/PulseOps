"""Native launcher. Only signal a process matching our saved PID and unique marker."""

import argparse
import os
import secrets
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import uvicorn

from .config import API_PORT, FIXTURE_PORT, local
from .fixture import set_mode

RUN = Path(".run")
SERVICES = {"fixture": FIXTURE_PORT, "main": API_PORT}


def owned(name):
    record = RUN / name
    if record.exists():
        pid, marker = record.read_text().split()
        command = subprocess.run(
            ["ps", "-p", pid, "-o", "command="], text=True, capture_output=True, check=False
        ).stdout
        if f"pulseops.local serve {name} {marker}" in command:
            return int(pid)


def start(name):
    RUN.mkdir(exist_ok=True)
    port = SERVICES[name]
    if not owned(name):
        with socket.socket() as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind(("127.0.0.1", port))
            except OSError:
                raise SystemExit(f"Port {port} occupied. Set PULSE_PORT or FIXTURE_PORT.") from None
        if name == "fixture":
            set_mode("healthy")
        marker = secrets.token_hex(12)
        with open(RUN / f"{name}.log", "ab") as log:
            child = subprocess.Popen(
                [sys.executable, "-m", "pulseops.local", "serve", name, marker],
                stdout=log,
                stderr=log,
                stdin=subprocess.DEVNULL,
                start_new_session=True,
            )
        (RUN / name).write_text(f"{child.pid} {marker}")
    with httpx.Client(trust_env=False, timeout=0.4) as client:
        for _ in range(60):
            try:
                response = client.get(local(port))
                if response.is_success and response.json()["service"] == (
                    "pulseops" if name == "main" else "demo"
                ):
                    print(f"{name} running at {local(port)[:-6]}")
                    return
            except (httpx.HTTPError, ValueError, KeyError):
                pass
            time.sleep(0.1)
    raise SystemExit(f"Startup failed. Inspect .run/{name}.log and port settings.")


def stop(name):
    pid = owned(name)
    if pid:
        os.kill(pid, signal.SIGTERM)
        for _ in range(150):
            if not owned(name):
                (RUN / name).unlink(missing_ok=True)
                print(f"Stopped {name}")
                return
            time.sleep(0.1)
        raise SystemExit(f"{name} still shutting down; check .run/{name}.log")


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "serve":
        name = sys.argv[2]
        uvicorn.run(
            f"pulseops.{name}:app",
            host="127.0.0.1",
            port=SERVICES[name],
            access_log=False,
            timeout_graceful_shutdown=3,
        )
        sys.exit(0)
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["start", "stop"])
    parser.add_argument("service", nargs="?", choices=list(SERVICES))
    args = parser.parse_args()
    RUN.mkdir(exist_ok=True)
    names = [args.service] if args.service else list(SERVICES)
    if args.action == "start":
        for name in names:
            start(name)
    else:
        for name in reversed(names):
            stop(name)
