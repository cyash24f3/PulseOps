"""Exercise a local public-mode preview with Chromium. No external probes or saved fixtures."""

import math
import os
import statistics
import sys
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


def verify(browser, url, width, height):
    context = browser.new_context(
        viewport={"width": width, "height": height}, has_touch=width < 600
    )
    page = context.new_page()
    page.clock.install()
    errors, calls = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda req: calls.append(req.url))
    with page.expect_response(url + "api/monitors") as event:
        page.goto(url)
    monitors = event.value.json()
    demo = next(row for row in monitors if row["id"] == "demo")
    observations = [
        s for s in demo["checks"] if s["code"] is not None and s["outcome"] != "timeout"
    ]
    assert len(observations) >= 2, "Wait for two completed fixture checks"
    expect(page.locator(".row")).to_have_count(len(monitors))
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_role("button", name="All", exact=True).click()
    expect(page.locator(".point")).to_have_count(len(observations))
    stats = page.locator(".metrics b").all_inner_texts()
    values = sorted(s["ms"] for s in observations)
    assert math.isclose(float(stats[1].split()[0]), statistics.median(values), abs_tol=0.051)
    if len(values) >= 20:
        expected = values[math.ceil(0.95 * len(values)) - 1]
        assert math.isclose(float(stats[2].split()[0]), expected, abs_tol=0.051)
    else:
        assert stats[2] == "—"
    plot = page.locator(".plot")
    if width < 600:
        plot.tap()
    else:
        plot.hover()
    expect(page.get_by_role("tooltip")).to_be_visible()
    page.mouse.move(0, 0)
    page.locator(".point.latest").focus()
    page.keyboard.press("ArrowLeft")
    expect(page.locator(".point:focus")).to_have_count(1)
    expect(page.locator(".point.latest:focus")).to_have_count(0)
    for name in ["1m", "5m", "All"]:
        tab = page.get_by_role("button", name=name, exact=True)
        tab.click()
        expect(tab).to_have_attribute("aria-pressed", "true")
    page.get_by_label("Chart monitor").select_option("visionflow")
    page.get_by_role("link", name="Monitors", exact=True).click()
    page.get_by_label("Find monitor").fill("vision")
    expect(page.locator(".row")).to_have_count(1)
    page.get_by_label("Check history for VisionFlow").click()
    expect(page.get_by_role("dialog")).to_contain_text("VisionFlow")
    page.keyboard.press("Escape")
    page.get_by_role("link", name="Overview").click()
    # Advance only the UI clock. The API data and fixture remain unmodified.
    page.clock.fast_forward(241000)
    expect(page.locator(".row", has_text="Demo service").locator(".badge")).to_have_text("Stale")
    expect(page.get_by_text("Resume updates")).to_be_visible()
    expect(page.locator(".row .badge.good")).to_have_count(0)
    before = len(calls)
    page.clock.fast_forward(60000)
    page.wait_for_timeout(100)
    assert before == len(calls), "Automatic requests did not stop"
    page.get_by_role("link", name="Status page").click()
    expect(page.locator(".sample", has_text="Demo service")).to_contain_text("Stale")
    assert not errors, errors
    assert all("/observe/" not in request for request in calls)
    print(width, height, "chart, filters, drawer, stale state and idle cutoff passed")
    context.close()


if __name__ == "__main__":
    origin = sys.argv[1].rstrip("/") + "/"
    assert urlparse(origin).hostname in ("localhost", "127.0.0.1")
    with sync_playwright() as p:
        chromium = p.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
        for size in [(1440, 900), (1280, 720), (390, 844)]:
            verify(chromium, origin, *size)
        chromium.close()
