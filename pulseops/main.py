import fcntl
import json
import secrets
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .config import DATA, TARGETS, Settings
from .scheduler import Scheduler
from .store import Store, summary

DIST = Path(__file__).resolve().parent.parent / "frontend/dist"
Limit = Annotated[int, Query(ge=1, le=200)]
Offset = Annotated[int, Query(ge=0)]


def approved(key):
    if key not in TARGETS:
        raise HTTPException(404, "Unknown monitor")
    return key


def create_app(directory=DATA, schedule=True):
    @asynccontextmanager
    async def lifespan(app):
        app.state.session = secrets.token_urlsafe(32)
        app.state.scheduler = None
        app.state.store = None
        lock = None
        try:
            directory.mkdir(parents=True, exist_ok=True)
            lock = (directory / "scheduler.lock").open("a")
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                lock.close()
                raise RuntimeError("A scheduler already owns this data directory") from None
            app.state.store = Store(directory / "pulseops.sqlite3")
            if schedule:
                app.state.scheduler = Scheduler(app.state.store)
        except (sqlite3.Error, OSError):
            print('{"outcome":"storage_unavailable"}', flush=True)
        try:
            yield
        finally:
            if app.state.scheduler:
                await app.state.scheduler.close()
            if app.state.store:
                app.state.store.db.close()
            if lock:
                lock.close()

    app = FastAPI(title="PulseOps", lifespan=lifespan)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    def store():
        if not app.state.store:
            raise HTTPException(503, "Storage unavailable")
        return app.state.store

    @app.exception_handler(sqlite3.Error)
    async def storage_error(request, exc):
        return JSONResponse({"detail": "Storage unavailable"}, status_code=503)

    @app.get("/health")
    async def health(response: Response):
        try:
            store().db.execute("SELECT id FROM monitors LIMIT 1").fetchone()
            if app.state.scheduler and (
                app.state.scheduler.storage_errors
                or any(t.done() for t in app.state.scheduler.tasks)
            ):
                raise HTTPException(503)
        except (HTTPException, sqlite3.Error):
            response.status_code = 503
            return {"service": "pulseops", "status": "unavailable"}
        return {"service": "pulseops", "status": "ok"}

    def same_origin(request):
        if request.headers.get("x-pulseops") != "local" or request.headers.get(
            "origin", str(request.base_url).rstrip("/")
        ) != str(request.base_url).rstrip("/"):
            raise HTTPException(403, "Local requests only")

    @app.post("/api/session")
    async def session(request: Request, response: Response):
        same_origin(request)
        response.set_cookie(
            "pulseops",
            app.state.session,
            httponly=True,
            samesite="strict",
            path="/api",
            max_age=3600,
        )
        return {"role": "local reviewer"}

    @app.get("/api/monitors")
    async def monitors():
        return [store().overview(key) for key in TARGETS]

    @app.put("/api/monitors/{key}")
    async def configure(key: str, settings: Settings, request: Request):
        same_origin(request)
        if request.cookies.get("pulseops") != app.state.session:
            raise HTTPException(401, "Open a local session first")
        if settings.enabled and not TARGETS[approved(key)].url:
            raise HTTPException(409, "Use native mode for this preset")
        db = store()
        old = db.monitor(approved(key))
        if all(old[k] == v for k, v in settings.model_dump().items()):
            return old
        m = db.configure(key, settings)
        print(
            json.dumps(
                {
                    "monitor": key,
                    "outcome": "configured",
                    "previous": old["state"],
                    "state": m["state"],
                }
            ),
            flush=True,
        )
        if app.state.scheduler and (
            old["enabled"] != m["enabled"] or old["interval"] != m["interval"]
        ):
            app.state.scheduler.changed[key].set()
        return m

    @app.get("/api/monitors/{key}/checks")
    async def checks(key: str, limit: Limit = 60, offset: Offset = 0):
        return store().checks(approved(key), limit, offset)

    @app.get("/api/monitors/{key}/summary")
    async def service_summary(key: str, limit: Limit = 60):
        return summary(store().checks(approved(key), limit))

    @app.get("/api/incidents")
    async def incidents(monitor: str | None = None, limit: Limit = 20, offset: Offset = 0):
        return store().incidents(approved(monitor) if monitor is not None else None, limit, offset)

    @app.get("/api/incidents/{incident}")
    async def incident_detail(incident: int):
        detail = store().detail(incident)
        if not detail:
            raise HTTPException(404, "Incident not found")
        return detail

    @app.get("/api/status")
    async def status():
        return [
            {"name": t.name, "state": store().monitor(k)["state"], "simulated": k == "demo"}
            for k, t in TARGETS.items()
        ]

    @app.get("/", include_in_schema=False)
    @app.get("/status", include_in_schema=False)
    async def index():
        if (DIST / "index.html").exists():
            return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
        return HTMLResponse(
            'PulseOps API running. <a href="/docs">Open API docs</a> · <a href="/api/status">Status</a>'
        )

    app.mount("/assets", StaticFiles(directory=DIST / "assets", check_dir=False))
    return app


app = create_app()
