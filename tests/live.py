"""Optional live test: python tests/live.py [bunny|sintel|anonymous-m] [360|720|1080]."""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import TimeoutError as BrowserTimeout, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / "extension"
film = sys.argv[1] if len(sys.argv) > 1 else "bunny"
quality = sys.argv[2] if len(sys.argv) > 2 else "360"
video_id = {"bunny": "aqz-KE-bpKQ", "sintel": "eRsGyueVLvQ", "anonymous-m": "yiqEEL7ac6M"}[film]
assert quality in ("360", "720", "1080")


def popup():
    with context.expect_page() as created:
        worker.evaluate("() => chrome.tabs.create({url:chrome.runtime.getURL('popup.html'),active:false})")
    page = created.value
    page.set_viewport_size({"width": 380, "height": 580})
    page.locator("#channel").wait_for(timeout=10000)
    return page


with tempfile.TemporaryDirectory() as folder, sync_playwright() as browser:
    context = browser.chromium.launch_persistent_context(
        "", executable_path=os.getenv("ANILOAD_CHROME") or browser.chromium.executable_path,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"], headless=True)
    try:
        context.browser.new_browser_cdp_session().send("Browser.setDownloadBehavior", {
            "behavior": "allow", "downloadPath": folder})
        tab = context.pages[0]
        tab.goto(f"https://www.youtube.com/watch?v={video_id}", wait_until="domcontentloaded")
        tab.locator("#aniload").wait_for(timeout=15000)
        try:
            tab.locator("tp-yt-paper-dialog button").filter(
                has_text=re.compile("Отклонить все|Reject all|Alles weigeren", re.I)
            ).first.click(timeout=4500)
            tab.wait_for_load_state("domcontentloaded")
        except BrowserTimeout:
            pass
        if tab.evaluate("window.ytInitialPlayerResponse?.playabilityStatus?.status") == "LOGIN_REQUIRED":
            raise SystemExit("YouTube requires login in the clean test profile")
        duration = tab.evaluate("Number(window.ytInitialPlayerResponse?.videoDetails?.lengthSeconds)")
        worker = next(w for w in context.service_workers if w.url.startswith("chrome-extension://"))
        page = popup()
        page.locator("select").select_option(quality)
        start = time.monotonic()
        page.locator("#download").click()
        page.locator("#note[data-state]").wait_for(state="attached", timeout=10000)
        page.close()
        page = popup()
        status = page.locator("#note[data-state=done], #note[data-state=error]")
        status.wait_for(timeout=240000)
        if status.get_attribute("data-state") != "done":
            raise SystemExit(status.inner_text())
        elapsed = round(time.monotonic() - start, 2)
        file, = [p for p in Path(folder).rglob("*") if p.is_file()]
        probe = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
            "stream=codec_type,codec_name,start_time,duration,width,height:format=duration",
            "-of", "json", file])
        info = json.loads(probe)
        tracks = {s["codec_type"]: s for s in info["streams"]}
        assert set(tracks) == {"video", "audio"}
        assert abs(float(tracks["video"]["duration"]) - float(tracks["audio"]["duration"])) < 0.5
        assert abs(float(info["format"]["duration"]) - duration) < 2
        assert tracks["video"]["height"] <= int(quality)
        if film == "anonymous-m" and quality == "1080":
            assert (tracks["video"]["width"], tracks["video"]["height"]) == (1920, 1080)
        subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", file, "-map", "0:a", "-map", "0:v",
                        "-c", "copy", "-f", "null", "-"], check=True)
        report = {"video": video_id, "quality": quality, "bytes": file.stat().st_size,
                  "seconds": elapsed, "chromium": context.browser.version, "probe": info}
        print(report)
        (ROOT / "test-results").mkdir(exist_ok=True)
        (ROOT / "test-results" / f"{film}-{quality}.json").write_text(json.dumps(report, indent=2))
    finally:
        context.close()
