<p align="center">
  <img src="extension/128.png" width="76" alt="">
</p>
<h1 align="center">AniLoad</h1>
<p align="center"><a href="README.md">Русский</a> · <strong>English</strong></p>
<p align="center">Save YouTube videos with sound as MP4 or download audio alone as M4A.</p>
<p align="center">
  <a href="https://github.com/nightidk/ALExtension/actions/workflows/ci.yml"><img src="https://github.com/nightidk/ALExtension/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI on main"></a>
  <a href="https://github.com/nightidk/ALExtension/releases/latest"><img src="https://img.shields.io/github/v/release/nightidk/ALExtension?color=d8143f&amp;label=release" alt="Latest release"></a>
</p>
<p align="center">
  <a href="https://github.com/nightidk/ALExtension/releases/latest"><strong>Download AniLoad</strong></a> ·
  <a href="#installation">Installation</a> ·
  <a href="https://github.com/nightidk/ALExtension/issues">Report an issue</a>
</p>

---

<img align="right" src="docs/popup.png" width="294" alt="AniLoad menu with MP4 and 1080p selected">

### Save a video

The extension interface is currently in Russian.

1. Open a YouTube video and find AniLoad below the title. For Shorts, open AniLoad from the browser toolbar.
2. Select a maximum resolution from 360p to 2160p, or choose **Только звук** (audio only).
3. Click **Скачать** (Download). Keep the tab open until the save dialog appears.
4. Choose a folder and file name.

AniLoad downloads available tracks and combines them in your browser without re-encoding. You can pause the player. No companion app, local server or screen recording is needed.

<img src="docs/inline.png" width="320" alt="Download button below the video title on a test page">

<br clear="all">

## Installation

Choose the ZIP for your browser from the [latest release](https://github.com/nightidk/ALExtension/releases/latest). Each release includes a `SHA256SUMS` file for verifying the downloads.

| Browser | ZIP file | Extensions page |
| --- | --- | --- |
| Vivaldi | `AniLoad-<version>.zip` | `vivaldi://extensions` |
| Chrome | `AniLoad-<version>.zip` | `chrome://extensions` |
| Edge | `AniLoad-<version>.zip` | `edge://extensions` |
| Firefox | `AniLoad-<version>-Firefox.zip` | `about:debugging#/runtime/this-firefox` |

**Vivaldi, Chrome and Edge.** Extract the ZIP to a dedicated folder you plan to keep. Open the extensions page, enable Developer mode, click **Load unpacked** and select the folder containing `manifest.json`. To update, extract the new files into the same folder and click the reload button on the AniLoad card. Refresh any open YouTube tabs.

**Firefox 140 or later.** On the debugging page, click **Load Temporary Add-on** and select the Firefox ZIP or the `manifest.json` file at the root of the extracted folder. Repeat this step after restarting Firefox.

## Troubleshooting

- **HTTP 403.** AniLoad tries other tracks with the same resolution or audio language, then requests fresh links after delays of 2, 4, 8 and 12 seconds. The retry count appears below the button. If requests keep failing, check that YouTube and `*.googlevideo.com` use the same network connection.
- **Verification required.** Check that the video plays in the same browser profile. YouTube may withhold direct download links even when playback works.
- **No compatible tracks.** Quality depends on the available formats. AniLoad does not support live streams, DRM-protected media or videos available only through SABR.
- **Not enough disk space.** Allow space for both the temporary tracks and the finished file.

When reporting a problem, include your browser and extension versions, the selected format and the error message. Keep cookies, authorization headers and signed media URLs out of public reports.

## Data and permissions

Firefox asks for consent to transmit browsing activity and website content. To retrieve thumbnails and media tracks, AniLoad sends the selected video ID to YouTube services and uses player settings from the page. AniLoad does not send your browsing history to the developer.

The browser attaches applicable cookies to same-origin YouTube requests. Once the player has loaded the video or when refreshing links, AniLoad may also request a public version without cookies. Visitor data is used only in requests to YouTube. Media tracks come from `*.googlevideo.com` without cookies. Thumbnails come from `i.ytimg.com`.

| Permission | Purpose |
| --- | --- |
| `downloads` | Save files and open the downloads folder |
| `storage` | Remember the selected quality and track download status during the current session |
| `offscreen` | Combine media tracks in the background on Chromium browsers |

Only download content you have permission to save.

## Development

Python 3.12 is enough to build the ZIP files. You can also load the `extension` directory directly in Chromium. The build writes both ZIPs and `SHA256SUMS` to `dist/`. Since version 1.0.1, the extension files sit at the root of each ZIP. Use the archive ending in `-Firefox.zip` for submissions to addons.mozilla.org.

```sh
python package_extension.py
```

Tests require Node.js 24, Python 3.12, FFmpeg and ffprobe on your PATH. On Linux, add `--with-deps` to the Playwright installation command to install browser system dependencies.

```sh
npm ci --ignore-scripts
python -m pip install -r requirements-dev.txt
python -m playwright install chromium
npm test
```

The tests use a local page and generated media tracks. Screenshots go to `test-results/`. Run `python tests/live.py bunny 360` separately to test against YouTube in a temporary browser profile.

### Dependencies

AniLoad bundles [Mediabunny 1.66.8](https://www.npmjs.com/package/mediabunny/v/1.66.8) under the [Mozilla Public License 2.0](extension/mediabunny-LICENSE.txt). CI compares the bundled library and license with the npm package. The player profiles were checked against the [yt-dlp source code](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/youtube/_base.py).

## License

© 2026 nightidk. AniLoad is licensed under the [Mozilla Public License 2.0](LICENSE) (`MPL-2.0`). The source code for each published version is available under its [release tag](https://github.com/nightidk/ALExtension/tags).
