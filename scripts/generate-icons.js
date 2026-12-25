#!/usr/bin/env node
/**
 * Wyciągnij wideo — scripts/generate-icons.js
 *
 * Generator ikon PNG 16/32/48/128 — czysty Node.js, bez zależności.
 * Zawiera własny, pełny enkoder PNG (sygnatura, IHDR, IDAT zlib, IEND)
 * oraz prosty rasterizer z antyaliasingiem (supersampling 4x).
 *
 * Użycie:  node scripts/generate-icons.js
 * Wynik:   icons/icon-16.png, icon-32.png, icon-48.png, icon-128.png
 * Skrypt na końcu sam weryfikuje poprawność zapisanych plików
 * (sygnatura PNG, IHDR, dekompresja IDAT, długość danych).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ---------------------------------------------------------------------------
// Enkoder PNG (RGBA 8-bit, bez przeplotu).
// ---------------------------------------------------------------------------

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crcBuffer]);
}

function encodePng(width, height, rgba) {
  // Idat: każdy wiersz poprzedzony bajtem filtra 0 (None).
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------------------------------------------------------------------------
// Rasterizer sceny ikony (współrzędne znormalizowane 0..1, Y w dół).
// ---------------------------------------------------------------------------

function insideRoundedRect(px, py, x0, y0, x1, y1, r) {
  if (px < x0 || px > x1 || py < y0 || py > y1) {
    return false;
  }
  const cx = px < x0 + r ? x0 + r : px > x1 - r ? x1 - r : px;
  const cy = py < y0 + r ? y0 + r : py > y1 - r ? y1 - r : py;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}

function insideTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function blend(dst, r, g, b, a) {
  // Klasyczne src-over na dst [r,g,b,a] (kanały 0..255).
  const sa = a / 255;
  const da = dst[3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) {
    dst[0] = 0; dst[1] = 0; dst[2] = 0; dst[3] = 0;
    return;
  }
  dst[0] = Math.round((r * sa + dst[0] * da * (1 - sa)) / outA);
  dst[1] = Math.round((g * sa + dst[1] * da * (1 - sa)) / outA);
  dst[2] = Math.round((b * sa + dst[2] * da * (1 - sa)) / outA);
  dst[3] = Math.round(outA * 255);
}

/**
 * Kolor piksela (x, y) w przestrzeni znormalizowanej 0..1.
 * Motyw ikony: ekran wideo z małym oknem PiP w prawym dolnym rogu.
 */
function sampleScene(px, py) {
  const dst = [0, 0, 0, 0];

  // Tło: zaokrąglony prostokąt z gradientem pionowym (granat).
  if (insideRoundedRect(px, py, 0.0, 0.0, 1.0, 1.0, 0.22)) {
    const t = py;
    const r = Math.round(lerp(31, 10, t));
    const g = Math.round(lerp(41, 16, t));
    const b = Math.round(lerp(55, 28, t));
    blend(dst, r, g, b, 255);
  } else {
    return dst; // przezroczysty róg
  }

  // Ekran wideo: biała zaokrąglona ramka.
  const screenOuter = insideRoundedRect(px, py, 0.13, 0.17, 0.87, 0.78, 0.11);
  const screenInner = insideRoundedRect(px, py, 0.205, 0.245, 0.795, 0.705, 0.055);
  if (screenOuter && !screenInner) {
    blend(dst, 249, 250, 251, 255);
  }

  // Trójkąt „play” wewnątrz ekranu.
  if (insideTriangle(px, py, 0.335, 0.315, 0.335, 0.615, 0.585, 0.465)) {
    blend(dst, 249, 250, 251, 255);
  }

  // Okno PiP: wypełniony niebieski prostokąt z białym obrysem,
  // nachodzący na prawy dolny róg ekranu.
  const pipOuter = insideRoundedRect(px, py, 0.485, 0.50, 0.895, 0.845, 0.075);
  const pipInner = insideRoundedRect(px, py, 0.525, 0.54, 0.855, 0.805, 0.045);
  if (pipOuter) {
    blend(dst, 249, 250, 251, 255);
  }
  if (pipInner) {
    blend(dst, 59, 130, 246, 255);
  }

  return dst;
}

