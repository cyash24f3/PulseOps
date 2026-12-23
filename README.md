# PulseOps

**[Live Docker app](https://cyash24f3-pulseops.onrender.com/)** · No login required

The Python scheduler checks an isolated demo every five seconds while the service is awake. Select **Check** beside VisionFlow or ResolveAI to measure its FastAPI health endpoint. If the service is waking up, retry after a minute. [Docker setup and rollback](docs/docker-public.md).

Render Free sleeps after 15 idle minutes. Allow about a minute to wake up. SQLite data resets on sleep, restart or redeployment.

**[Live browser demo](https://cyash24f3.github.io/PulseOps/)** · [Status page](https://cyash24f3.github.io/PulseOps/#status) · No sign-in required

PulseOps measures service latency and turns repeated failures into a single incident. Explore the read-only Docker dashboard or run the scheduler locally with administrator controls.

![Browser dashboard after one simulated incident, with a real website check and separate simulated observations](docs/dashboard.png)

## Try the browser edition

1. The PulseOps row measures a real request to the site's static release marker on load and every 30 seconds while the tab is visible. **Check** takes another reading. A healthy response matches the service and build revision. It establishes website availability only.
2. Select **Run simulation**. A separate fixture supplies synthetic response codes and latencies. Watch it move from healthy to failing, down, recovering and healthy. Three failures open an incident. A fourth keeps the same incident open. Two consecutive successes close it.
3. Open **Recent incidents** for the timestamped timeline or **Status page** for a summary. Select a service to inspect samples. The success ratio counts passes over up to 60 completed checks. Use **1m**, **5m** or **All** to inspect the loaded checks. The median needs two timed HTTP responses. Nearest-rank p95 needs twenty. Timeouts and connection errors have no response latency.

Observations live in one tab and reset on reload. This is not 24/7 monitoring. VisionFlow and ResolveAI are manual website checks only when configured. An unreadable response, including a blocked cross-origin fetch, adds no sample. Checks omit credentials, reject redirects and time out after six seconds. There is no destination input. The historical [120-check benchmark](docs/benchmarks.md) is separate from this session.

## Using the console

**Overview** shows the last 32 check outcomes, the latest measured latency and the age of each observation. Grey slots mean no sample. A pass rate describes recorded checks only. **Monitors** filters by service name or state. Select a name to open history and inspect individual outcomes. In the chart, hover, tap or use the arrow keys to inspect a point.

**Unchecked** means no stored observation. **Stale** means the last check is older than three intervals, including 180 seconds for manual server checks and 90 seconds for manual browser checks. The server dashboard stops refreshing after about a minute. Refreshing the view reads saved observations. **Check APIs** explicitly probes the available targets outside cooldown.

**Incidents** records the first failure, detection and recovery separately. The status page is read-only. Simulation data stays separate from website and API observations.

## Full local app

Use macOS or Linux with Python 3.12, uv 0.12.1, Node 24, npm and Make. Start in a clean checkout.

```sh
make setup
make test
make start
curl -fsS http://127.0.0.1:8013/health
make demo
make stop
```

Open http://127.0.0.1:8013 while running. The native app uses loopback ports 8013 and 8113. Override them together with environment variables PULSE_PORT and FIXTURE_PORT if needed. Only the demo starts enabled. For optional local services, use `make verify` to check the expected identities on ports 8011 and 8012 before enabling them in Settings. Use `make timeout-demo` for a slow response drill or `make benchmark` for five controlled cycles. Restore the fixture with `make healthy` if interrupted.

### Docker Compose

Use Docker with Compose v2. Run this independently of the native app. Set a different host port with `export PULSE_PORT=18013` if 8013 is busy.

```sh
docker compose up --build -d --wait
curl -fsS "http://127.0.0.1:${PULSE_PORT:-8013}/health"
# Optional automated drill after make setup
.venv/bin/python -m pulseops.compose_demo
docker compose down
```

The API binds to loopback. The fixture runs on an internal network. The named volume retains SQLite history across restarts. Local sibling presets are disabled in Compose. Keep this single-operator API on a trusted machine. Its local session cookie is unsuitable for public access.

## How it works

```mermaid
flowchart LR
  UI[React dashboard] -->|browser| B[In-memory state]
  B --> M[Static marker and manual website checks]
  B --> D[Isolated outage drill]
  UI -->|local| A[FastAPI]
  A --> S[asyncio scheduler]
  S --> P[Bounded HTTP probes]
  P --> DB[(SQLite)]
  A --> DB
```

One scheduler owns the data directory. It skips missed ticks and limits concurrent requests to three. A transaction records the sample and changes incident state. A unique index enforces one open incident per service. The local API returns HTTP 200 and `{"service":"pulseops","status":"ok"}` on readiness, or 503 on storage or scheduler failure. Target outages are independent. See [API and schema](docs/api.md) for settings, pagination, retention and status routes.

The standalone [APScheduler example](scripts/alternative_scheduler.py) exercises a fake callback only. Run it separately with `uv run --no-project --with 'apscheduler>=3.11,<4' --python 3.12 python scripts/alternative_scheduler.py`. The application always uses asyncio.

## Browser build and verification

After setup, build the dedicated static directory with relative assets. Publish only its contents on the Pages branch after the source revision passes checks.

```sh
export VITE_REVISION=$(git rev-parse HEAD)
npm --prefix frontend run pages
python3 -m http.server 9013 --bind 127.0.0.1 --directory frontend/pages
```

In another terminal, run the desktop and mobile smoke tests with a matching Chromium install or set CHROMIUM_BIN to the executable.

```sh
uv run --no-project --with playwright playwright install chromium
uv run --no-project --with playwright python scripts/verify_pages.py http://127.0.0.1:9013/ "$(git rev-parse HEAD)"
```

CI runs lint, tests, both UI builds, dependency consistency checks, Docker build and an isolated Compose drill on pull requests and main pushes. Browser verification runs separately. The static build includes [third-party notices](frontend/notices.txt) for React, React DOM, Scheduler, Lucide and Inter. Python and build dependencies install from the lockfiles. No external dataset, model weights or API keys are needed.
