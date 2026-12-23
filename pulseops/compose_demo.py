"""Run the same bounded drill using only this project's Compose fixture."""

import subprocess

import httpx

from .config import API_PORT
from .demo import run


def change(mode):
    subprocess.run(
        ["docker", "compose", "exec", "-T", "fixture", "python", "-m", "pulseops.fixture", mode],
        check=True,
        timeout=20,
    )


if __name__ == "__main__":
    with httpx.Client(
        base_url=f"http://127.0.0.1:{API_PORT}", trust_env=False, timeout=3
    ) as client:
        try:
            run(client, change)
        finally:
            change("healthy")
