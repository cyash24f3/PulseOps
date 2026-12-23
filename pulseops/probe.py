import asyncio
import time
from dataclasses import dataclass

import httpx

from .config import Target


@dataclass(frozen=True)
class Result:
    outcome: str
    ms: float
    code: int | None = None


async def probe(client: httpx.AsyncClient, target: Target, deadline: float) -> Result:
    assert target.url
    started = time.monotonic()
    code = None
    try:
        async with asyncio.timeout(deadline):
            response = await client.get(
                target.url,
                follow_redirects=False,
                timeout=httpx.Timeout(deadline, connect=min(deadline, 0.8)),
            )
            code = response.status_code
            if response.is_redirect:
                outcome = "redirect"
            elif code != 200:
                outcome = "http_error"
            else:
                body = response.json()
                if not isinstance(body, dict) or body.get("status") != "ok":
                    outcome = "invalid_payload"
                elif body.get("service") != target.expected:
                    outcome = "wrong_service"
                else:
                    outcome = "ok"
    except (ValueError, UnicodeError, RecursionError):
        outcome = "invalid_payload"
    except (TimeoutError, httpx.TimeoutException):
        outcome = "timeout"
    except httpx.RequestError:
        outcome = "connection_error"
    return Result(outcome, round((time.monotonic() - started) * 1000, 2), code)
