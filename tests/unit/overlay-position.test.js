/**
 * Testy jednostkowe: pozycjonowanie przycisku nakładki (overlay-ui.js).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const OverlayUi = require('../../content/overlay-ui.js');

const VIEWPORT = { width: 1920, height: 1080, offsetLeft: 0, offsetTop: 0 };
const SIZE = { width: 120, height: 30 };
const RECT = { left: 100, top: 50, width: 640, height: 360 };

test('domyślna pozycja to top-right', () => {
  const p = OverlayUi.positionForRect(RECT, 'top-right', SIZE, VIEWPORT);
  assert.deepEqual(p, { x: 100 + 640 - 120 - 8, y: 50 + 8 });
});

test('top-left', () => {
  const p = OverlayUi.positionForRect(RECT, 'top-left', SIZE, VIEWPORT);
  assert.deepEqual(p, { x: 108, y: 58 });
});

test('bottom-right', () => {
  const p = OverlayUi.positionForRect(RECT, 'bottom-right', SIZE, VIEWPORT);
  assert.deepEqual(p, { x: 612, y: 50 + 360 - 30 - 8 });
});

test('bottom-left', () => {
  const p = OverlayUi.positionForRect(RECT, 'bottom-left', SIZE, VIEWPORT);
  assert.deepEqual(p, { x: 108, y: 372 });
});

test('nieznana pozycja fallbackuje do top-right', () => {
  const a = OverlayUi.positionForRect(RECT, 'middle', SIZE, VIEWPORT);
  const b = OverlayUi.positionForRect(RECT, 'top-right', SIZE, VIEWPORT);
  assert.deepEqual(a, b);
});

test('clamping: film wystaje poza prawą krawędź viewportu', () => {
  const rect = { left: 1800, top: 100, width: 640, height: 360 };
  const p = OverlayUi.positionForRect(rect, 'top-right', SIZE, VIEWPORT);
  assert.ok(p.x + SIZE.width <= VIEWPORT.width, 'przycisk mieści się w viewport: ' + p.x);
  assert.ok(p.x >= 0);
});

test('clamping: film wystaje poza górną krawędź (scroll w dół)', () => {
  const rect = { left: 100, top: -200, width: 640, height: 360 };
  const p = OverlayUi.positionForRect(rect, 'top-right', SIZE, VIEWPORT);
  assert.ok(p.y >= 0, 'y nie może być ujemne: ' + p.y);
});

test('visualViewport offsety są odejmowane', () => {
  const shifted = { width: 1920, height: 1000, offsetLeft: 0, offsetTop: 20 };
  const base = OverlayUi.positionForRect(RECT, 'top-left', SIZE, VIEWPORT);
  const withOffset = OverlayUi.positionForRect(RECT, 'top-left', SIZE, shifted);
  assert.equal(withOffset.y, base.y - 20);
});

test('clamping po korekcie offsetu visualViewport', () => {
  // Film nisko + duży offset -> wynik nadal w widocznym obszarze.
  const shifted = { width: 1920, height: 1000, offsetLeft: 0, offsetTop: 500 };
  const p = OverlayUi.positionForRect(RECT, 'top-left', SIZE, shifted);
  assert.ok(p.y >= 0, 'y nie może być ujemne: ' + p.y);
});

test('wyniki są całkowite', () => {
  const p = OverlayUi.positionForRect({ left: 100.4, top: 50.6, width: 640.2, height: 360.7 }, 'top-right', SIZE, VIEWPORT);
  assert.equal(Number.isInteger(p.x), true);
  assert.equal(Number.isInteger(p.y), true);
});
