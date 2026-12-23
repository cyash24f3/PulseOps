"""Time five real drills on the project-owned native fixture. Never edit a sibling."""

import json
import signal
from datetime import UTC, datetime
from pathlib import Path
from statistics import median

import httpx

from .config import API_PORT
from .demo import run
from .fixture import set_mode
from .local import start

MODES = ("503", "503", "503", "slow", "slow")


def seconds(a, b):
    return round((datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds(), 3)


def metrics(cycle):
    i = cycle["incident"]
    return {
        "switch_to_detection_s": seconds(cycle["injected"], i["detected"]),
        "first_failure_to_detection_s": seconds(i["first_failure"], i["detected"]),
        "restore_to_confirmation_s": seconds(cycle["restored"], i["resolved"]),
        "signal_to_confirmation_s": seconds(i["first_signal"], i["resolved"]),
        "open_to_resolution_s": seconds(i["detected"], i["resolved"]),
        "duplicate_incidents": max(0, cycle["new_incidents"] - 1),
        "missed_incidents": int(cycle["new_incidents"] == 0),
    }


def stats(values):
    return {"min": min(values), "median": round(median(values), 3), "max": max(values)}


def summarize(cycles):
    rows = [metrics(c) for c in cycles]
    result = {k: stats([row[k] for row in rows]) for k in rows[0]}
    timeouts = [s["ms"] for c in cycles for s in c["checks"] if s["outcome"] == "timeout"]
    result["timeouts"] = len(timeouts)
    result["timeout_ms"] = stats(timeouts) if timeouts else None
    return result


def benchmark(client):
    cycles = []
    path = Path(".run/benchmark.json")
    # Do not leave a previous success visible if the new run aborts on cycle one.
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps({"cycles": [], "complete": False}) + "\n")
    for index, mode in enumerate(MODES, 1):
        switches = []

        def change(value, timestamps=switches):
            set_mode(value)
            timestamps.append(datetime.now(UTC).isoformat(timespec="milliseconds"))

        print(f"Cycle {index}/{len(MODES)} · {mode}", flush=True)
        data = run(client, change, slow=mode == "slow")
        data.update(mode=mode, injected=switches[1], restored=switches[2])
        cycles.append(data)
        output = {
            "cycles": cycles,
            "complete": len(cycles) == len(MODES),
            "summary": summarize(cycles),
        }
        path.write_text(json.dumps(output, indent=2) + "\n")
    print(json.dumps(output["summary"], indent=2))


if __name__ == "__main__":

    def interrupt(*_):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, interrupt)
    try:
        set_mode("healthy")
        start("fixture")
        start("main")
        with httpx.Client(
            base_url=f"http://127.0.0.1:{API_PORT}", trust_env=False, timeout=3
        ) as client:
            benchmark(client)
    finally:
        set_mode("healthy")
