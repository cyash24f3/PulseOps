"""Bounded public read access. No user-controlled values in logs or outbound URLs."""

import asyncio
import json
import os
import re
import secrets
import time
from collections import deque

from fastapi.responses import JSONResponse


def hosts():
    result = ["127.0.0.1", "localhost"]
    for name in ("PULSE_HOST", "RENDER_EXTERNAL_HOSTNAME"):
        host = os.getenv(name)
        if host:
            if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{0,252}", host):
                raise ValueError("Invalid dashboard hostname")
            result.append(host)
    return result


class ReadOnly:
    def __init__(self, app):
        self.app = app
        self.recent = deque()
        self.slots = asyncio.Semaphore(24)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = time.monotonic()
        rid = secrets.token_hex(12)
        status = 500
        sent = False
        sample = None

        async def outgoing(message):
            nonlocal sent, status, sample
            if message["type"] == "http.response.start":
                sent = True
                if scope["path"] == "/api/monitors" and message["status"] == 200:
                    rows = scope["app"].state.store.checks("demo", 1)
                    if rows:
                        sample = rows[0]["id"]
                        message["headers"].append((b"x-pulseops-sample", str(sample).encode()))
                status = message["status"]
                message["headers"].extend(
                    [
                        (b"x-request-id", rid.encode()),
                        (b"x-content-type-options", b"nosniff"),
                        (b"referrer-policy", b"no-referrer"),
                        (
                            b"content-security-policy",
                            b"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
                        ),
                        (b"cache-control", b"no-store"),
                    ]
                )
            await send(message)

        async def reject(code):
            await JSONResponse({"detail": "Request rejected"}, status_code=code)(
                scope, receive, outgoing
            )

        try:
            while self.recent and self.recent[0] <= started - 10:
                self.recent.popleft()
            if len(self.recent) >= 300 or self.slots.locked():
                return await reject(429)
            self.recent.append(started)
            if scope["method"] not in ("GET", "HEAD"):
                return await reject(405)
            if len(scope["raw_path"]) + len(scope["query_string"]) > 512:
                return await reject(414)
            if any(
                k == b"transfer-encoding" or k == b"content-length" and v != b"0"
                for k, v in scope["headers"]
            ):
                return await reject(413)
            async with self.slots, asyncio.timeout(6):
                await self.app(scope, receive, outgoing)
        except TimeoutError:
            if sent:
                raise
            await reject(504)
        finally:
            print(
                json.dumps(
                    {
                        "request_id": rid,
                        "sample": sample,
                        "status": status,
                        "ms": round(1000 * (time.monotonic() - started), 2),
                    }
                ),
                flush=True,
            )
