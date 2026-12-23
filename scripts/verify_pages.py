"""Smoke test with disposable Chromium contexts and the real published resources."""

import os
import sys
from urllib.parse import urljoin

from playwright.sync_api import expect, sync_playwright


def verify(browser, url, revision, width):
    context = browser.new_context(
        viewport={"width": width, "height": 900}, is_mobile=width < 600, has_touch=width < 600
    )
    page = context.new_page()
    errors = []
    requests = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: requests.append(r.url))
    page.on("response", lambda r: errors.append(str(r.status)) if r.status >= 400 else None)
    with page.expect_response(urljoin(url, "health.json")) as marker:
        response = page.goto(url, wait_until="domcontentloaded")
    assert response.status == 200 and response.url == url
    if url.startswith("https:"):
        assert response.security_details()["protocol"].startswith("TLS")
    assert marker.value.status == 200 and marker.value.json() == {
        "service": "pulseops",
        "edition": "browser",
        "revision": revision,
    }
    site = page.locator(".row", has_text="PulseOps")
    expect(site.locator(".badge")).to_have_text("Healthy")
    expect(site.locator(".ratio small")).to_be_visible()
    expect(site.locator(".ratio")).to_contain_text("1 / 1 checks")
    print(width, site.inner_text(), flush=True)
    demo = page.locator(".row", has_text="Outage drill")
    page.get_by_role("button", name="Run simulation").click()
    for state in ["Healthy", "Failing", "Down", "Recovering", "Healthy"]:
        expect(demo.locator(".badge")).to_have_text(state)
    expect(demo.locator(".ratio")).to_contain_text("3 / 7 checks")
    expect(page.locator(".incident")).to_have_count(1)
    expect(page.locator(".incident")).to_contain_text("Resolved")
    expect(site.locator(".badge")).to_have_text("Healthy")
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if os.getenv("CAPTURE"):
        page.screenshot(path=f".run/dashboard-{width}.png", full_page=True)
    page.locator(".incident").click()
    expect(page.get_by_role("dialog").locator("li b")).to_have_text(
        ["First failure", "Opened", "Recovery signal", "Resolved"]
    )
    page.keyboard.press("Escape")
    page.get_by_role("link", name="View all").click()
    expect(page.locator(".incident")).to_have_count(1)
    page.get_by_role("link", name="Status page").click()
    expect(page.locator("h1")).to_have_text("Service status")
    expect(page.locator(".sample")).to_have_count(4)
    page.get_by_role("link", name="Dashboard").click()
    expect(page.locator("h1")).to_have_text("Service overview")
    for name in ("VisionFlow", "ResolveAI"):
        row = page.locator(".row", has_text=name)
        if row.get_by_text("Check", exact=True).count():
            row.get_by_text("Check", exact=True).click()
            expect(row.locator(".badge")).to_have_text("Healthy", timeout=8500)
            print(name, row.inner_text(), flush=True)
        else:
            expect(row.locator(".badge")).to_have_text("Unconfigured")
    assert not errors, errors
    assert all(r.startswith((url, "https://cyash24f3.github.io/")) for r in requests)
    print(width, "OK", len(requests), "requests. One incident opened and resolved.")
    context.close()


def main(url, revision):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
        for width in (1400, 375):
            verify(browser, url, revision, width)
        browser.close()


if __name__ == "__main__":
    main(*sys.argv[1:])
