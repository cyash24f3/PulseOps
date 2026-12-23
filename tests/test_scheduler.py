import asyncio

from pulseops import scheduler
from pulseops.config import Settings
from pulseops.probe import Result
from pulseops.store import Store


def test_inflight_edit_and_shutdown(tmp_path, monkeypatch):
    async def exercise():
        db = Store(tmp_path / "test.sqlite3")
        entered = asyncio.Event()
        release = asyncio.Event()
        second = asyncio.Event()
        calls = []

        async def blocked(client, target, deadline):
            calls.append(target.name)
            if len(calls) == 1:
                entered.set()
                await release.wait()
            else:
                second.set()
            return Result("ok", 10, 200)

        monkeypatch.setattr(scheduler, "probe", blocked)
        monitor = scheduler.Scheduler(db)
        try:
            await asyncio.wait_for(entered.wait(), 2)
            db.configure("demo", Settings(enabled=True, interval=1))
            monitor.changed["demo"].set()
            await asyncio.sleep(0.02)
            assert calls == ["Demo service"]
            release.set()
            await asyncio.wait_for(second.wait(), 2)
            assert len(db.checks("demo")) == 1
            assert not db.checks("visionflow") and not db.checks("resolveai")
        finally:
            await monitor.close()
            db.db.close()
        assert all(task.done() for task in monitor.tasks)
        assert monitor.client.is_closed

    asyncio.run(exercise())
