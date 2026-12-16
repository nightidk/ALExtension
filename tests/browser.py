"""Smoke test with an unpacked extension and a local YouTube DOM fixture."""
import base64
import io
import wave
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / "extension"
OUT = ROOT / "test-results"
OUT.mkdir(exist_ok=True)
ID = "fcafepcoemddoahmogcgjabohdfbgbin"
URL = f"chrome-extension://{ID}/popup.html"


def capture(page, name):
    page.evaluate("document.fonts.ready")
    page.locator("body").screenshot(path=OUT / (name + ".png"))


def popup():
    with context.expect_page() as created:
        worker.evaluate("url => chrome.tabs.create({url, active:false})", URL)
    page = created.value
    page.set_viewport_size({"width": 380, "height": 445})
    page.wait_for_load_state()
    return page


with sync_playwright() as p:
    context = p.chromium.launch_persistent_context(
        "", executable_path=os.getenv("ANILOAD_CHROME") or p.chromium.executable_path,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"],
        headless=True, device_scale_factor=2, reduced_motion="reduce")
    context.set_default_timeout(6000)
    worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
    assert worker.url.startswith("chrome-extension://" + ID), worker.url
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["background"] == {"service_worker": "background.js"}
    assert "browser_specific_settings" not in manifest
    permissions = worker.evaluate("() => chrome.runtime.getManifest().permissions")
    assert "nativeMessaging" not in permissions and "cookies" not in permissions
    tab = context.pages[0]
    tab.set_viewport_size({"width": 680, "height": 220})
    page = popup()
    page.locator("section a").wait_for()
    capture(page, "empty")
    page.close()

    thumb = (ROOT / "tests" / "thumbnail.svg").read_text(encoding="utf-8")
    context.route("https://i.ytimg.com/**", lambda route: route.fulfill(content_type="image/svg+xml", body=thumb))
    tab.route("https://www.youtube.com/**", lambda route: route.fulfill(content_type="text/html", body="""
        <meta charset="utf-8"><style>body{background:#121212;color:white;--yt-spec-text-primary:white;
        margin:20px;font:14px Segoe UI}h1{font-size:21px}</style>
        <ytd-watch-metadata><div id="title"><h1>Последний поезд домой</h1></div>
        <div id="owner"><p id="channel-name"><a>Sora Music</a><span hidden>Sora Music</span></p></div></ytd-watch-metadata>
        <video hidden></video><script>Object.defineProperty(document.querySelector('video'),'duration',{value:222})</script>"""))
    tab.goto("https://www.youtube.com/watch?v=abcdefghijk")
    tab.locator("#aniload").wait_for()
    capture(tab, "inline")
    page = popup()
    page.get_by_text("Sora Music").wait_for()
    page.locator("#thumbnail").evaluate("img => img.decode()")
    capture(page, "popup")
    page.locator("select").focus()
    page.keyboard.press("End")
    page.keyboard.press("Enter")
    page.get_by_text("Только звук", exact=True).wait_for()
    capture(page, "audio")
    page.close()
    page = popup()
    page.get_by_text("Только звук", exact=True).wait_for()
    page.locator("select").select_option("720")
    assert page.locator("#quality").inner_text() == "720p"
    page.close()
    tab.evaluate("history.pushState({}, '', '/'); document.dispatchEvent(new Event('yt-navigate-finish'))")
    tab.locator("#aniload").wait_for(state="detached")
    tab.evaluate("history.pushState({}, '', '/watch?v=abcdefghijk'); document.dispatchEvent(new Event('yt-navigate-finish'))")
    tab.locator("#aniload").wait_for()
    seen = []
    context.add_cookies([dict(name="fixture_only", value="yes", url="https://www.youtube.com/", httpOnly=True)])
    def player(route):
        seen.append(route.request.header_value("cookie") == "fixture_only=yes")
        route.fulfill(json={"playabilityStatus":{"status":"LOGIN_REQUIRED"}})
    tab.route("https://www.youtube.com/youtubei/**", player)
    page = popup()
    page.locator("#download").click()
    page.get_by_text("Повторить").wait_for()
    assert seen == [True, True], seen
    worker.evaluate("() => {for(const p of viewers.keys()) p.disconnect()}")
    page.wait_for_timeout(150)
    page.locator("#download").click()
    page.get_by_text("Повторить").wait_for()
    assert seen == [True] * 4, seen
    assert page.locator("#record").count() == 0
    assert "подтверждения" in page.locator("#note").inner_text()
    capture(page, "error")
    # Real media metadata is visible to both the page and the isolated content script.
    wav = io.BytesIO()
    with wave.open(wav, 'wb') as stream:
        stream.setparams((1, 2, 8000, 0, "NONE", "NONE"))
        stream.writeframes(bytes(16000))
    tab.evaluate("""src => new Promise((resolve, reject) => {
      const wrapper = document.createElement('div');
      wrapper.id = 'movie_player';
      const video = document.createElement('video');
      video.className = 'html5-main-video';
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(Error('media fixture'));
      document.body.append(wrapper);
      wrapper.append(video);
      video.src = src;
    })""", "data:audio/wav;base64," + base64.b64encode(wav.getvalue()).decode())
    page.locator("#download").click()
    page.get_by_text("Автоповтор 1 из 4 через 2 с.").wait_for()
    assert page.locator("#download").is_disabled()
    capture(page, "retry")
    page.get_by_text("Автоповтор 2 из 4 через 4 с.").wait_for()
    assert seen == [True] * 8, seen
    tab.evaluate("history.pushState({}, '', '/watch?v=new_video01'); document.dispatchEvent(new Event('yt-navigate-finish'))")
    page.get_by_text("Повторить").wait_for()
    assert seen == [True] * 8
    assert page.locator("#download").is_enabled()
    context.close()
