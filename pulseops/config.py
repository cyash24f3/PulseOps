"""Operator-owned targets. No request supplies a host, port or path."""

import os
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
