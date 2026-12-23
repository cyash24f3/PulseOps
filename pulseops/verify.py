"""Opt in to one GET per sibling. This never writes monitor data."""

import asyncio
import json

import httpx

from .config import CONTAINER, TARGETS
from .probe import probe


async def verify():
    if CONTAINER:
        raise SystemExit("Verify siblings in native mode.")
    passed = True
    async with httpx.AsyncClient(trust_env=False) as client:
        for key in ("visionflow", "resolveai"):
            result = await probe(client, TARGETS[key], 2)
            print(json.dumps(dict(service=key, **vars(result))))
            passed &= result.outcome == "ok"
    return passed


if __name__ == "__main__":
    raise SystemExit(0 if asyncio.run(verify()) else 1)
