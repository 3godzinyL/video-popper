<div align="center">

<img src="docs/banner.svg" alt="Video Popper — pop out any video into picture-in-picture" width="100%">

[![version](https://img.shields.io/badge/version-1.0.0-3b82f6)](CHANGELOG.md)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-22c55e)](manifest.json)
[![browsers](https://img.shields.io/badge/Chrome%20%7C%20Brave%20%7C%20Edge%20%7C%20Opera%20%7C%20Vivaldi%20%7C%20Firefox%20153%2B-1f2937)](#installation)
[![tests](https://img.shields.io/badge/tests-81%20unit%20%2B%2021%20browser-22c55e)](#tests-and-quality)
[![MIT license](https://img.shields.io/badge/license-MIT-f59e0b)](LICENSE)

**Video Popper** · [ Polski („Wyciągnij wideo”) ](README.md) · **English**

</div>

A small, discreet **picture-in-picture button** right on top of videos. One click
opens the browser's native PiP window, a second click closes it. No telemetry,
no data collection, no remote code — one codebase for Chromium browsers
and Firefox.

![Pop out video button on a video](docs/screenshots/button-on-video.png)

## Features

- 🎯 **Button on the video** — in a corner of the video (4 positions, top-right by default), rendered in an open Shadow DOM: page styles cannot break the button, the button cannot break the page.
- 🖼️ **Native PiP only** — exclusively `requestPictureInPicture()` / `exitPictureInPicture()`; no workarounds, never removes `disablepictureinpicture`, no synthetic events.
- 🔁 **Second click closes PiP** — the label switches to "Close PiP" while the window is active.
- 🧠 **Deterministic video choice** — with multiple videos the same, computable candidate always wins (playing + size + visibility), never "the first DOM element". Clicking the button on a specific video always targets that video.
- ⚡ **SPA & dynamic DOM** — YouTube and alike: navigating to the next video without a reload keeps the button alive (MutationObserver + media events + ResizeObserver, created once).
- 🧩 **Shadow DOM** — videos in open shadow roots, including nested ones.
- 🖥️ **Iframes** — every frame (cross-origin too) gets its own controller; Permissions Policy restrictions are respected with a readable message.
- ⛶ **Fullscreen, scroll, resize, visualViewport** — the button follows the video, fullscreen included.
- ⚙️ **Settings** — global switch, position, disabled-domain list; stored locally in `storage.local`.
- 🌍 **PL / EN** — full translations, Polish as the default locale.
- ♿ **Accessible** — a real `<button>`: keyboard (Enter/Space) and touch support.

## Installation

### Chromium — Chrome, Brave, Edge, Opera, Vivaldi

1. Download `video-popper-chromium-1.0.0.zip` from [Releases](../../releases) and unzip (or clone this repository).
2. Open `chrome://extensions` (Brave: `brave://extensions`, Edge: `edge://extensions`).
3. Enable **Developer mode** → **Load unpacked** → select the folder containing `manifest.json`.
4. Done — open any page with a video.

Local files (`file:///*.mp4`): enable "Allow access to file URLs" in the extension details.

### Firefox 153+

1. Download `video-popper-firefox-1.0.0.zip` from [Releases](../../releases) and unzip.
2. Open `about:debugging#/runtime/this-firefox`.
3. **Load Temporary Add-on…** → select `manifest.json`.

A temporary add-on works until Firefox closes; permanent installation requires AMO signing (see "Publishing").

## Settings

**Extension options** (add-ons list → Options; Firefox: `about:addons` → Preferences):

| Setting | Description |
|---|---|
| Show the button on videos | Global overlay switch |
| Button position | Top right (default), top left, bottom right, bottom left |
| Domains without the button | One per line, e.g. `example.com` (covers subdomains); the toolbar icon still works there |

Preferences are stored locally (`storage.local`) and apply to open tabs immediately.

## Shortcut and toolbar icon

Default shortcut: **Alt+Shift+P** (change in `chrome://extensions/shortcuts`; Firefox: `about:addons` → Manage Shortcuts). The toolbar icon and the shortcut toggle PiP for the "best" video on the page. ⚠️ **The most reliable path is the button directly on the video** — see Limitations, point 1.

## How it works

No bundler — plain JS files loaded in order by the manifest. Each module has one responsibility: `background.js` (defaults, icon/shortcut coordination, deterministic frame election), `shared/settings.js` (settings normalization and domain matching), `content/bootstrap.js` (entry point, double-init guard), `content/video-discovery.js` (video discovery incl. open Shadow DOM + deterministic candidate scoring), `content/pip-controller.js` (native PiP operations + error mapping), `content/overlay-ui.js` (button & toast in an open Shadow DOM, positioning, fullscreen/visualViewport), `content/frame-coordinator.js` (report/invoke protocol between frames and background), plus `options/`, `_locales/`, `icons/`.

Candidate scoring is a pure, fully unit-tested integer function: playing +400, readyState 4/3/2 +60/+40/+20, viewport visibility up to +300, size up to +250 (saturating at 720p), paused +40, ended −150, offscreen −100, thumbnail −200, current PiP element +5000, last chosen +150, `disablePictureInPicture` −10000 with `eligible=false` (never bypassed), hidden elements disqualified. Ties break deterministically: score → playing → larger area → lower DOM index.

## Permissions

| Permission | Why |
|---|---|
| `storage` | Saving user preferences in `storage.local`. |

These are **all** permissions. We deliberately do not use `tabs`, `webRequest`, `cookies`, `history`, `downloads`, `activeTab`, `scripting` or `host_permissions`. The `content_scripts.matches` declaration (`http://*/*`, `https://*/*`, `file://*/*`) is required to show the button on videos at all — without access to history, tabs or the network. `data_collection_permissions` = `none`.

## Screenshots

| | |
|---|---|
| ![PiP active](docs/screenshots/pip-active.png) | ![Shadow DOM](docs/screenshots/shadow-dom.png) |
| Native PiP opened with one click | Video in nested open Shadow DOM |
| ![Fullscreen](docs/screenshots/fullscreen.png) | ![PiP blocked](docs/screenshots/blocked-message.png) |
| Button visible in fullscreen | Site blocks PiP = readable message, not a bypass |

## Tests and quality

Honest results — every PASS below was **actually executed**; cases not run are marked NOT RUN in [`tests/manual-test-matrix.md`](tests/manual-test-matrix.md).

| Layer | Result | Environment |
|---|---|---|
| Unit tests (`node --test`) | **81/81 PASS** | Node.js 20 |
| Browser tests (`scripts/browser-smoke-test.js`) | **21/21 PASS** | Chrome for Testing 159, headless "new", trusted clicks, offline fixtures |
| Manifest/icons/locales validation | **PASS** (64 checks) | `scripts/validate-manifest.js` |
| ZIP package from `dist/` loaded into the browser | **PASS** | SW starts, PL button works, PiP opens, 0 console errors |
| YouTube / Twitch / Vimeo / Netflix / Firefox / Safari | **NOT RUN** | no UI browser, accounts or Firefox in the environment — manual instructions in the matrix |

Verified in a real browser, among others: opening and closing native PiP, PL and EN labels, deterministic video choice, hidden videos skipped, nested Shadow DOM, same- and cross-origin iframes, readable message for `disablepictureinpicture` (flag untouched), live-applied settings, SPA and fullscreen survival, **0 console errors**. Raw results: [`tests/browser-test-results.json`](tests/browser-test-results.json).

```bash
node --test tests/unit/             # unit tests (81)
node scripts/validate-manifest.js   # package validation
node scripts/generate-icons.js      # regenerate PNG icons
node scripts/build.js               # ZIP packages → dist/
npm install                         # dev only: puppeteer-core
node scripts/browser-smoke-test.js  # smoke tests in headless Chrome (21)
```

## Limitations

An honest list — no promises without coverage:

1. **Firefox: user activation for the toolbar icon/shortcut.** Firefox does not guarantee passing user activation from an extension action click to the content script. If `requestPictureInPicture()` is rejected (`NotAllowedError`), the extension shows "The browser blocked the PiP window. Click the button directly on the video." and **attempts no workarounds** (no synthetic `dispatchEvent`). The reliable path remains the on-video button, where the click is a real user gesture. Classic `HTMLVideoElement.requestPictureInPicture()` is not the same as `Document Picture-in-Picture.requestWindow()` — we use only the former.
2. **Closed Shadow DOM** (`mode: "closed"`) is unreachable for content scripts; we do not monkey-patch `attachShadow`.
3. **DRM / site restrictions** — if a page sets `disablepictureinpicture` or the browser refuses (DRM, Permissions Policy), we show a readable message. We never remove the flag or bypass DRM.
4. **Permissions Policy in iframes** — PiP in a cross-origin frame requires `allow="picture-in-picture"`; the browser decides, we respect it.
5. **Automatic PiP via MediaSession — deliberately not implemented.** Taking over `setActionHandler('enterpictureinpicture')` would override page handlers (breaking e.g. YouTube), so we do not force it. Automatic PiP can be enabled in the browser's own settings.
6. **System pages** (`chrome://`, stores, PDF viewer) — content scripts cannot run there; the icon shows a brief "–" badge.
7. **`file://` files** — require manually enabling "Allow access to file URLs".
8. **A `<video>` as the fullscreen element** — the overlay uses the popover top-layer mode; in older browsers the button may be invisible there (icon/shortcut still work).

## Safari

Safari requires the official conversion process on macOS with Xcode — **it has not been performed here (no such environment) and we do not pretend otherwise.** Source: `dist/video-popper-safari-source-1.0.0.zip`.

```bash
xcrun safari-web-extension-converter video-popper-safari-source-1.0.0 \
  --app-name "Wyciągnij wideo" --bundle-identifier pl.wyciagnij.wideo --macos-only
```

Then Build & Run in Xcode, test in Safari (Settings → Advanced → Show Develop menu → "Allow Unsigned Extensions"), distribute via the App Store.

## Publishing in stores

<details>
<summary><b>Chrome Web Store</b></summary>

1. Chrome Web Store developer account (one-time fee).
2. `node scripts/build.js` → `dist/video-popper-chromium-<version>.zip`.
3. [Developer Dashboard](https://chrome.google.com/webstore/devconsole) → New item → upload ZIP.
4. Store listing: PL/EN name and description (from `_locales`), category "Productivity", 128×128 icon, screenshots (`docs/screenshots/`), privacy policy link (`PRIVACY.md`).
5. Permission justifications: `storage` — saving preferences; content scripts — the button on video pages. No data collection.
6. Submit for review.

</details>

<details>
<summary><b>AMO (Firefox)</b></summary>

1. Account on [addons.mozilla.org](https://addons.mozilla.org).
2. `node scripts/build.js` → `dist/video-popper-firefox-<version>.zip`.
3. Developer Hub → "Submit a New Add-on" → ZIP → distribution channel.
4. PL/EN description, privacy policy (`PRIVACY.md`), reviewer notes: `data_collection_permissions: none`, no remote code, only `storage` permission, `strict_min_version: 153.0`.
5. **gecko.id**: the manifest uses `wyciagnij-wideo@wyciagnij.pl` — change it to an ID in your own domain before the first publication and never change it afterwards.

</details>

<details>
<summary><b>Edge Add-ons</b></summary>

1. [Microsoft Partner Center](https://partner.microsoft.com/dashboard/microsoftedge) account.
2. Same ZIP as for Chrome: `dist/video-popper-chromium-<version>.zip`.
3. New extension → ZIP → PL/EN description, icons, screenshots, privacy policy.
4. Review usually takes a few business days.

</details>

## Privacy

The extension does not collect, store or transmit any data. The only write is your settings in local `storage.local`. No network, no telemetry, no remote code. Full policy: **[PRIVACY.md](PRIVACY.md)** (PL/EN).

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Project rules: no bundler or frameworks, no remote code, no bypassing browser or site restrictions, tests reported honestly (PASS/FAIL/NOT RUN).

## License

[MIT](LICENSE) — use, fork, publish.

<div align="center">
<sub>Wyciągnij wideo · default locale PL · <a href="README.md">Polska wersja</a></sub>
</div>
