/**
 * Testy jednostkowe: walidacja manifest.json, ścieżek, uprawnień,
 * ikon i tłumaczeń PL/EN (integralność paczki).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..', '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

// --- Manifest — struktura ---------------------------------------------------

test('manifest: MV3, nazwa i opis z tłumaczeń, domyślny język polski', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.default_locale, 'pl');
  assert.match(manifest.name, /^__MSG_\w+__$/);
  assert.match(manifest.description, /^__MSG_\w+__$/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test('manifest: wspólny background dla Chromium i Firefox/Safari', () => {
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.deepEqual(manifest.background.scripts, ['background.js']);
});

test('manifest: gecko id (nie example.com), strict_min_version 153.0, data collection: none', () => {
  const gecko = manifest.browser_specific_settings.gecko;
  assert.ok(gecko.id);
  assert.doesNotMatch(gecko.id, /example\.(com|org|net)/);
  assert.equal(gecko.strict_min_version, '153.0');
  assert.ok(Array.isArray(gecko.data_collection_permissions.required));
  assert.ok(gecko.data_collection_permissions.required.includes('none'));
  assert.deepEqual(gecko.data_collection_permissions.optional, []);
});

test('manifest: minimalne uprawnienia — tylko storage', () => {
  assert.deepEqual(manifest.permissions, ['storage']);
  const forbidden = ['tabs', 'webRequest', 'cookies', 'history', 'downloads', 'activeTab', 'scripting', 'webNavigation', 'bookmarks', 'clipboardRead', 'clipboardWrite', 'geolocation', 'notifications'];
  for (const perm of forbidden) {
    assert.ok(!manifest.permissions.includes(perm), 'uprawnienie zabronione: ' + perm);
  }
  assert.equal(manifest.host_permissions, undefined, ' brak host_permissions');
});

test('manifest: content scripts — wszystkie ramki, about:blank, origin fallback', () => {
  const cs = manifest.content_scripts;
  assert.equal(cs.length, 1);
  assert.equal(cs[0].all_frames, true);
  assert.equal(cs[0].match_about_blank, true);
  assert.equal(cs[0].match_origin_as_fallback, true);
  assert.equal(cs[0].run_at, 'document_idle');
  assert.ok(cs[0].matches.includes('http://*/*'));
  assert.ok(cs[0].matches.includes('https://*/*'));
});

test('manifest: kolejność plików content scripts — settings pierwszy, bootstrap ostatni', () => {
  const js = manifest.content_scripts[0].js;
  assert.equal(js[0], 'shared/settings.js');
  assert.equal(js[js.length - 1], 'content/bootstrap.js');
  assert.deepEqual(js, [
    'shared/settings.js',
    'content/video-discovery.js',
    'content/pip-controller.js',
    'content/overlay-ui.js',
    'content/frame-coordinator.js',
    'content/bootstrap.js'
  ]);
});

test('manifest: wszystkie ścieżki z manifestu istnieją na dysku', () => {
  const paths = []
    .concat(Object.values(manifest.icons))
    .concat(Object.values(manifest.action.default_icon))
    .concat([manifest.background.service_worker])
    .concat(manifest.background.scripts)
    .concat(manifest.content_scripts[0].js)
    .concat([manifest.options_ui.page]);
  for (const p of paths) {
    assert.ok(fs.existsSync(path.join(ROOT, p)), 'brak pliku: ' + p);
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'options', 'options.css')));
  assert.ok(fs.existsSync(path.join(ROOT, 'options', 'options.js')));
});

test('manifest: akcja, opcji i skrót klawiszowy', () => {
  assert.ok(manifest.action.default_title.startsWith('__MSG_'));
  assert.equal(manifest.options_ui.open_in_tab, true);
  assert.ok(manifest.commands['toggle-pip']);
  assert.ok(manifest.commands['toggle-pip'].suggested_key.default.length > 0);
});

// --- Ikony -------------------------------------------------------------------

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngInfo(relativePath) {
  const buf = fs.readFileSync(path.join(ROOT, relativePath));
  assert.ok(buf.subarray(0, 8).equals(PNG_SIGNATURE), relativePath + ': sygnatura PNG');
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  let offset = 8;
  let idat = null;
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') {
      idat = buf.subarray(offset + 8, offset + 8 + length);
      break;
    }
    offset += 12 + length;
  }
  assert.ok(idat, relativePath + ': obecny IDAT');
  const raw = zlib.inflateSync(idat);
  assert.equal(raw.length, (width * 4 + 1) * height, relativePath + ': długość IDAT');
  return { width, height };
}

test('ikony: poprawne PNG o deklarowanych wymiarach', () => {
  for (const [size, relativePath] of Object.entries(manifest.icons)) {
    const info = readPngInfo(relativePath);
    assert.equal(info.width, Number(size));
    assert.equal(info.height, Number(size));
  }
  const sizes = Object.keys(manifest.icons).map(Number).sort((a, b) => a - b);
  assert.deepEqual(sizes, [16, 32, 48, 128]);
});

// --- Tłumaczenia -------------------------------------------------------------

function readLocale(locale) {
  return JSON.parse(
    fs.readFileSync(path.join(ROOT, '_locales', locale, 'messages.json'), 'utf8')
  );
}

test('lokalizacje: pl i en istnieją i mają identyczne klucze', () => {
  const pl = readLocale('pl');
  const en = readLocale('en');
  const plKeys = Object.keys(pl).sort();
  const enKeys = Object.keys(en).sort();
  assert.ok(plKeys.length >= 20, 'komplet kluczy: ' + plKeys.length);
  assert.deepEqual(plKeys, enKeys);
  for (const key of plKeys) {
    assert.ok(pl[key].message.length > 0, 'pl pusta wiadomość: ' + key);
    assert.ok(en[key].message.length > 0, 'en pusta wiadomość: ' + key);
  }
});

test('lokalizacje: każdy klucz __MSG_*__ z manifestu i kodu istnieje w obu językach', () => {
  const pl = readLocale('pl');
  const en = readLocale('en');
  const sources = [
    JSON.stringify(manifest),
    fs.readFileSync(path.join(ROOT, 'options', 'options.html'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'content', 'bootstrap.js'), 'utf8')
  ];
  const keys = new Set();
  for (const source of sources) {
    for (const match of source.matchAll(/__MSG_(\w+)__/g)) {
      keys.add(match[1]);
    }
    for (const match of source.matchAll(/data-i18n="(\w+)"/g)) {
      keys.add(match[1]);
    }
    for (const match of source.matchAll(/t\('(\w+)'\)/g)) {
      keys.add(match[1]);
    }
    for (const match of source.matchAll(/'(toast\w+)'/g)) {
      keys.add(match[1]);
    }
    for (const match of source.matchAll(/'(button\w+)'/g)) {
      keys.add(match[1]);
    }
  }
  assert.ok(keys.size >= 15, 'zebrane klucze: ' + keys.size);
  for (const key of keys) {
    assert.ok(pl[key], 'brak klucza w PL: ' + key);
    assert.ok(en[key], 'brak klucza w EN: ' + key);
  }
});

test('lokalizacje: polski jest domyślny i zawiera polskie znaki', () => {
  const pl = readLocale('pl');
  assert.equal(manifest.default_locale, 'pl');
  const all = Object.values(pl).map((entry) => entry.message).join(' ');
  assert.match(all, /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/);
});
