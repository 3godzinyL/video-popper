#!/usr/bin/env node
/**
 * Wyciągnij wideo — scripts/build.js
 *
 * Buduje paczki produkcyjne (bez zależności, systemowe `zip` albo wbudowany
 * minimalny writer ZIP — tu użyto czystego Node: własny writer ZIP (store/deflate),
 * więc działa wszędzie).
 *
 * Wynik w dist/:
 *  - wyciagnij-wideo-chromium-<ver>.zip  (Chrome/Brave/Edge/Opera/Vivaldi)
 *  - wyciagnij-wideo-firefox-<ver>.zip   (AMO)
 *  - wyciagnij-wideo-safari-source-<ver>.zip (źródło do konwersji xcrun)
 *
 * Paczki sklepowe zawierają WYŁĄCZNIE pliki produkcyjne:
 * manifest.json, background.js, content/, shared/, options/, _locales/,
 * icons/, README.md, PRIVACY.md, LICENSE, CHANGELOG.md.
 * Bez testów, skryptów, fixtures i node_modules.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

// --- Minimalny writer ZIP (deflate, bez zależności) ------------------------

const CRC_TABLE = (function () {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate =
    ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosTime, dosDate };
}

/**
 * entries: Array<{ name: string, data: Buffer, mtime: Date }>
 * Zwraca Buffer z kompletnym archiwum ZIP.
 */
function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const { dosTime, dosDate } = dosDateTime(entry.mtime || new Date());

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);  // sygnatura
    localHeader.writeUInt16LE(20, 4);          // wersja wymagana
    localHeader.writeUInt16LE(0x0800, 6);      // flaga: UTF-8 nazwy
    localHeader.writeUInt16LE(8, 8);           // kompresja: deflate
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);          // extra length

    localParts.push(localHeader, nameBuffer, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // sygnatura
    centralHeader.writeUInt16LE(20, 4);         // wersja twórcy
    centralHeader.writeUInt16LE(20, 6);         // wersja wymagana
    centralHeader.writeUInt16LE(0x0800, 8);     // UTF-8
    centralHeader.writeUInt16LE(8, 10);         // deflate
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    // 30..40: extra/comment/disk/attrs = 0
    centralHeader.writeUInt32LE(0, 38);         // external attrs
    centralHeader.writeUInt32LE(offset, 42);    // offset lokalnego nagłówka

    centralParts.push(centralHeader, nameBuffer);
    offset += localHeader.length + nameBuffer.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const centralOffset = offset;

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);

  return Buffer.concat([Buffer.concat(localParts), centralDirectory, eocd]);
}

// --- Zbieranie plików produkcyjnych ----------------------------------------

const PRODUCTION_FILES = [
  'manifest.json',
  'background.js',
  'README.md',
  'PRIVACY.md',
  'LICENSE',
  'CHANGELOG.md'
];
const PRODUCTION_DIRS = ['content', 'shared', 'options', '_locales', 'icons'];

function collectProductionEntries() {
  const entries = [];
  function addFile(relativePath) {
    const absolute = path.join(ROOT, relativePath);
    if (!fs.existsSync(absolute)) {
      throw new Error('Brak wymaganego pliku produkcyjnego: ' + relativePath);
    }
    entries.push({
      name: relativePath.split(path.sep).join('/'),
      data: fs.readFileSync(absolute),
      mtime: fs.statSync(absolute).mtime
    });
  }
  function addDir(relativeDir) {
    const absolute = path.join(ROOT, relativeDir);
    if (!fs.existsSync(absolute)) {
      throw new Error('Brak wymaganego katalogu: ' + relativeDir);
    }
    const names = fs.readdirSync(absolute).sort();
    for (const name of names) {
      const childRelative = path.join(relativeDir, name);
      const stat = fs.statSync(path.join(ROOT, childRelative));
      if (stat.isDirectory()) {
        addDir(childRelative);
      } else {
        addFile(childRelative);
      }
    }
  }
  for (const file of PRODUCTION_FILES) {
    addFile(file);
  }
  for (const dir of PRODUCTION_DIRS) {
    addDir(dir);
  }
  // Deterministyczna kolejność wpisów.
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return entries;
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const version = manifest.version;
  const entries = collectProductionEntries();

  fs.mkdirSync(DIST, { recursive: true });

  const targets = [
    { file: 'wyciagnij-wideo-chromium-' + version + '.zip' },
    { file: 'wyciagnij-wideo-firefox-' + version + '.zip' },
    { file: 'wyciagnij-wideo-safari-source-' + version + '.zip' }
  ];

  for (const target of targets) {
    const zipBuffer = buildZip(entries);
    const outPath = path.join(DIST, target.file);
    fs.writeFileSync(outPath, zipBuffer);
    console.log('OK  dist/' + target.file + '  (' + zipBuffer.length + ' B, ' + entries.length + ' plików)');
  }

  console.log('\nZawartość każdej paczki:');
  for (const entry of entries) {
    console.log('  ' + entry.name + '  (' + entry.data.length + ' B)');
  }
  console.log('\nUwaga: pakiet Safari to źródło do konwersji przez');
  console.log('xcrun safari-web-extension-converter (macOS/Xcode) — patrz README.md.');
}

main();
