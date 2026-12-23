import sqlite3
from datetime import UTC, datetime, timedelta

import pytest

from pulseops.config import Settings
from pulseops.probe import Result
from pulseops.store import Store, summary


class Clock:
    now = datetime(2026, 12, 23, tzinfo=UTC)

    def __call__(self):
        self.now += timedelta(seconds=5)
        return self.now.isoformat()


@pytest.fixture()
def db(tmp_path):
    store = Store(tmp_path / "db", Clock())
    yield store
    store.db.close()


def observe(db, outcomes):
    return [
        db.record(
            "demo", Result("ok" if c == "+" else "timeout", 12), db.monitor("demo")["revision"]
        )
        for c in outcomes
    ]


def test_boundaries_and_timestamps(db):
    assert db.monitor("demo")["state"] == "pending"
    assert observe(db, "-----++") == [
        "failing",
        "failing",
        "down",
        "down",
        "down",
        "recovering",
        "healthy",
    ]
    assert len(db.incidents()) == 1
    d = db.detail(1)
    assert [e["kind"] for e in d["events"]] == [
        "first_failure",
        "opened",
        "recovery_signal",
        "resolved",
    ]
    assert [
        datetime.fromisoformat(d[k]).second
        for k in ["first_failure", "detected", "first_signal", "resolved"]
    ] == [5, 15, 30, 35]


def test_transient_failure(db):
    assert observe(db, "+--+--+") == [
        "healthy",
        "failing",
        "failing",
        "healthy",
        "failing",
        "failing",
        "healthy",
    ]
    assert not db.incidents()


def test_flapping_keeps_first_signal(db):
    assert observe(db, "---+-+-++")[-1] == "healthy"
    assert len(db.incidents()) == 1
    assert db.detail(1)["first_signal"].endswith("20+00:00")
    assert [e["kind"] for e in db.detail(1)["events"]].count("failed_again") == 2


def test_pause_resume_discard_stale_observation(db):
    observe(db, "--")
    db.configure("demo", Settings(enabled=False))
    assert observe(db, "-") == [None]
    assert db.monitor("demo")["state"] == "paused"
    db.configure("demo", Settings(enabled=True))
    assert db.record("demo", Result("timeout", 2), 0) is None
    assert len(db.checks("demo")) == 2
    assert observe(db, "-") == ["failing"]
    assert not db.incidents()


def test_pause_does_not_close_active(db):
    observe(db, "---+")
    db.configure("demo", Settings(enabled=False))
    db.configure("demo", Settings(enabled=True))
    assert db.active("demo")["id"] == 1
    assert observe(db, "++") == ["recovering", "healthy"]
    assert [e["kind"] for e in db.detail(1)["events"]][3:5] == ["paused", "resumed"]


def test_settings_take_effect_on_next_observation(db):
    observe(db, "-")
    db.configure("demo", Settings(enabled=True, failures=1, successes=1))
    assert not db.incidents()
    assert observe(db, "-+-") == ["down", "healthy", "down"]
    assert len(db.incidents()) == 2


def test_empty_window():
    assert summary([]) == {
        "total": 0,
        "passed": 0,
        "start": None,
        "end": None,
        "p95": None,
        "rate": None,
    }


def test_nearest_rank_excludes_timeouts():
    rows = [{"ms": n, "at": str(n), "outcome": "ok"} for n in range(20, 0, -1)]
    rows.insert(0, {"ms": 2000, "at": "21", "outcome": "timeout"})
    assert summary(rows) == {
        "total": 21,
        "passed": 20,
        "start": "1",
        "end": "21",
        "p95": 19,
        "rate": 20 / 21,
    }
    assert summary(rows[:1])["p95"] is None


def test_unique_index_and_atomic_rollback(db):
    observe(db, "---")
    with pytest.raises(sqlite3.IntegrityError):
        db.db.execute("""INSERT INTO incidents(monitor,first_failure,detected,reason)
          VALUES('demo','a','a','timeout')""")
    db.db.rollback()
    db.db.execute(
        """CREATE TRIGGER corrupt BEFORE INSERT ON checks BEGIN SELECT RAISE(ABORT,'test'); END"""
    )
    with pytest.raises(sqlite3.IntegrityError):
        observe(db, "+")
    assert db.active("demo")["first_signal"] is None
    assert db.monitor("demo")["state"] == "down"


def test_retention_preserves_active(db):
    db.configure("demo", Settings(enabled=True, failures=1, successes=1))
    observe(db, "-+" * 101 + "-")
    with db.db:
        db.db.executemany(
            """INSERT INTO checks(monitor,at,outcome,ms,state)
            VALUES('demo',?,'timeout',1,'down')""",
            ((str(i),) for i in range(10000)),
        )
    observe(db, "-")
    assert len(db.checks("demo", 12000)) == 10000
    assert len(db.incidents(limit=200)) == 101
    assert db.active("demo")["id"] == 102 and len(db.detail(102)["events"]) == 2
    assert not db.detail(1)
