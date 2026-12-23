# Public Docker release

The public image serves a production React build and FastAPI from one origin. All observations and incident timelines come from SQLite via the API. The public static Pages build and local administrator UI have separate build targets.

## Start locally

From the repository root with Docker and Compose v2 installed, use a separate project and port.

```sh
docker compose -p pulseops_public -f compose.public.yaml up -d --build --wait
curl -fsS http://127.0.0.1:18033/health
curl -fsSi http://127.0.0.1:18033/api/monitors
docker compose -p pulseops_public -f compose.public.yaml down
```

This retains the dedicated volume. The only application data directory is /data (UID 10001). The default port inside the container is 8013. For a managed host, build Dockerfile.public from the repository root with no arguments, let the platform set PORT and terminate TLS at its managed ingress. For a private host, use PULSE_HOST for the exact dashboard host behind a trusted HTTPS proxy. No external database or admin ports are needed.

## Runtime

One Uvicorn worker runs the asyncio scheduler with a directory lock. The internal demo dependency is a separate FastAPI fixture reached through an HTTPX ASGI transport. Its timing measures the in-process request. It has no public control route. The operator can create /data/paused to pause checks and remove it to resume. Changes are observed on the next tick. Never inject failures into real services.

On a dedicated private Docker network, PULSE_PEERS accepts a comma-separated subset of visionflow and resolveai. The fixed service names use ports 8011 and 8012 and path /health. Keep this setting empty on sleeping hosts. For verified Render services, set PULSE_VISIONFLOW_ORIGIN and PULSE_RESOLVEAI_ORIGIN to the exact owner-controlled HTTPS origins without trailing slashes. Only the named service subdomains are supported. The Check button asks the server to verify the corresponding /health response with an exact service ID and status ok. Requests time out after four seconds, reject redirects and are limited to one attempt per service per minute. Sleeping applications can time out during the first check. No automated sibling wakeups. Unconfigured targets have no active probes.

Public mode disables writes, settings, interactive API documentation and uploaded data. Visitors see the same bounded sample telemetry and have no accounts or stored profiles. API reads have a six-second deadline, a 512-byte path and query limit, zero request body allowance, and a global budget of 300 requests per ten seconds. Logs record generated IDs, durations, status, and a numeric sample ID on monitor reads. Compare X-Request-ID and X-PulseOps-Sample to the server logs and returned demo check. The UI refreshes for roughly a minute. A sleeping process cannot schedule probes. Render Free clears ephemeral SQLite history on sleep, restart or redeploy. A persistent single-host volume survives container replacement. A volume is not a backup.

## Verify and roll back

After make setup, use the following commands. This drill creates and removes only its own disposable containers and volume. It checks autonomous samples, pause and recovery, a single incident despite four consecutive failures, persistence and reset.

```sh
docker build -f Dockerfile.public -t pulseops-public:tested .
.venv/bin/python scripts/public_smoke.py
```

Keep the previous verified image under a separate tag on a single host. To roll back without deleting the named volume, run `PULSE_IMAGE=pulseops-public:previous docker compose -p pulseops_public -f compose.public.yaml up -d --no-build --force-recreate` after checking schema compatibility. For a managed service, deploy the last verified commit or suspend the new service if no working revision exists. Disable automatic deploys. No monitoring pings are required.
