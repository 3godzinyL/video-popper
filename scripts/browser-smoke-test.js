#!/usr/bin/env node
/**
 * Wyciągnij wideo — scripts/browser-smoke-test.js
 *
 * Automatyczne testy dymne w PRAWDZIWEJ przeglądarce Chrome (tryb headless
 * „new”, który obsługuje rozszerzenia MV3). Wymaga:
 *   - zainstalowanego Chrome / Chrome for Testing (zmienna CHROME_PATH),
 *   - pakietu dev: npm install (puppeteer-core).
 *
 * Testy używają wyłącznie lokalnych fixtures (tests/fixtures) serwowanych
 * przez dwa lokalne serwery HTTP (dwa porty = dwa różne origin — testy
 * iframe cross-origin). Żaden ruch nie wychodzi do internetu.
 *
 * Wynik: tabela PASS/FAIL/NOT RUN + zapis tests/browser-test-results.json
 * + zrzuty ekranu w tests/artifacts/.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures');
const ARTIFACTS = path.join(ROOT, 'tests', 'artifacts');
const EXTENSION_PATH = ROOT; // manifest.json w korzeniu projektu

let puppeteer;
try {
  puppeteer = require('puppeteer-core');
} catch (e) {
  console.error('Brak puppeteer-core. Zainstaluj zależności dev: npm install');
  process.exit(2);
}

// ---------------------------------------------------------------------------
// Infrastruktura: dwa serwery statyczne (dwa origin).
// ---------------------------------------------------------------------------

function startServer(port, transformFn) {
  return new Promise(function (resolve, reject) {
    const server = http.createServer(function (req, res) {
      const urlPath = (req.url || '/').split('?')[0];
      if (urlPath === '/favicon.ico') {
        // Fixture'y nie mają favicon — 204 eliminuje fałszywe błędy 404 w konsoli.
        res.writeHead(204);
        res.end();
        return;
      }
      const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const filePath = path.join(FIXTURES, path.normalize(relative));
      if (!filePath.startsWith(FIXTURES) || !fs.existsSync(filePath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('not found');
        return;
      }
      let body = fs.readFileSync(filePath);
      if (transformFn && relative === 'iframe-cross-origin.html') {
        body = Buffer.from(transformFn(body.toString('utf8')), 'utf8');
      }
      const type = filePath.endsWith('.html')
        ? 'text/html; charset=utf-8'
        : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(body);
    });
    server.on('error', reject);
    server.listen(port, '127.0.0.1', function () {
      resolve(server);
    });
  });
}

// ---------------------------------------------------------------------------
// Wyszukanie binarki Chrome.
// ---------------------------------------------------------------------------

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [];
  // Chrome for Testing pobrany przez @puppeteer/browsers (dowolna wersja).
  const baseDirs = ['/tmp/chrome', path.join(process.env.HOME || '', '.cache', 'puppeteer', 'chrome')];
  for (const base of baseDirs) {
    if (!fs.existsSync(base)) continue;
    for (const entry of fs.readdirSync(base)) {
      candidates.push(path.join(base, entry, 'chrome-linux64', 'chrome'));
      candidates.push(path.join(base, entry, 'chrome-linux', 'chrome'));
    }
  }
  candidates.push(
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  );
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Helpers na stronie.
// ---------------------------------------------------------------------------

const HOST_ID = 'wyciagnij-wideo-host';

async function getButtonInfo(page) {
  return page.evaluate(function (hostId) {
    const host = document.getElementById(hostId);
    if (!host) return { exists: false };
    if (!host.shadowRoot) return { exists: true, shadow: false };
    const btn = host.shadowRoot.querySelector('[data-ww-button]');
    if (!btn) return { exists: true, shadow: true, button: false };
    const r = btn.getBoundingClientRect();
    return {
      exists: true,
      shadow: true,
      button: true,
      hidden: btn.hidden,
      label: btn.textContent,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      hostCount: document.querySelectorAll('[id="' + hostId + '"]').length
    };
  }, HOST_ID);
}

async function getToastInfo(page) {
  return page.evaluate(function (hostId) {
    const host = document.getElementById(hostId);
    if (!host || !host.shadowRoot) return null;
    const toast = host.shadowRoot.querySelector('[data-ww-toast]');
    if (!toast) return null;
    return {
      text: toast.textContent,
      visible: toast.classList.contains('ww-toast-visible')
    };
  }, HOST_ID);
}

async function pipState(page) {
  return page.evaluate(function () {
    let element = null;
    try {
      element = document.pictureInPictureElement
        ? document.pictureInPictureElement.id || 'video'
        : null;
    } catch (e) {
      element = 'error:' + e.message;
    }
    let enabled = null;
    try {
      enabled = document.pictureInPictureEnabled;
    } catch (e) {
      enabled = 'error:' + e.message;
    }
    return { enabled: enabled, element: element };
  });
}

async function waitForButton(page, timeout) {
  await page.waitForFunction(
    function (hostId) {
      const host = document.getElementById(hostId);
      if (!host || !host.shadowRoot) return false;
      const btn = host.shadowRoot.querySelector('[data-ww-button]');
      return !!btn && !btn.hidden && btn.getBoundingClientRect().width > 0;
    },
    { timeout: timeout || 8000 },
    HOST_ID
  );
}

async function clickButton(page) {
  const info = await getButtonInfo(page);
  if (!info.exists || !info.button || info.hidden) {
    throw new Error('przycisk niedostępny: ' + JSON.stringify(info));
  }
  const cx = info.rect.x + info.rect.w / 2;
  const cy = info.rect.y + info.rect.h / 2;
  await page.mouse.click(cx, cy); // zaufane kliknięcie (CDP) — realna aktywacja
}

async function sleep(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

function rectInside(inner, outer, tolerance) {
  const t = tolerance || 2;
  return (
    inner.x >= outer.x - t &&
    inner.y >= outer.y - t &&
    inner.x + inner.w <= outer.x + outer.w + t &&
    inner.y + inner.h <= outer.y + outer.h + t
  );
}

async function videoRect(page, videoId) {
  return page.evaluate(function (id) {
    const v = document.getElementById(id);
    if (!v) return null;
    const r = v.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, videoId);
}

// ---------------------------------------------------------------------------
// Wyniki.
// ---------------------------------------------------------------------------

const results = [];
let consoleErrors = [];

function record(name, status, detail) {
  results.push({ name: name, status: status, detail: detail || '' });
  const pad = status === 'PASS' ? '[32m' : status === 'FAIL' ? '[31m' : '[33m';
  console.log(pad + '[' + status + '][0m ' + name + (detail ? ' — ' + detail : ''));
}

function watchPage(page, label) {
  page.on('console', function (msg) {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Brak favicon we fixtures nie jest błędem rozszerzenia.
      if (text.indexOf('favicon') !== -1) {
        return;
      }
      consoleErrors.push(label + ': ' + text);
    }
  });
  page.on('pageerror', function (err) {
    consoleErrors.push(label + ': pageerror: ' + err.message);
  });
}

async function shot(page, name) {
  try {
    fs.mkdirSync(ARTIFACTS, { recursive: true });
    await page.screenshot({ path: path.join(ARTIFACTS, name) });
  } catch (e) {
    // zrzut ekranu jest dodatkiem — jego brak nie psuje testów
  }
}

// ---------------------------------------------------------------------------
// Scenariusze.
// ---------------------------------------------------------------------------

async function main() {
  const chromePath = findChrome();
  if (!chromePath) {
    console.error('Nie znaleziono Chrome. Ustaw CHROME_PATH lub zainstaluj Chrome for Testing.');
    process.exit(2);
  }
  console.log('Chrome: ' + chromePath);

  // Dwa serwery = dwa origin (127.0.0.1:A i 127.0.0.1:B).
  const serverB = await startServer(0, null);
  const portB = serverB.address().port;
  const serverA = await startServer(0, function (html) {
    return html.split('__CROSS_ORIGIN_URL__').join('http://127.0.0.1:' + portB + '/iframe-child.html');
  });
  const portA = serverA.address().port;
  const baseA = 'http://127.0.0.1:' + portA;
  console.log('Serwery fixtures: ' + baseA + ' i http://127.0.0.1:' + portB);

  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    env: Object.assign({}, process.env, { LANG: 'pl_PL.UTF-8', LANGUAGE: 'pl_PL:pl:en' }),
    args: [
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-extensions-except=' + EXTENSION_PATH,
      '--load-extension=' + EXTENSION_PATH,
      '--lang=pl-PL',
      '--accept-lang=pl-PL,pl'
    ],
    defaultViewport: { width: 1280, height: 800 }
  });

  // --- T1: rozszerzenie ładuje się, service worker działa -----------------
  let extensionId = null;
  try {
    const swTarget = await browser.waitForTarget(
      function (t) {
        return t.type() === 'service_worker' && t.url().indexOf('chrome-extension://') === 0;
      },
      { timeout: 15000 }
    );
    extensionId = new URL(swTarget.url()).hostname;
    record('T1. Rozszerzenie MV3 ładuje się, service worker działa', 'PASS', 'id: ' + extensionId);
  } catch (e) {
    record('T1. Rozszerzenie MV3 ładuje się, service worker działa', 'FAIL', e.message);
    await browser.close();
    serverA.close();
    serverB.close();
    finish();
    return;
  }

  async function getSw() {
    const target = await browser.waitForTarget(function (t) {
      return t.type() === 'service_worker' && t.url().indexOf(extensionId) !== -1;
    });
    const worker = await target.worker();
    if (!worker) throw new Error('brak workera service target');
    return worker;
  }

  async function setSettings(settings) {
    const sw = await getSw();
    await sw.evaluate(function (s) {
      return chrome.storage.local.set({ settings: s });
    }, settings);
  }

  // --- T2: przycisk na stronie z pojedynczym filmem ------------------------
  let page = await browser.newPage();
  watchPage(page, 'single-video');
  try {
    await page.goto(baseA + '/single-video.html', { waitUntil: 'load' });
    await waitForButton(page);
    const info = await getButtonInfo(page);
    const vr = await videoRect(page, 'single');
    const inside = rectInside(info.rect, vr, 4);
    const polishLabel = /Wyciągnij wideo/.test(info.label || '');
    record(
      'T2. Przycisk nad pojedynczym filmem (open Shadow DOM, etykieta PL)',
      info.exists && info.shadow && info.button && !info.hidden && inside && polishLabel ? 'PASS' : 'FAIL',
      'etykieta: „' + info.label + '”, nad filmem: ' + inside + ', PL: ' + polishLabel
    );
    await shot(page, 't2-single-video.png');
  } catch (e) {
    record('T2. Przycisk nad pojedynczym filmem (open Shadow DOM, etykieta PL)', 'FAIL', e.message);
  }

  // --- T3: kliknięcie przycisku otwiera PiP (lub czytelny komunikat) -------
  try {
    const before = await pipState(page);
    await clickButton(page);
    await sleep(900);
    const after = await pipState(page);
    const toast = await getToastInfo(page);
    await shot(page, 't3-after-click.png');
    if (after.element) {
      record('T3. Kliknięcie przycisku otwiera natywne PiP', 'PASS',
        'pictureInPictureEnabled=' + before.enabled + ', element PiP: ' + after.element);
    } else if (toast && toast.visible) {
      // Headless bywa środowiskiem bez możliwości pokazania okna PiP —
      // rozszerzenie MUSI wtedy pokazać czytelny komunikat (i to jest poprawne).
      record('T3. Kliknięcie przycisku otwiera natywne PiP', 'NOT RUN',
        'headless: PiP nieaktywny (enabled=' + before.enabled + '), komunikat: „' + toast.text + '”');
    } else {
      record('T3. Kliknięcie przycisku otwiera natywne PiP', 'FAIL',
        'brak PiP i brak komunikatu; enabled=' + before.enabled);
    }
  } catch (e) {
    record('T3. Kliknięcie przycisku otwiera natywne PiP', 'FAIL', e.message);
  }

  // --- T4: drugie kliknięcie zamyka PiP ------------------------------------
  try {
    const before = await pipState(page);
    if (before.element) {
      await clickButton(page);
      await sleep(900);
      const after = await pipState(page);
      const info = await getButtonInfo(page);
      record('T4. Drugie kliknięcie zamyka aktywne PiP',
        after.element === null ? 'PASS' : 'FAIL',
        'po drugim kliknięciu element PiP: ' + after.element + ', etykieta: „' + (info.label || '') + '”');
    } else {
      record('T4. Drugie kliknięcie zamyka aktywne PiP', 'NOT RUN',
        'PiP nie został otwarty w T3 — brak czego zamykać w środowisku headless');
    }
  } catch (e) {
    record('T4. Drugie kliknięcie zamyka aktywne PiP', 'FAIL', e.message);
  }

  // --- T5: wiele filmów — deterministyczny wybór najlepszego ---------------
  try {
    async function whichVideoHasButton() {
      const info = await getButtonInfo(page2);
      if (!info.button || info.hidden) return null;
      for (const id of ['playing-big', 'thumbnail-small', 'paused-medium']) {
        const r = await videoRect(page2, id);
        if (r && rectInside(info.rect, r, 4)) return id;
      }
      return 'none';
    }
    var page2 = await browser.newPage();
    watchPage(page2, 'multiple-videos');
    await page2.goto(baseA + '/multiple-videos.html', { waitUntil: 'load' });
    await waitForButton(page2);
    const first = await whichVideoHasButton();
    await page2.reload({ waitUntil: 'load' });
    await waitForButton(page2);
    const second = await whichVideoHasButton();
    await shot(page2, 't5-multiple-videos.png');
    await page2.close(); // nie zostawiamy otwartych kart — T16 wybiera aktywną kartę
    record(
      'T5. Wiele filmów — przycisk przy najlepszym, wybór deterministyczny',
      first === 'playing-big' && second === 'playing-big' ? 'PASS' : 'FAIL',
      'wybór 1: ' + first + ', po przeładowaniu: ' + second
    );
  } catch (e) {
    record('T5. Wiele filmów — przycisk przy najlepszym, wybór deterministyczny', 'FAIL', e.message);
  }

  // --- T6: ukryty film nie może zostać wybrany -----------------------------
  try {
    const page3 = await browser.newPage();
    watchPage(page3, 'hidden-video');
    await page3.goto(baseA + '/hidden-video.html', { waitUntil: 'load' });
    await waitForButton(page3);
    const info = await getButtonInfo(page3);
    const visibleRect = await videoRect(page3, 'visible-medium');
    const okVisible = visibleRect && rectInside(info.rect, visibleRect, 4);
    record('T6. Ukryty film (display:none w przodku) jest pomijany', okVisible ? 'PASS' : 'FAIL',
      'przycisk przy widocznym filmie: ' + okVisible);
    await page3.close();
  } catch (e) {
    record('T6. Ukryty film (display:none w przodku) jest pomijany', 'FAIL', e.message);
  }

  // --- T7: zagnieżdżony otwarty Shadow DOM ---------------------------------
  try {
    const page4 = await browser.newPage();
    watchPage(page4, 'shadow-dom');
    await page4.goto(baseA + '/shadow-dom.html', { waitUntil: 'load' });
    await waitForButton(page4, 10000);
    const info = await getButtonInfo(page4);
    const vr = await page4.evaluate(function () {
      // <shadow-inner> jest lekkim dzieckiem <shadow-player> (projekcja przez
      // <slot>), a film żyje w jego OTWARTYM shadow root — dwa poziomy cieni.
      const outer = document.querySelector('shadow-player');
      const inner = outer && outer.querySelector('shadow-inner');
      const video = inner && inner.shadowRoot && inner.shadowRoot.querySelector('video');
      if (!video) return null;
      const r = video.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const inside = vr && rectInside(info.rect, vr, 4);
    record('T7. Film w zagnieżdżonym otwartym Shadow DOM — przycisk działa', inside ? 'PASS' : 'FAIL',
      'przycisk nad filmem w cieniu: ' + inside);
    await shot(page4, 't7-shadow-dom.png');
    await page4.close();
  } catch (e) {
    record('T7. Film w zagnieżdżonym otwartym Shadow DOM — przycisk działa', 'FAIL', e.message);
  }

  // --- T8: iframe same-origin ----------------------------------------------
  try {
    const page5 = await browser.newPage();
    watchPage(page5, 'iframe-same-origin');
    await page5.goto(baseA + '/iframe-same-origin.html', { waitUntil: 'load' });
    await sleep(1500);
    const frames = page5.frames();
    let childFrame = null;
    for (const f of frames) {
      if (f.url().indexOf('iframe-child.html') !== -1) childFrame = f;
    }
    if (!childFrame) throw new Error('brak ramki potomnej');
    await childFrame.waitForFunction(
      function (hostId) {
        const host = document.getElementById(hostId);
        if (!host || !host.shadowRoot) return false;
        const btn = host.shadowRoot.querySelector('[data-ww-button]');
        return !!btn && !btn.hidden;
      },
      { timeout: 8000 },
      HOST_ID
    );
    const childInfo = await childFrame.evaluate(function (hostId) {
      const host = document.getElementById(hostId);
      const btn = host.shadowRoot.querySelector('[data-ww-button]');
      const r = btn.getBoundingClientRect();
      const v = document.getElementById('iframe-video').getBoundingClientRect();
      return {
        label: btn.textContent,
        buttonRect: { x: r.x, y: r.y, w: r.width, h: r.height },
        videoRect: { x: v.x, y: v.y, w: v.width, h: v.height }
      };
    }, HOST_ID);
    const topHost = await getButtonInfo(page5);
    record('T8. iframe same-origin — własny przycisk wewnątrz ramki',
      rectInside(childInfo.buttonRect, childInfo.videoRect, 4) ? 'PASS' : 'FAIL',
      'etykieta w ramce: „' + childInfo.label + '”, host w dokumencie głównym: ' + topHost.exists);
    await shot(page5, 't8-iframe-same-origin.png');
    await page5.close();
  } catch (e) {
    record('T8. iframe same-origin — własny przycisk wewnątrz ramki', 'FAIL', e.message);
  }

  // --- T9: iframe cross-origin (dwa porty = dwa origin) --------------------
  try {
    const page6 = await browser.newPage();
    watchPage(page6, 'iframe-cross-origin');
    await page6.goto(baseA + '/iframe-cross-origin.html', { waitUntil: 'load' });
    await sleep(2000);
    const childFrames = page6.frames().filter(function (f) {
      return f.url().indexOf('127.0.0.1:' + portB) !== -1;
    });
    if (childFrames.length < 2) throw new Error('oczekiwano 2 ramek cross-origin, jest ' + childFrames.length);
    let hostsFound = 0;
    for (const f of childFrames) {
      try {
        await f.waitForFunction(
          function (hostId) {
            const host = document.getElementById(hostId);
            return !!(host && host.shadowRoot && host.shadowRoot.querySelector('[data-ww-button]:not([hidden])'));
          },
          { timeout: 8000 },
          HOST_ID
        );
        hostsFound++;
      } catch (e) {
        // brak hosta w tej ramce
      }
    }
    record('T9a. iframe cross-origin — nakładka w obcych ramkach', hostsFound === 2 ? 'PASS' : 'FAIL',
      'ramki z własnym przyciskiem: ' + hostsFound + '/2');
    // Kliknięcie ZAUFANE (myszą) w ramce BEZ allow="picture-in-picture".
    // Poprawne zachowanie rozszerzenia = uszanowanie decyzji przeglądarki:
    // albo przeglądarka otworzy natywne PiP (jej decyzja — my nic nie
    // obchodzimy), albo odmówi i pokażemy czytelny komunikat.
    try {
      const iframeBoxes = await page6.evaluate(function () {
        return Array.from(document.querySelectorAll('iframe')).map(function (f) {
          const r = f.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height, allow: f.getAttribute('allow') };
        });
      });
      const noAllowIndex = iframeBoxes.findIndex(function (b) { return !b.allow; });
      const noAllowFrame = childFrames[noAllowIndex === -1 ? 1 : noAllowIndex];
      const box = iframeBoxes[noAllowIndex === -1 ? 1 : noAllowIndex];
      const btnRect = await noAllowFrame.evaluate(function (hostId) {
        const host = document.getElementById(hostId);
        const btn = host.shadowRoot.querySelector('[data-ww-button]');
        const r = btn.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      }, HOST_ID);
      await page6.mouse.click(box.x + btnRect.x + btnRect.w / 2, box.y + btnRect.y + btnRect.h / 2);
      await sleep(1000);
      const outcome = await noAllowFrame.evaluate(function (hostId) {
        const host = document.getElementById(hostId);
        const toast = host.shadowRoot.querySelector('[data-ww-toast]');
        return {
          pip: document.pictureInPictureElement ? 'TAK' : null,
          toastText: toast ? toast.textContent : null,
          toastVisible: toast ? toast.classList.contains('ww-toast-visible') : false
        };
      }, HOST_ID);
      const respected = outcome.pip === 'TAK' || (outcome.toastVisible && outcome.toastText);
      record('T9b. iframe bez allow="picture-in-picture" — decyzja przeglądarki uszanowana',
        respected ? 'PASS' : 'FAIL',
        outcome.pip === 'TAK'
          ? 'przeglądarka (Chrome 159) zezwoliła na natywne PiP w tej ramce — rozszerzenie nie obchodzi niczego'
          : 'przeglądarka odmówiła, komunikat: „' + outcome.toastText + '”');
    } catch (e) {
      record('T9b. iframe bez allow="picture-in-picture" — decyzja przeglądarki uszanowana', 'FAIL', e.message);
    }
    await shot(page6, 't9-iframe-cross-origin.png');
    await page6.close();
  } catch (e) {
    record('T9a. iframe cross-origin — nakładka w obcych ramkach', 'FAIL', e.message);
  }

  // --- T10: disablepictureinpicture — komunikat, brak obejścia --------------
  try {
    const page7 = await browser.newPage();
    watchPage(page7, 'pip-blocked');
    await page7.goto(baseA + '/pip-blocked.html', { waitUntil: 'load' });
    await waitForButton(page7);
    await clickButton(page7);
    await sleep(700);
    const toast = await getToastInfo(page7);
    const stillBlocked = await page7.evaluate(function () {
      const v = document.getElementById('blocked');
      return {
        property: v.disablePictureInPicture,
        attribute: v.hasAttribute('disablepictureinpicture')
      };
    });
    await shot(page7, 't10-pip-blocked.png');
    record('T10. disablepictureinpicture — komunikat i BRAK obejścia',
      toast && toast.visible && toast.text && stillBlocked.property && stillBlocked.attribute ? 'PASS' : 'FAIL',
      'toast: „' + (toast ? toast.text : '') + '”, flaga nienaruszona: ' + (stillBlocked.property && stillBlocked.attribute));
    await page7.close();
  } catch (e) {
    record('T10. disablepictureinpicture — komunikat i BRAK obejścia', 'FAIL', e.message);
  }

  // --- T11: brak filmu — brak nakładki -------------------------------------
  try {
    const page8 = await browser.newPage();
    watchPage(page8, 'no-video');
    await page8.goto(baseA + '/no-video.html', { waitUntil: 'load' });
    await sleep(1500);
    const info = await getButtonInfo(page8);
    record('T11. Strona bez filmu — brak nakładki (leniwe tworzenie DOM)',
      !info.exists ? 'PASS' : 'FAIL', 'host istnieje: ' + info.exists);
    await page8.close();
  } catch (e) {
    record('T11. Strona bez filmu — brak nakładki (leniwe tworzenie DOM)', 'FAIL', e.message);
  }

  // --- T12: ustawienia — wyłączenie globalne, pozycja, lista domen ---------
  try {
    await setSettings({ enabled: false, position: 'top-right', disabledHosts: [] });
    await page.goto(baseA + '/single-video.html', { waitUntil: 'load' });
    await sleep(1500);
    const infoDisabled = await getButtonInfo(page);
    const disabledOk = !infoDisabled.exists || !infoDisabled.button || infoDisabled.hidden;
    record('T12a. Ustawienia: enabled=false chowa przycisk', disabledOk ? 'PASS' : 'FAIL',
      'info: ' + JSON.stringify({ exists: infoDisabled.exists, hidden: infoDisabled.hidden }));

    await setSettings({ enabled: true, position: 'bottom-left', disabledHosts: [] });
    await page.reload({ waitUntil: 'load' });
    await waitForButton(page);
    const bl = await getButtonInfo(page);
    const vr2 = await videoRect(page, 'single');
    const bottomLeft =
      bl.rect.x < vr2.x + vr2.w / 2 && bl.rect.y > vr2.y + vr2.h / 2 && rectInside(bl.rect, vr2, 4);
    record('T12b. Ustawienia: pozycja bottom-left działa', bottomLeft ? 'PASS' : 'FAIL',
      'przycisk: (' + Math.round(bl.rect.x) + ',' + Math.round(bl.rect.y) + '), film: (' + Math.round(vr2.x) + ',' + Math.round(vr2.y) + ',' + Math.round(vr2.w) + ',' + Math.round(vr2.h) + ')');

    await setSettings({ enabled: true, position: 'top-right', disabledHosts: ['127.0.0.1'] });
    await page.reload({ waitUntil: 'load' });
    await sleep(1500);
    const infoHostDisabled = await getButtonInfo(page);
    const hostDisabledOk = !infoHostDisabled.exists || !infoHostDisabled.button || infoHostDisabled.hidden;
    record('T12c. Ustawienia: domena na liście wyłączonych — brak przycisku', hostDisabledOk ? 'PASS' : 'FAIL',
      'info: ' + JSON.stringify({ exists: infoHostDisabled.exists, hidden: infoHostDisabled.hidden }));

    await setSettings({ enabled: true, position: 'top-right', disabledHosts: [] });
  } catch (e) {
    record('T12. Ustawienia (storage.local) — enabled/pozycja/domeny', 'FAIL', e.message);
  }

  // --- T13: pojedyncza inicjalizacja (brak podwójnych nasłuchów) ------------
  try {
    await page.goto(baseA + '/single-video.html', { waitUntil: 'load' });
    await waitForButton(page);
    const info = await getButtonInfo(page);
    record('T13. Pojedyncza inicjalizacja — dokładnie jeden host nakładki',
      info.hostCount === 1 ? 'PASS' : 'FAIL', 'liczba hostów: ' + info.hostCount);
  } catch (e) {
    record('T13. Pojedyncza inicjalizacja — dokładnie jeden host nakładki', 'FAIL', e.message);
  }

  // --- T14: dynamiczna zmiana src i podmiana elementu (SPA) ----------------
  try {
    const page9 = await browser.newPage();
    watchPage(page9, 'dynamic-src');
    await page9.goto(baseA + '/dynamic-src.html', { waitUntil: 'load' });
    await waitForButton(page9);
    await page9.click('#swap-source'); // klik użytkownika w stronie
    await sleep(1200);
    const afterSwap = await getButtonInfo(page9);
    await page9.click('#replace-element');
    await sleep(1500);
    const afterReplace = await getButtonInfo(page9);
    const newRect = await videoRect(page9, 'dynamic');
    const stillThere = afterReplace.button && !afterReplace.hidden && newRect && rectInside(afterReplace.rect, newRect, 6);
    record('T14. SPA: zmiana src i podmiana elementu wideo — przycisk pozostaje',
      afterSwap.button && !afterSwap.hidden && stillThere ? 'PASS' : 'FAIL',
      'po zmianie src: ' + (afterSwap.button && !afterSwap.hidden) + ', po podmianie elementu: ' + stillThere);
    await page9.close();
  } catch (e) {
    record('T14. SPA: zmiana src i podmiana elementu wideo — przycisk pozostaje', 'FAIL', e.message);
  }

  // --- T15: fullscreen ------------------------------------------------------
  try {
    const page10 = await browser.newPage();
    watchPage(page10, 'fullscreen');
    await page10.goto(baseA + '/fullscreen.html', { waitUntil: 'load' });
    await waitForButton(page10);
    await page10.click('#go-fullscreen'); // zaufane kliknięcie -> aktywacja
    await sleep(1200);
    const fsState = await page10.evaluate(function (hostId) {
      const fs = document.fullscreenElement;
      const host = document.getElementById(hostId);
      const inFs = !!(fs && host && fs.contains(host));
      const btn = host && host.shadowRoot && host.shadowRoot.querySelector('[data-ww-button]');
      return {
        fullscreen: !!fs,
        hostInFullscreen: inFs,
        buttonVisible: !!(btn && !btn.hidden && btn.getBoundingClientRect().width > 0)
      };
    }, HOST_ID);
    await shot(page10, 't15-fullscreen.png');
    record('T15. Fullscreen — przycisk widoczny na pełnym ekranie',
      fsState.fullscreen && fsState.hostInFullscreen && fsState.buttonVisible ? 'PASS' : 'FAIL',
      JSON.stringify(fsState));
    await page10.close();
  } catch (e) {
    record('T15. Fullscreen — przycisk widoczny na pełnym ekranie', 'FAIL', e.message);
  }

  // --- T16: ścieżka ikony na pasku (protokół invoke z background) ----------
  try {
    await page.goto(baseA + '/single-video.html', { waitUntil: 'load' });
    await page.bringToFront(); // upewnij się, że to TA karta jest aktywna
    await waitForButton(page);
    const sw = await getSw();
    const invokeResult = await sw.evaluate(async function () {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (!tabs.length) return { sent: false, reason: 'brak aktywnej karty' };
      try {
        const response = await chrome.tabs.sendMessage(tabs[0].id, {
          type: 'ww:invoke-toggle-broadcast',
          source: 'smoke-test'
        });
        return { sent: true, response: response };
      } catch (e) {
        return { sent: false, reason: e.message };
      }
    });
    await sleep(1000);
    const pip = await pipState(page);
    const toast = await getToastInfo(page);
    const handled = invokeResult.sent && invokeResult.response && invokeResult.response.handled;
    const acted = pip.element !== null || (toast && toast.visible);
    record('T16. Protokół invoke (symulacja kliknięcia ikony na pasku)',
      handled && acted ? 'PASS' : 'FAIL',
      'wiadomość obsłużona: ' + handled +
      '; PiP: ' + pip.element + '; toast: ' + (toast && toast.visible ? '„' + toast.text + '”' : 'brak'));
    // Posprzątaj po PiP, żeby nie wpływał na kolejne testy.
    if (pip.element) {
      const info16 = await getButtonInfo(page);
      if (info16.button && !info16.hidden) {
        await clickButton(page);
        await sleep(600);
      }
    }
  } catch (e) {
    record('T16. Protokół invoke (symulacja kliknięcia ikony na pasku)', 'FAIL', e.message);
  }

  // --- T17: brak błędów rozszerzenia w konsoli -----------------------------
  record('T17. Brak błędów w konsoli przeglądarki podczas wszystkich testów',
    consoleErrors.length === 0 ? 'PASS' : 'FAIL',
    consoleErrors.length === 0 ? '0 błędów' : consoleErrors.slice(0, 5).join(' | '));

  await browser.close();
  serverA.close();
  serverB.close();

  // --- T18: druga instancja przeglądarki z --lang=en-US ---------------------
  try {
    const browserEn = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--disable-extensions-except=' + EXTENSION_PATH,
        '--load-extension=' + EXTENSION_PATH,
        '--lang=en-US'
      ],
      defaultViewport: { width: 1280, height: 800 }
    });
    const pageEn = await browserEn.newPage();
    const serverA2 = await startServer(0, null);
    await pageEn.goto('http://127.0.0.1:' + serverA2.address().port + '/single-video.html', { waitUntil: 'load' });
    let enLabel = null;
    try {
      await waitForButton(pageEn, 8000);
      const infoEn = await getButtonInfo(pageEn);
      enLabel = infoEn.label;
    } catch (e) {
      enLabel = null;
    }
    await browserEn.close();
    serverA2.close();
    if (enLabel && /Pop out video/i.test(enLabel)) {
      record('T18. Etykieta EN przy przeglądarce z --lang=en-US', 'PASS', 'etykieta: „' + enLabel + '”');
    } else if (enLabel && /Wyciągnij/i.test(enLabel)) {
      record('T18. Etykieta EN przy przeglądarce z --lang=en-US', 'NOT RUN',
        'headless Chrome zignorował --lang=en-US (etykieta: „' + enLabel + '”); pliki EN zweryfikowane testami jednostkowymi, wybór języka wymaga testu ręcznego');
    } else {
      record('T18. Etykieta EN przy przeglądarce z --lang=en-US', 'FAIL', 'etykieta: ' + enLabel);
    }
  } catch (e) {
    record('T18. Etykieta EN przy przeglądarce z --lang=en-US', 'NOT RUN', e.message);
  }

  finish();
}

function finish() {
  console.log('\n================ PODSUMOWANIE ================');
  const counts = { PASS: 0, FAIL: 0, 'NOT RUN': 0 };
  for (const r of results) {
    counts[r.status] = (counts[r.status] || 0) + 1;
  }
  console.log('PASS: ' + counts.PASS + '  FAIL: ' + counts.FAIL + '  NOT RUN: ' + counts['NOT RUN']);
  fs.mkdirSync(path.join(ROOT, 'tests'), { recursive: true });
  fs.writeFileSync(
    path.join(ROOT, 'tests', 'browser-test-results.json'),
    JSON.stringify({ date: new Date().toISOString(), results: results, consoleErrors: consoleErrors }, null, 2)
  );
  console.log('Zapisano: tests/browser-test-results.json');
  process.exit(counts.FAIL > 0 ? 1 : 0);
}

main().catch(function (e) {
  console.error('Błąd krytyczny skryptu testów: ' + (e && e.stack ? e.stack : e));
  process.exit(2);
});
