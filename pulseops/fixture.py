"""The simulated dependency has no network-accessible control endpoint."""

import argparse
import asyncio
from pathlib import Path
from tempfile import NamedTemporaryFile

from fastapi import FastAPI, Response

from .config import DATA

app = FastAPI(docs_url=None, redoc_url=None)
MODE = DATA / "fixture-mode"


def set_mode(mode: str):
    MODE.parent.mkdir(parents=True, exist_ok=True)

    with NamedTemporaryFile(mode="w", dir=MODE.parent, delete=False) as file:
        file.write(mode)
    Path(file.name).replace(MODE)


@app.get("/health")
async def health(response: Response):
    mode = MODE.read_text() if MODE.exists() else "healthy"
    if mode == "slow":
        await asyncio.sleep(12)
    if mode == "503":
        response.status_code = 503
        return {"service": "demo", "status": "unavailable"}
    return {"service": "demo", "status": "ok"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["healthy", "503", "slow"])
    set_mode(parser.parse_args().mode)
