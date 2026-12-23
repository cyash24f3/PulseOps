"""Run only against the native, project-owned pair of services."""

import argparse
import json
import signal
import time
from pathlib import Path

import httpx

from .config import API_PORT
from .fixture import set_mode
from .local import start


def run(client, change=set_mode, slow=False):
    def get(path):
        return client.get(path).raise_for_status().json()

    def monitor():
        return next(m for m in get("/api/monitors") if m["id"] == "demo")

    initial = monitor()
    if not initial["enabled"]:
        raise SystemExit("Resume the Demo service in Settings before the drill.")
    budget = (initial["interval"] + initial["deadline"]) * (
        max(initial["failures"], initial["successes"]) + 3
    )
    observations = []
    last = initial["checks"][0]["id"] if initial["checks"] else 0

    def wait_for(predicate):
        nonlocal last
        end = time.monotonic() + budget
        while time.monotonic() < end:
            m = monitor()
            for check in reversed(m["checks"]):
                if check["id"] > last:
                    last = check["id"]
                    observations.append(check)
                    print(
                        check["at"],
                        check["code"] or check["outcome"],
                        check["state"],
                        check["ms"],
                        "ms",
                        flush=True,
                    )
                    if predicate(m, check):
                        return m
            time.sleep(0.2)
        raise RuntimeError("Timed out waiting for observation. Check .run/main.log")

    change("healthy")
    wait_for(lambda m, c: m["state"] == "healthy" and c["outcome"] == "ok")
    previous = get("/api/incidents?monitor=demo&limit=1")
    baseline = previous[0]["id"] if previous else 0

    def failing(check):
        return check["outcome"] == "timeout" if slow else check["code"] == 503

    change("slow" if slow else "503")
    down = wait_for(lambda m, c: m["active"] and failing(c))
    incident = down["active"]
    held = wait_for(lambda m, c: c["state"] == "down" and failing(c))
    health = get("/health")
    assert held["active"] == incident and health == {"service": "pulseops", "status": "ok"}
    change("healthy")
    wait_for(lambda m, c: m["state"] == "healthy" and not m["active"])
    new = [i for i in get("/api/incidents?monitor=demo") if i["id"] > baseline]
    assert len(new) == 1 and new[0]["id"] == incident and new[0]["resolved"]
    detail = get(f"/api/incidents/{incident}")
    output = {
        "settings": {k: initial[k] for k in ["interval", "deadline", "failures", "successes"]},
        "pulseops_during_outage": health,
        "new_incidents": len(new),
        "checks": observations,
        "incident": detail,
    }
    path = Path(".run/demo.json")
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(output, indent=2) + "\n")
    print(f"Incident #{incident} resolved, one new incident. Timeline saved to {path}")
    return output


if __name__ == "__main__":

    def interrupt(*_):
        raise KeyboardInterrupt

    parser = argparse.ArgumentParser()
    parser.add_argument("--slow", action="store_true")
    args = parser.parse_args()
    signal.signal(signal.SIGTERM, interrupt)
    try:
        set_mode("healthy")
        start("fixture")
        start("main")
        with httpx.Client(
            base_url=f"http://127.0.0.1:{API_PORT}", trust_env=False, timeout=3
        ) as client:
            run(client, slow=args.slow)
    finally:
        set_mode("healthy")