/** Renderuje ikonę o zadanym rozmiarze z antyaliasingiem (supersampling). */
function renderIcon(size) {
  const SS = 4; // supersampling 4x4
  const big = size * SS;
  const bigBuf = Buffer.alloc(big * big * 4);
  for (let y = 0; y < big; y++) {
    const py = (y + 0.5) / big;
    for (let x = 0; x < big; x++) {
      const px = (x + 0.5) / big;
      const c = sampleScene(px, py);
      const idx = (y * big + x) * 4;
      bigBuf[idx] = c[0];
      bigBuf[idx + 1] = c[1];
      bigBuf[idx + 2] = c[2];
      bigBuf[idx + 3] = c[3];
    }
  }
  // Downsizing z uwzględnieniem alfą (uśrednianie w przestrzeni
  // z premnożonym alfą, potem rozpremnożenie).
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const idx = ((y * SS + sy) * big + (x * SS + sx)) * 4;
          const alpha = bigBuf[idx + 3] / 255;
          r += bigBuf[idx] * alpha;
          g += bigBuf[idx + 1] * alpha;
          b += bigBuf[idx + 2] * alpha;
          a += bigBuf[idx + 3];
        }
      }
      const n = SS * SS;
      const outA = a / n;
      const outIdx = (y * size + x) * 4;
      if (outA > 0) {
        const alphaSum = a / 255;
        out[outIdx] = Math.round(r / alphaSum);
        out[outIdx + 1] = Math.round(g / alphaSum);
        out[outIdx + 2] = Math.round(b / alphaSum);
        out[outIdx + 3] = Math.round(outA);
      } else {
        out[outIdx] = 0;
        out[outIdx + 1] = 0;
        out[outIdx + 2] = 0;
        out[outIdx + 3] = 0;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Zapis i samoweryfikacja.
// ---------------------------------------------------------------------------

function verifyPng(filePath, expectedSize) {
  const buf = fs.readFileSync(filePath);
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(filePath + ': błędna sygnatura PNG');
  }
  if (buf.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error(filePath + ': brak IHDR');
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== expectedSize || height !== expectedSize) {
    throw new Error(filePath + ': złe wymiary ' + width + 'x' + height);
  }
  if (buf[24] !== 8 || buf[25] !== 6) {
    throw new Error(filePath + ': oczekiwano RGBA 8-bit');
  }
  // Znajdź IDAT i sprawdź, że dane dają się zdekompresować do oczekiwanej
  // długości: (width*4 + 1) * height.
  let offset = 8;
  let idatData = null;
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') {
      idatData = buf.subarray(offset + 8, offset + 8 + length);
      break;
    }
    offset += 12 + length;
  }
  if (!idatData) {
    throw new Error(filePath + ': brak IDAT');
  }
  const raw = zlib.inflateSync(idatData);
  const expectedLength = (width * 4 + 1) * height;
  if (raw.length !== expectedLength) {
    throw new Error(filePath + ': IDAT dekompresuje się do ' + raw.length + ' bajtów, oczekiwano ' + expectedLength);
  }
  return { width, height, bytes: buf.length };
}

function main() {
  const iconsDir = path.join(__dirname, '..', 'icons');
  fs.mkdirSync(iconsDir, { recursive: true });
  const sizes = [16, 32, 48, 128];
  for (const size of sizes) {
    const rgba = renderIcon(size);
    const png = encodePng(size, size, rgba);
    const filePath = path.join(iconsDir, 'icon-' + size + '.png');
    fs.writeFileSync(filePath, png);
    const info = verifyPng(filePath, size);
    console.log('OK  ' + path.relative(process.cwd(), filePath) +
      '  ' + info.width + 'x' + info.height + '  ' + info.bytes + ' B');
  }
  console.log('Wszystkie ikony wygenerowane i zweryfikowane.');
}

main();
