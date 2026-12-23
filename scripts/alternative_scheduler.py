import asyncio

from apscheduler.schedulers.asyncio import AsyncIOScheduler


async def illustrate(check_once):
    scheduler = AsyncIOScheduler(timezone="UTC")
    scheduler.add_job(
        check_once,
        "interval",
        seconds=5,
        id="demo",
        args=["demo"],
        max_instances=1,
        coalesce=True,
        misfire_grace_time=2,
        replace_existing=True,
    )
    scheduler.start()
    try:
        await asyncio.sleep(11)
    finally:
        scheduler.shutdown(wait=False)


calls = []


async def fake(key):
    calls.append(key)


asyncio.run(illustrate(fake))
assert calls == ["demo", "demo"]
print(calls)
