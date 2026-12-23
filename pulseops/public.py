"""Public image entrypoint. Only the operator can configure or pause probes."""

import os

import uvicorn


def main():
    os.environ["PULSE_NETWORK"] = "public"
    port = int(os.environ.get("PORT", "8013"))
    if not 1024 <= port <= 65535:
        raise ValueError("Expected an unprivileged port")
    uvicorn.run(
        "pulseops.main:app",
        host="0.0.0.0",
        port=port,
        workers=1,
        access_log=False,
        server_header=False,
        proxy_headers=False,
        ws="none",
        limit_concurrency=48,
        timeout_keep_alive=4,
        timeout_graceful_shutdown=8,
        http="h11",
        h11_max_incomplete_event_size=8192,
    )


if __name__ == "__main__":
    main()
