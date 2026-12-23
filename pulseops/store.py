"""One connection on the event loop. No awaits inside a transaction."""

import math
import sqlite3
from datetime import UTC, datetime
from pathlib import Path

from .config import TARGETS, Settings
from .probe import Result


def utc():
    return datetime.now(UTC).isoformat(timespec="milliseconds")


def summary(checks):
    times = sorted(c["ms"] for c in checks if c["outcome"] != "timeout")
    passed = sum(c["outcome"] == "ok" for c in checks)
    return {
        "total": len(checks),
        "passed": passed,
        "rate": passed / len(checks) if checks else None,
        "p95": times[math.ceil(len(times) * 0.95) - 1] if times else None,
        "start": checks[-1]["at"] if checks else None,
        "end": checks[0]["at"] if checks else None,
    }


class Store:
    def __init__(self, path, clock=utc):
        self.clock = clock
        self.db = sqlite3.connect(path, timeout=0.25)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(Path(__file__).with_name("schema.sql").read_text())
        with self.db:
            for key in TARGETS:
                enabled = key == "demo"
                self.db.execute(
                    """INSERT OR IGNORE INTO monitors
                    (id,enabled,interval,deadline,failures,successes,state) VALUES (?,?,5,2,3,2,?)""",
                    (key, enabled, "pending" if enabled else "paused"),
                )

    def monitor(self, key):
        row = dict(self.db.execute("SELECT * FROM monitors WHERE id=?", (key,)).fetchone())
        row["enabled"] = bool(row["enabled"])
        return row

    def active(self, key):
        return self.db.execute(
            "SELECT * FROM incidents WHERE monitor=? AND resolved IS NULL", (key,)
        ).fetchone()

    def event(self, incident, at, kind):
        self.db.execute("INSERT INTO events(incident,at,kind) VALUES (?,?,?)", (incident, at, kind))

    def configure(self, key, settings: Settings):
        with self.db:
            old = self.monitor(key)
            active = self.active(key)
            changed = old["enabled"] != settings.enabled
            state = old["state"]
            if changed:
                state = ("down" if active else "pending") if settings.enabled else "paused"
                if active:
                    self.event(
                        active["id"], self.clock(), "resumed" if settings.enabled else "paused"
                    )
            self.db.execute(
                """UPDATE monitors SET enabled=?,interval=?,deadline=?,failures=?,successes=?,
                state=?,streak=?,since=?,revision=revision+1 WHERE id=?""",
                (
                    settings.enabled,
                    settings.interval,
                    settings.deadline,
                    settings.failures,
                    settings.successes,
                    state,
                    0 if changed else old["streak"],
                    None if changed else old["since"],
                    key,
                ),
            )
            return self.monitor(key)

    def record(self, key, result: Result, revision):
        now = self.clock()
        with self.db:
            m = self.monitor(key)
            if not m["enabled"] or revision != m["revision"]:
                return None  # Discard an in-flight request after a settings change.
            active = self.active(key)
            ok = result.outcome == "ok"
            streak, since = 0, None
            state = "healthy" if ok else "down"
            if not active and not ok:
                state, streak, since = "failing", m["streak"] + 1, m["since"] or now
                if streak >= m["failures"]:
                    reason = (
                        result.outcome if result.code is None else f"{result.outcome} {result.code}"
                    )
                    incident = self.db.execute(
                        """INSERT INTO incidents(monitor,first_failure,detected,reason)
                        VALUES (?,?,?,?)""",
                        (key, since, now, reason),
                    ).lastrowid
                    self.event(incident, since, "first_failure")
                    self.event(incident, now, "opened")
                    state, streak, since = "down", 0, None
            elif active and ok:
                state, streak = "recovering", m["streak"] + 1
                if streak == 1:
                    self.event(active["id"], now, "recovery_signal")
                    self.db.execute(
                        "UPDATE incidents SET first_signal=COALESCE(first_signal,?) WHERE id=?",
                        (now, active["id"]),
                    )
                if streak >= m["successes"]:
                    self.db.execute(
                        "UPDATE incidents SET resolved=? WHERE id=?", (now, active["id"])
                    )
                    self.event(active["id"], now, "resolved")
                    state, streak = "healthy", 0
            elif active and m["state"] == "recovering":
                self.event(active["id"], now, "failed_again")

            self.db.execute(
                "UPDATE monitors SET state=?,streak=?,since=? WHERE id=?",
                (state, streak, since, key),
            )
            self.db.execute(
                "INSERT INTO checks(monitor,at,outcome,ms,code,state) VALUES (?,?,?,?,?,?)",
                (key, now, result.outcome, result.ms, result.code, state),
            )
            # Active events survive rotation of the raw observations.
            self.db.execute(
                """DELETE FROM checks WHERE monitor=? AND id <=
                    (SELECT id FROM checks WHERE monitor=? ORDER BY id DESC LIMIT 1 OFFSET 10000)
                    """,
                (key, key),
            )
            self.db.execute(
                """DELETE FROM incidents WHERE id IN (SELECT id FROM incidents WHERE monitor=?
                AND resolved IS NOT NULL ORDER BY id DESC LIMIT -1 OFFSET 100)""",
                (key,),
            )
            return state

    def checks(self, key, limit=60, offset=0):
        return [
            dict(row)
            for row in self.db.execute(
                "SELECT * FROM checks WHERE monitor=? ORDER BY id DESC LIMIT ? OFFSET ?",
                (key, limit, offset),
            )
        ]

    def overview(self, key):
        m = self.monitor(key)
        samples = self.checks(key)
        active = self.active(key)
        return dict(
            **m,
            name=TARGETS[key].name,
            available=bool(TARGETS[key].url),
            active=active["id"] if active else None,
            summary=summary(samples),
            checks=samples,
        )

    def incidents(self, key=None, limit=20, offset=0):
        rows = self.db.execute(
            """SELECT * FROM incidents WHERE (? IS NULL OR monitor=?)
            ORDER BY id DESC LIMIT ? OFFSET ?""",
            (key, key, limit, offset),
        )
        return [dict(row) for row in rows]

    def detail(self, incident):
        row = self.db.execute("SELECT * FROM incidents WHERE id=?", (incident,)).fetchone()
        if row:
            events = self.db.execute(
                "SELECT at,kind FROM events WHERE incident=? ORDER BY id", (incident,)
            )
            return dict(row, events=[dict(e) for e in events])
