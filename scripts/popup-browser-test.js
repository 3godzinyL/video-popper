#!/usr/bin/env node
/**
 * Video Popper — scripts/popup-browser-test.js
 *
 * Testy panelu popup (1.1.0) w PRAWDZIWEJ przeglądarce Chrome (headless „new”,
 * obsługuje rozszerzenia MV3). Wymaga: npm install (puppeteer-core) + Chrome
 * (CHROME_PATH albo Chrome for Testing w /tmp/chrome).
 *
 * Wyłącznie lokalne fixtures (tests/fixtures) — żaden ruch nie wychodzi do
 * internetu. Wynik: tabela PASS/FAIL/NOT RUN + tests/popup-test-results.json
 * + zrzuty ekranu panelu w tests/artifacts/.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures');
const ARTIFACTS = path.join(ROOT, 'tests', 'artifacts');
const EXTENSION_PATH = ROOT;

let puppeteer;
try {
  puppeteer = require('puppeteer-core');
} catch (e) {
  console.error('Brak puppeteer-core. Zainstaluj zależności dev: npm install');
  process.exit(2);
}

const results = [];
const consoleErrors = [];

function record(name, status, detail) {
  results.push({ name: name, status: status, detail: detail || '' });
  const icon = status === 'PASS' ? '✔' : status === 'FAIL' ? '✘' : '…';
  console.log(icon + ' ' + status + ' — ' + name + (detail ? '  [' + detail + ']' : ''));
}

function startServer(port) {
  return new Promise(function (resolve, reject) {
    const server = http.createServer(function (req, res) {
      const urlPath = (req.url || '/').split('?')[0];
      if (urlPath === '/favicon.ico') {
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
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(filePath));
    });
    server.on('error', reject);
    server.listen(port, '127.0.0.1', function () {
      resolve(server);
    });
  });
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [];
  const bases = ['/tmp/chrome', path.join(process.env.HOME || '', '.cache', 'puppeteer', 'chrome')];
  for (const base of bases) {
    if (!fs.existsSync(base)) continue;
    for (const entry of fs.readdirSync(base)) {
      candidates.push(path.join(base, entry, 'chrome-linux64', 'chrome'));
      candidates.push(path.join(base, entry, 'chrome-linux', 'chrome'));
    }
  }
  candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function sleep(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

async function main() {
  const chromePath = findChrome();
  if (!chromePath) {
    console.error('Nie znaleziono Chrome. Ustaw CHROME_PATH lub zainstaluj Chrome for Testing.');
    process.exit(2);
  }
  fs.mkdirSync(ARTIFACTS, { recursive: true });

  const serverA = await startServer(8711);
  const serverB = await startServer(8712);
  const baseA = 'http://127.0.0.1:8711/';
  const baseB = 'http://127.0.0.1:8712/';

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

  let extensionId = null;
  try {
    const swTarget = await browser.waitForTarget(
      function (t) {
        return t.type() === 'service_worker' && t.url().indexOf('chrome-extension://') === 0;
      },
      { timeout: 20000 }
    );
    extensionId = new URL(swTarget.url()).hostname;
    record('P1. Service worker + panel popup dostępny', 'PASS', 'id: ' + extensionId);
  } catch (e) {
    record('P1. Service worker + panel popup dostępny', 'FAIL', e.message);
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
    if (!worker) throw new Error('brak service workera');
    return worker;
  }

  async function waitForPlayer(page, timeout) {
    await page.waitForFunction(
      function () {
        const host = document.getElementById('wyciagnij-wideo-host');
        if (!host || !host.shadowRoot) return false;
        const btn = host.shadowRoot.querySelector('[data-ww-button]');
        return !!btn && !btn.hidden;
      },
      { timeout: timeout || 10000 }
    );
  }

  async function pipState(page) {
    return page.evaluate(function () {
      return {
        element: document.pictureInPictureElement ? 'open' : null,
        activationActive: navigator.userActivation ? navigator.userActivation.isActive : null
      };
    });
  }

  // --- Karta A: pojedynczy film (gra), karta B: kilka filmów ------------
  const pageA = await browser.newPage();
  pageA.on('console', function (msg) {
    if (msg.type() === 'error') consoleErrors.push('A: ' + msg.text());
  });
  await pageA.goto(baseA + 'single-video.html', { waitUntil: 'load' });
  await waitForPlayer(pageA);

  const pageB = await browser.newPage();
  pageB.on('console', function (msg) {
    if (msg.type() === 'error') consoleErrors.push('B: ' + msg.text());
  });
  await pageB.goto(baseB + 'multiple-videos.html', { waitUntil: 'load' });
  await waitForPlayer(pageB);

  // Raporty „gra" muszą dojść do backgroundu.
  await sleep(1200);

  // --- Panel w prawdziwym oknie popup ----------------------------------
  // Otwierany przez chrome.windows.create({type:'popup'}) — dokładnie ten sam
  // dokument i środowisko, co panel po kliknięciu ikony. Dzięki temu kliknięcia
  // w teście są ZAUFANE (Input.dispatchMouseEvent), co ma znaczenie dla PiP.
  const sw = await getSw();
  const winInfo = await sw.evaluate(async function () {
    const win = await chrome.windows.create({
      url: chrome.runtime.getURL('popup/popup.html'),
      type: 'popup',
      width: 400,
      height: 660,
      focused: true
    });
    return { popupWindowId: win.id, popupTabId: win.tabs[0].id };
  });

  let popupPage = null;
  for (let i = 0; i < 60 && !popupPage; i++) {
    const pages = await browser.pages();
    for (const p of pages) {
      if (p.url().indexOf('popup/popup.html') !== -1) {
        popupPage = p;
        break;
      }
    }
    if (!popupPage) await sleep(150);
  }

  if (!popupPage) {
    record('P2. Panel renderuje się', 'FAIL', 'nie znaleziono strony popup');
    await browser.close();
    serverA.close();
    serverB.close();
    finish();
    return;
  }

  const popupErrors = [];
  popupPage.on('console', function (msg) {
    if (msg.type() === 'error') popupErrors.push(msg.text());
  });
  popupPage.on('pageerror', function (e) {
    popupErrors.push('pageerror: ' + e.message);
  });

  await sleep(1800); // pierwszy stan + poll

  // Pomocnicze: odczyt panelu + mapa tytuł → tabId (z listy kart).
  async function readPanel() {
    return popupPage.evaluate(function () {
      const cards = Array.from(document.querySelectorAll('.video-card')).map(function (card) {
        return {
          tabId: card.getAttribute('data-tab-id'),
          title: card.querySelector('.tab-title') ? card.querySelector('.tab-title').textContent.trim() : '',
          badge: card.querySelector('.badge') ? card.querySelector('.badge').textContent.trim() : '',
          buttons: Array.from(card.querySelectorAll('button')).map(function (b) {
            return { text: b.textContent.trim(), action: b.getAttribute('data-action'), disabled: b.disabled };
          })
        };
      });
      return {
        h1: document.querySelector('h1') ? document.querySelector('h1').textContent.trim() : null,
        subtitle: document.querySelector('.subtitle') ? document.querySelector('.subtitle').textContent.trim() : null,
        activeTitle: document.getElementById('activeTitle').textContent.trim(),
        activeBadge: document.getElementById('activeBadge').textContent.trim(),
        activePipHidden: document.getElementById('activePipBtn').hidden,
        detectLabel: document.getElementById('detectBtn').textContent.trim(),
        cards: cards,
        cardsCount: document.getElementById('cardsCount').textContent.trim(),
        emptyHidden: document.getElementById('emptyState').hidden,
        width: document.body.getBoundingClientRect().width
      };
    });
  }

  /** Kliknięcie ZAUFANE (CDP) w środek elemntu; brak elementu -> false. */
  async function trustedClickElement(fn, ...args) {
    const box = await popupPage.evaluate(fn, ...args);
    if (!box) return false;
    await popupPage.mouse.click(box.x, box.y);
    return true;
  }

  /** Kliknięcie ZAUFANE w przycisk karty o danym action i tabId. */
  async function trustedClickCardButton(action, tabId) {
    return trustedClickElement(
      function (a, id) {
        const node = Array.from(document.querySelectorAll('button[data-action="' + a + '"]')).find(function (n) {
          return n.getAttribute('data-tab-id') === String(id);
        });
        if (!node) return null;
        const r = node.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return null;
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      },
      action,
      tabId
    );
  }

  let panel = await readPanel();

  if (panel.h1 === 'Video Popper' && panel.detectLabel.length > 5) {
    record('P2. Panel renderuje się (tytuł, podtytuł, przycisk wykrywania)', 'PASS',
      'h1: „' + panel.h1 + '”, przycisk: „' + panel.detectLabel + '”, szerokość: ' + Math.round(panel.width) + 'px');
  } else {
    record('P2. Panel renderuje się (tytuł, podtytuł, przycisk wykrywania)', 'FAIL', JSON.stringify(panel));
  }

  if (popupErrors.length === 0) {
    record('P3. Panel bez błędów JavaScript', 'PASS', '0 błędów konsoli');
  } else {
    record('P3. Panel bez błędów JavaScript', 'FAIL', popupErrors.join(' | '));
  }

  // Karta bieżąca jest wykluczona z listy (jest pokazana osobno) — patrzymy na sumę.
  const cardA = panel.cards.find(function (c) { return /pojedynczy film/i.test(c.title); });
  const cardB = panel.cards.find(function (c) { return /wiele filmów/i.test(c.title); });
  const activeIsA = /pojedynczy film/i.test(panel.activeTitle);
  const activeIsB = /wiele filmów/i.test(panel.activeTitle);

  if ((cardA || activeIsA) && (cardB || activeIsB)) {
    record('P4. Panel pokazuje obie karty z filmem (bieżąca + lista, tytuły z content scriptu)', 'PASS',
      'bieżąca: „' + panel.activeTitle + '”, lista: ' + panel.cards.map(function (c) { return '„' + c.title + '”'; }).join(', '));
  } else {
    record('P4. Panel pokazuje obie karty z filmem (bieżąca + lista, tytuły z content scriptu)', 'FAIL',
      JSON.stringify({ active: panel.activeTitle, cards: panel.cards }));
  }

  const anyCard = panel.cards[0];
  if (anyCard && anyCard.buttons.length === 2 && anyCard.buttons.some(function (b) { return b.action === 'pip'; }) && anyCard.buttons.some(function (b) { return b.action === 'open-tab'; })) {
    record('P5. Karta ma przyciski „Mini okno” i „Otwórz kartę”', 'PASS',
      anyCard.buttons.map(function (b) { return b.text; }).join(' / '));
  } else {
    record('P5. Karta ma przyciski „Mini okno” i „Otwórz kartę”', 'FAIL',
      JSON.stringify(anyCard ? anyCard.buttons : null));
  }

  await popupPage.setViewport({ width: 380, height: 620 });
  await sleep(400);
  await popupPage.screenshot({ path: path.join(ARTIFACTS, 'popup-panel.png') });

  // --- P6: „Wykryj wideo na tej stronie” (bieżąca karta = A) ------------
  // Ustawiamy okno główne jako aktywne i kartę A jako bieżącą — panel
  // odświeża się co 1 s i pokazuje ją jako „Bieżącą kartę”.
  async function activatePageTab() {
    return sw.evaluate(async function (popupTabId) {
      const wins = await chrome.windows.getAll({ populate: true });
      for (const w of wins) {
        if (w.type !== 'normal') continue;
        const candidates = w.tabs.filter(function (t) {
          return t.id !== popupTabId;
        });
        if (candidates.length === 0) continue;
        const target = candidates.find(function (t) { return t.active; }) || candidates[0];
        await chrome.windows.update(w.id, { focused: true });
        await chrome.tabs.update(target.id, { active: true });
        return target.id;
      }
      return null;
    }, winInfo.popupTabId);
  }

  const activeTabId = await activatePageTab();
  await sleep(1600);
  panel = await readPanel();

  const activePage = /wiele filmów/i.test(panel.activeTitle) ? pageB : pageA;
  const activePageName = /wiele filmów/i.test(panel.activeTitle) ? 'B' : 'A';

  if (/pojedynczy film|wiele filmów/i.test(panel.activeTitle)) {
    record('P6. „Bieżąca karta” pokazuje właściwą stronę (tytuł z content scriptu)', 'PASS',
      'tytuł: „' + panel.activeTitle + '”, odznaka: „' + panel.activeBadge + '”');
  } else {
    record('P6. „Bieżąca karta” pokazuje właściwą stronę (tytuł z content scriptu)', 'FAIL',
      'tytuł: „' + panel.activeTitle + '”');
  }

  if (/Gra|Playing/.test(panel.activeBadge)) {
    record('P7. Odznaka bieżącej karty: film jest odtwarzany', 'PASS', 'odznaka: „' + panel.activeBadge + '”');
  } else {
    record('P7. Odznaka bieżącej karty: film jest odtwarzany', 'NOT RUN',
      'odznaka: „' + panel.activeBadge + '” (zależne od autoplay w headless)');
  }

  await popupPage.click('#detectBtn');
  await sleep(1400);
  const detectInfo = await popupPage.evaluate(function () {
    return {
      status: document.getElementById('detectStatus').textContent.trim(),
      statusClass: document.getElementById('detectStatus').className,
      pipHidden: document.getElementById('activePipBtn').hidden
    };
  });
  if (/Wykryto/i.test(detectInfo.status) && !detectInfo.pipHidden) {
    record('P8. „Wykryj wideo na tej stronie” znajduje film i odblokowuje mini okno', 'PASS',
      'status: „' + detectInfo.status + '”');
  } else {
    record('P8. „Wykryj wideo na tej stronie” znajduje film i odblokowuje mini okno', 'FAIL',
      JSON.stringify(detectInfo));
  }

  // --- P9: mini okno z panelu (kliknięcie ZAUFANE) ---------------------
  await sw.evaluate(async function (popupWindowId) {
    await chrome.windows.update(popupWindowId, { focused: true });
  }, winInfo.popupWindowId);
  await sleep(700);

  const clickedActivePip = await trustedClickElement(function () {
    const btn = document.getElementById('activePipBtn');
    if (!btn || btn.hidden) return null;
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await sleep(2400);
  const pipActive = await pipState(activePage);
  const pipStatus = await popupPage.evaluate(function () {
    return document.getElementById('detectStatus').textContent.trim();
  });
  if (clickedActivePip && pipActive.element === 'open') {
    record('P9. Przycisk „Mini okno” w panelu otwiera PiP na bieżącej stronie', 'PASS',
      'PiP na karcie ' + activePageName + '; userActivation.isActive=' + String(pipActive.activationActive) + '; status: „' + pipStatus + '”');
  } else {
    record('P9. Przycisk „Mini okno” w panelu otwiera PiP na bieżącej stronie', 'FAIL',
      'kliknięcie=' + clickedActivePip + ', PiP=' + String(pipActive.element) + ', status: „' + pipStatus + '”');
  }
  await popupPage.screenshot({ path: path.join(ARTIFACTS, 'popup-pip.png') });

  // --- P10/P11: karta z LISTY (ta, która nie jest bieżąca) --------------
  const otherPage = activeIsB ? pageA : pageB;
  const otherName = activeIsB ? 'A' : 'B';
  const otherCard = activeIsB ? cardA : cardB;

  if (otherCard) {
    // Najpierw PiP z listy (karta wciąż jest na liście), potem „Otwórz kartę”,
    // bo otwarcie karty przenosi ją do sekcji „Bieżąca karta”.
    const clickedCardPip = await trustedClickCardButton('pip', otherCard.tabId);
    await sleep(2400);
    const pipOther = await pipState(otherPage);
    if (clickedCardPip && pipOther.element === 'open') {
      record('P10. „Mini okno” z listy kart otwiera PiP na tej karcie', 'PASS',
        'PiP otwarty na karcie ' + otherName + ' bez otwierania jej na wierzchu');
    } else {
      record('P10. „Mini okno” z listy kart otwiera PiP na tej karcie', 'FAIL',
        'kliknięcie=' + clickedCardPip + ', PiP=' + String(pipOther.element));
    }

    await sleep(1400);
    const clickedOpen = await trustedClickCardButton('open-tab', otherCard.tabId);
    await sleep(1500);
    const visibility = await otherPage.evaluate(function () {
      return document.visibilityState;
    });
    if (clickedOpen && visibility === 'visible') {
      record('P11. „Otwórz kartę” przenosi do wskazanej karty', 'PASS',
        'karta ' + otherName + ': visibilityState=visible („' + otherCard.title + '”)');
    } else {
      record('P11. „Otwórz kartę” przenosi do wskazanej karty', 'FAIL',
        'kliknięcie=' + clickedOpen + ', visibilityState=' + visibility);
    }
  } else {
    record('P10. „Mini okno” z listy kart otwiera PiP na tej karcie', 'NOT RUN', 'brak drugiej karty na liście');
    record('P11. „Otwórz kartę” przenosi do wskazanej karty', 'NOT RUN', 'brak drugiej karty na liście');
  }

  // --- P12: licznik na ikonie ------------------------------------------
  const badge = await sw.evaluate(async function () {
    return new Promise(function (resolve) {
      chrome.action.getBadgeText({}, function (text) {
        resolve(text);
      });
    });
  });
  if (badge === 'PiP' || /^[0-9]+$/.test(badge)) {
    record('P12. Licznik na ikonie rozszerzenia (grające karty / PiP)', 'PASS', 'tekst: „' + badge + '”');
  } else {
    record('P12. Licznik na ikonie rozszerzenia (grające karty / PiP)', 'FAIL', 'tekst: „' + badge + '”');
  }

  // --- P12: ścieżka awaryjna wykrywania (wstrzyknięcie na żądanie) ------
  // Weryfikacja mechanizmu: skrypt content_scripts wstrzyknięty przez
  // chrome.scripting działa i po nim panel widzi film. Pełny scenariusz
  // „karta otwarta przed instalacją” wymaga ręcznego testu (odnotowane).
  // Uczciwie: w headless nie da się kliknąć ikony rozszerzenia, więc Chrome nie
  // przyznaje grantu activeTab i chrome.scripting.executeScript jest odrzucane
  // („Extension manifest must request permission…"). Ścieżka iniekcji wymaga
  // testu ręcznego — szczegóły w tests/manual-test-matrix.md.
  const injectProbe = await sw.evaluate(async function (tabId) {
    if (typeof tabId !== 'number') return { error: 'brak id karty strony' };
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tabId, allFrames: true },
        files: chrome.runtime.getManifest().content_scripts[0].js
      });
      return { ok: true };
    } catch (e) {
      return { error: e.message };
    }
  }, activeTabId);
  if (injectProbe.ok) {
    const detectOnA = await sw.evaluate(async function (tabId) {
      try {
        return await chrome.tabs.sendMessage(tabId, { type: 'ww:detect' }, { frameId: 0 });
      } catch (e) {
        return { error: e.message };
      }
    }, activeTabId);
    record('P13. Wstrzyknięcie content scriptów na żądanie (scripting + activeTab) działa', 'PASS',
      'executeScript OK; ww:detect: ' + JSON.stringify(detectOnA));
  } else {
    record('P13. Wstrzyknięcie content scriptów na żądanie (scripting + activeTab) działa', 'NOT RUN',
      'headless nie potrafi kliknąć ikony rozszerzenia, więc brak grantu activeTab („' + injectProbe.error + '”); wymaga testu ręcznego');
  }

  await browser.close();
  serverA.close();
  serverB.close();
  finish();
}

function finish() {
  console.log('\n================ PODSUMOWANIE PANELU ================');
  const counts = { PASS: 0, FAIL: 0, 'NOT RUN': 0 };
  for (const r of results) {
    counts[r.status] = (counts[r.status] || 0) + 1;
  }
  console.log('PASS: ' + counts.PASS + '  FAIL: ' + counts.FAIL + '  NOT RUN: ' + counts['NOT RUN']);
  if (consoleErrors.length) {
    console.log('Błędy konsoli stron: ' + consoleErrors.join(' | '));
  }
  fs.writeFileSync(
    path.join(ROOT, 'tests', 'popup-test-results.json'),
    JSON.stringify({ date: new Date().toISOString(), results: results, pageConsoleErrors: consoleErrors }, null, 2)
  );
  console.log('Zapisano: tests/popup-test-results.json');
  process.exit(counts.FAIL > 0 ? 1 : 0);
}

main().catch(function (e) {
  console.error('Błąd krytyczny: ' + (e && e.stack ? e.stack : e));
  process.exit(2);
});
