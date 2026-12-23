# Local API and storage

Start with `make start`. The default origin is `http://127.0.0.1:8013`. The [interactive reference](http://127.0.0.1:8013/docs) and [OpenAPI JSON](http://127.0.0.1:8013/openapi.json) describe the running build. The API uses JSON. History timestamps are UTC ISO 8601 and request durations are milliseconds.

## Reads

| GET path | Result |
| --- | --- |
| `/health` | HTTP 200 with `{"service":"pulseops","status":"ok"}` when the API, scheduler and storage are available. HTTP 503 uses `status=unavailable`. Does not make network calls. |
| `/api/status` | Names, display states and simulation flags only. The read-only `/status` page uses this route. |
| `/api/monitors` | Current settings, state, active incident ID, 60 recent checks and per-service summary for each allowed preset. |
| `/api/monitors/{key}/checks` | Newest first. Default limit 60 and offset 0. Each result includes ID, monitor, timestamp, outcome, elapsed ms, nullable HTTP code and resulting state. |
| `/api/monitors/{key}/summary` | Counts, ratio from 0 to 1, p95, start and end for the newest requested observations. Default limit 60. Empty windows have null rate, p95 and times. |
| `/api/incidents` | Newest first. Optional `monitor` filter, default limit 20 and offset 0. A null `resolved` means open. |
| `/api/incidents/{incident}` | One incident by integer ID, including ordered events. |

Allowed preset keys are `demo`, `visionflow` and `resolveai`. Limits are 1–200. Offsets start at zero. New samples can shift offset pages during pagination. Unknown monitors and missing incident IDs return 404. Invalid request values return 422. A storage error can return 503.

```sh
base=http://127.0.0.1:8013
curl -fsS "$base/api/monitors/visionflow/checks?limit=5&offset=0"
curl -fsS "$base/api/monitors/resolveai/summary?limit=60"
curl -fsS "$base/api/incidents?monitor=demo&limit=10&offset=0"
```

## Changes

`POST /api/session` with `X-PulseOps: local` issues a one-hour, HTTP-only, SameSite Strict cookie scoped to `/api`. Keep it local. `PUT /api/monitors/{key}` uses that cookie, the same header and a JSON settings document. The API validates a browser Origin when present. This protects against accidental cross-origin changes but cannot identify individual users on a shared machine.

| Field | Valid range | Default if omitted |
| --- | --- | --- |
| `enabled` | Boolean | Required |
| `interval` | Integer 1–3,600 seconds | 5 |
| `deadline` | 0.1–10 seconds | 2 |
| `failures` | Integer 1–20 | 3 |
| `successes` | Integer 1–20 | 2 |

This is a replacement operation. Send all five fields to preserve custom timings. The UI does this automatically. Missing session returns 401, invalid local header or Origin returns 403, and enabling a native-only service under Compose returns 409. Arbitrary URL fields are rejected. Fixture failure modes are deliberately absent from the HTTP API.

## Database schema

The authoritative [SQLite DDL](../pulseops/schema.sql) is initialized idempotently by [Store](../pulseops/store.py). The diagram shows principal columns. Nullable fields record incomplete work, such as recovery that has not happened yet.

```mermaid
erDiagram
    monitors ||--o{ checks : generates
    monitors ||--o{ incidents : experiences
    incidents ||--o{ events : records
    monitors {
        TEXT id PK
        INTEGER enabled
        INTEGER interval
        REAL deadline
        INTEGER failures
        INTEGER successes
        TEXT state
        INTEGER streak
        TEXT since
        INTEGER revision
    }
    checks {
        INTEGER id PK
        TEXT monitor FK
        TEXT at
        TEXT outcome
        REAL ms
        INTEGER code
        TEXT state
    }
    incidents {
        INTEGER id PK
        TEXT monitor FK
        TEXT first_failure
        TEXT detected
        TEXT first_signal
        TEXT resolved
        TEXT reason
    }
    events {
        INTEGER id PK
        INTEGER incident FK
        TEXT at
        TEXT kind
    }
```

A unique partial index on `incidents(monitor) WHERE resolved IS NULL` prevents two open incidents for a monitor. Foreign keys link observations and incidents to monitors. When retention removes an old resolved incident, SQLite also deletes its events. The retention query excludes active incidents. Indexes cover service and time, check sequence and incident event time. Reads of recent samples order by descending ID to break timing ties.

For a read-only inspection of the default native database, use the following shell command after a drill.

```sh
sqlite3 -readonly data/pulseops.sqlite3 "
SELECT i.id, i.monitor, i.reason, e.kind, e.at
FROM incidents i JOIN events e ON e.incident = i.id
WHERE i.id = (SELECT MAX(id) FROM incidents WHERE monitor = 'demo')
ORDER BY e.id"
```
