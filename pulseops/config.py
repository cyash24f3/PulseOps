"""Operator-owned targets. No request supplies a host, port or path."""

import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

DATA = Path(os.getenv("PULSE_DATA", "data"))
API_PORT = int(os.getenv("PULSE_PORT", "8013"))
FIXTURE_PORT = int(os.getenv("FIXTURE_PORT", "8113"))
CONTAINER = os.getenv("PULSE_NETWORK") == "compose"


@dataclass(frozen=True)
class Target:
    name: str
    url: str | None
    expected: str
    manual: bool = False


def local(port: int) -> str:
    if not 1 <= port <= 65535:
        raise ValueError("Invalid local port")
    return f"http://127.0.0.1:{port}/health"


TARGETS = {
    "demo": Target(
        "Demo service", "http://fixture:8113/health" if CONTAINER else local(FIXTURE_PORT), "demo"
    ),
    "visionflow": Target("VisionFlow", None if CONTAINER else local(8011), "visionflow"),
    "resolveai": Target("ResolveAI", None if CONTAINER else local(8012), "resolveai"),
}


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    enabled: bool
    interval: Annotated[int, Field(ge=1, le=3600)] = 5
    deadline: Annotated[float, Field(ge=0.1, le=10)] = 2
    failures: Annotated[int, Field(ge=1, le=20)] = 3
    successes: Annotated[int, Field(ge=1, le=20)] = 2


PUBLIC = os.getenv("PULSE_NETWORK") == "public"


def public_targets(peers: str):
    # Service names on an operator-owned, private Docker network only.
    allowed = {"visionflow": ("VisionFlow", 8011), "resolveai": ("ResolveAI", 8012)}
    enabled = set(peers.split(",")) if peers else set()
    if not enabled <= allowed.keys() or (enabled and os.getenv("RENDER")):
        raise ValueError("Unsupported peer configuration")
    targets = {
        "demo": Target("Demo service", "http://fixture/health", "demo"),
        **{
            key: Target(label, f"http://{key}:{port}/health" if key in enabled else None, key)
            for key, (label, port) in allowed.items()
        },
    }

    for key, (label, _) in allowed.items():
        origin = os.getenv(f"PULSE_{key.upper()}_ORIGIN")
        if not origin:
            continue
        if key in enabled or not re.fullmatch(
            rf"https://(?=[a-z0-9-]{{1,63}}\.)(?:[a-z0-9-]+-)?{key}(?:-[a-z0-9-]+)?\.onrender\.com",
            origin,
        ):
            raise ValueError("Invalid service origin")
        targets[key] = Target(label, origin + "/health", key, manual=True)
    return targets


if PUBLIC:
    TARGETS = public_targets(os.getenv("PULSE_PEERS", ""))
