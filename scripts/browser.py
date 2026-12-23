"""Opt-in browser drill. Operates only on the native demo preset."""

import os
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

url = "http://127.0.0.1:" + os.getenv("PULSE_PORT", "8013")
out = Path(".run")
out.mkdir(exist_ok=True)


def mode(value):
    subprocess.run([".venv/bin/python", "-m", "pulseops.fixture", value], check=True)


with sync_playwright() as p:
    binary = os.getenv("CHROMIUM_BIN")
    browser = p.chromium.launch(executable_path=binary)
    page = browser.new_page(viewport={"width": 1400, "height": 970})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    demo = page.locator(".row", has_text="Demo service")
    expect(demo.locator(".badge")).to_have_text("Healthy", timeout=15000)
    page.evaluate("document.fonts.ready")
    page.screenshot(path=out / "dashboard.png", full_page=True)
    print("Desktop rendered", flush=True)
    if page.locator(".point").count() > 1:
        page.locator(".point.latest").focus()
        page.keyboard.press("ArrowLeft")
        expect(page.locator(".point:focus")).to_have_count(1)
        expect(page.locator(".point.latest:focus")).to_have_count(0)
    page.get_by_label("Chart monitor").select_option("visionflow")
    if page.locator(".row", has_text="VisionFlow").locator(".ratio").inner_text() == "No data":
        expect(page.locator(".chart")).to_contain_text("No response times yet")
    else:
        expect(page.locator(".chart .point.latest")).to_be_visible()
    page.get_by_label("Chart monitor").select_option("demo")
    page.get_by_label("Settings for Demo service").click()
    page.get_by_text("Save changes").click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.get_by_label("Pause Demo service").click()
    page.get_by_label("Resume Demo service").click()
    expect(demo.locator(".badge")).to_have_text("Healthy", timeout=15000)
    page.get_by_label("Check history for Demo service").click()
    expect(page.get_by_role("dialog")).to_contain_text("200 Ok")
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 390, "height": 844})
    page.screenshot(path=out / "mobile.png", full_page=True)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    page.set_viewport_size({"width": 1400, "height": 970})
    try:
        mode("503")
        expect(demo.locator(".badge")).to_have_text("Down", timeout=30000)
        page.screenshot(path=out / "failure.png", full_page=True)
        page.locator(".incident", has_text="Demo service").first.click()
        expect(page.get_by_role("dialog")).to_contain_text("Opened")
        print("Failure visible; incident detail opened", flush=True)
    finally:
        mode("healthy")
    expect(page.get_by_role("dialog")).to_contain_text("Recovery signal", timeout=25000)
    expect(page.get_by_role("dialog")).to_contain_text("Resolved", timeout=25000)
    expect(demo.locator(".badge")).to_have_text("Healthy", timeout=10000)
    expect(page.locator(".incident", has_text="Demo service").first).to_contain_text("Resolved")
    page.screenshot(path=out / "detail.png", full_page=True)
    page.keyboard.press("Escape")
    page.screenshot(path=out / "recovered.png", full_page=True)
    page.get_by_text("View all").click()
    page.get_by_label("Filter incidents").select_option("demo")
    expect(page.locator(".incident", has_text="Demo service").first).to_contain_text("Resolved")
    page.get_by_text("Status page").click()
    expect(page.locator("main")).to_contain_text("Healthy")
    expect(page.locator(".controls")).to_have_count(0)
    print("Recovery, filters and read-only status passed. Browser errors:", errors)
    assert not errors
    browser.close()
