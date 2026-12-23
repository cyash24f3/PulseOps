import asyncio
import json
import sqlite3
import time

import httpx

from .config import DATA, PUBLIC, TARGETS
from .fixture import app as fixture_app
from .probe import probe


class Scheduler:
    def __init__(self, store):
        self.store = store
        self.changed = {key: asyncio.Event() for key in TARGETS}
        self.storage_errors = set()
        self.slots = asyncio.Semaphore(3)
        self.client = httpx.AsyncClient(
            mounts={"http://fixture": httpx.ASGITransport(app=fixture_app)} if PUBLIC else None,
            trust_env=False,
            limits=httpx.Limits(max_connections=3, max_keepalive_connections=0),
        )
        self.tasks = [asyncio.create_task(self.loop(key)) for key in TARGETS]

    async def loop(self, key):
        wake = self.changed[key]
        while True:
            wake.clear()
            start = time.monotonic()
            try:
                m = self.store.monitor(key)
                if not m["enabled"] or not TARGETS[key].url or TARGETS[key].manual:
                    self.storage_errors.discard(key)
                    await wake.wait()
                    continue
                if PUBLIC and (DATA / "paused").exists():
                    await asyncio.sleep(1)
                    continue
                async with self.slots:
                    result = await probe(self.client, TARGETS[key], m["deadline"])
                state = self.store.record(key, result, m["revision"])
                self.storage_errors.discard(key)
                print(
                    json.dumps(
                        {
                            "monitor": key,
                            "outcome": result.outcome,
                            "code": result.code,
                            "ms": result.ms,
                            "previous": m["state"],
                            "state": state or "discarded",
                        }
                    ),
                    flush=True,
                )
                # Skip missed ticks. A slow response never queues a burst of retries.
                elapsed = time.monotonic() - start
                delay = m["interval"] - elapsed % m["interval"]
            except sqlite3.Error:
                self.storage_errors.add(key)
                print(json.dumps({"monitor": key, "outcome": "storage_error"}), flush=True)
                delay = 5
            try:
                await asyncio.wait_for(wake.wait(), delay)
            except TimeoutError:
                pass

    async def close(self):
        for task in self.tasks:
            task.cancel()
        await asyncio.gather(*self.tasks, return_exceptions=True)
        await self.client.aclose()
