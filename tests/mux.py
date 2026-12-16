"""Use generated tracks and a disposable Chromium profile to test browser-only muxing."""
import base64
import json
import os
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ext = Path(__file__).resolve().parents[1] / "extension"
with tempfile.TemporaryDirectory() as temp, sync_playwright() as p:
    directory = Path(temp)
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=640x360:d=1",
                    "-f", "lavfi", "-i", "sine=d=1", "-map", "0:v", directory / "video.mp4",
                    "-map", "1:a", directory / "audio.m4a"], check=True)
    data = {f.stem: base64.b64encode(f.read_bytes()).decode() for f in directory.iterdir()}
    ctx = p.chromium.launch_persistent_context(
        "", executable_path=os.getenv("ANILOAD_CHROME") or p.chromium.executable_path, headless=True,
        args=[f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    ctx.browser.new_browser_cdp_session().send("Browser.setDownloadBehavior", {
        "behavior": "allow", "downloadPath": temp})
    worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    tab = ctx.pages[0]
    tab.goto("chrome-extension://fcafepcoemddoahmogcgjabohdfbgbin/mux.html")
    for mode in ["mp4", "m4a", "invalid", "audio403", "video403"]:
        result = tab.evaluate("""async ([data, mode]) => {
          if (mode === "m4a") delete data.video;
          const bytes = Object.fromEntries(Object.entries(data).map(([k,v])=>[k, Uint8Array.fromBase64(v)]));
          const calls = [];
          window.fetch = async (url, opts) => {
            if (opts.credentials !== 'omit') throw Error("Unexpected request credentials");
            const type = new URL(url).searchParams.get("type");
            calls.push(type);
            if (mode === type + "403" && !url.includes("&alt")) return new Response(null, {status:403});
            const data = bytes[type];
            const range = "0-" + (data.length-1);
            if (opts.headers.Range !== "bytes=" + range) return new Response(null, {status:403});
            return new Response(data, {status:206, headers:{"Content-Range":"bytes "+range+"/"+data.length}});
          };
          const domain = mode === "invalid" ? "googlevideo.com.example.org" : "test.googlevideo.com";
          const tracks = Object.fromEntries(Object.entries(bytes).map(([k,v]) =>
            [k, {url:"https://"+domain+"/videoplayback?type="+k, length:v.length}]));
          for (const track of Object.values(tracks)) {
            track.alternatives = [{...track, url:track.url+"&alt"}];
          }
          const result = await muxTracks("abcdefghijk", tracks, () => {});
          return {...result, calls};
        }""", [data, mode])
        if mode == "invalid":
            assert result.get("error")
            continue
        assert result.get("url"), result
        if mode.endswith("403"):
            assert result["calls"].count("audio") == (2 if mode == "audio403" else 1)
            assert result["calls"].count("video") == (2 if mode == "video403" else 1)
        suffix = "m4a" if mode == "m4a" else "mp4"
        filename = worker.evaluate("url => save(url, 'AniLoad/test.'+" + json.dumps(suffix) + ")", result["url"])
        probe = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                                         "stream=codec_type", "-of", "json", directory / filename])
        expected = ["video", "audio"] if suffix == "mp4" else ["audio"]
        assert [s["codec_type"] for s in json.loads(probe)["streams"]] == expected
        tab.evaluate("releaseFile('abcdefghijk')")
    checks = tab.evaluate("""async () => {
      const length = 4*1024*1024 + 7;
      const calls = [];
      window.fetch = async (url, {headers}) => {
        calls.push(headers.Range);
        const [start, end] = headers.Range.slice(6).split("-").map(Number);
        if (calls.length === 2) return new Response(null, {status:503});
        return new Response(new Uint8Array(end-start+1), {
          status:206, headers:{"Content-Range":"bytes "+start+"-"+end+"/"+length}
        });
      };
      let total = 0;
      const ctrl = new AbortController();
      const input = await mediaInput({url:"https://cdn.googlevideo.com/videoplayback",length},
        size => total += size, ctrl.signal);
      input.dispose();
      const errors = [];
      for (const status of [206, 403]) {
        let count = 0;
        window.fetch = async () => {
          count++;
          return new Response(new Uint8Array(7), {status, headers:{"Content-Range":"bytes 1-7/8"}});
        };
        try { await fetchPart("test", 0, 6, 8, ctrl.signal); }
        catch(error) { errors.push([error.message, count]); }
      }
      return {total, calls, errors};
    }""")
    assert checks == {"total": 4194311, "calls": ["bytes=0-4194303","bytes=4194304-4194310","bytes=4194304-4194310"],
                      "errors": [["range", 1], ["HTTP 403", 1]]}, checks
    ctx.close()
print("MP4, M4A, download, host validation OK")
