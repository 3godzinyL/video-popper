/**
 * Testy jednostkowe: protokół koordynacji ramek
 * (background.js — wybór ramki; content/frame-coordinator.js — raport).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Background = require('../../background.js');
const FrameCoordinator = require('../../content/frame-coordinator.js');

// --- background: isValidScoreReport ----------------------------------------

test('isValidScoreReport — poprawne raporty', () => {
  assert.equal(
    Background.isValidScoreReport({ type: 'ww:report-score', score: 120, hasVideo: true, isPipHere: false }),
    true
  );
  assert.equal(
    Background.isValidScoreReport({ type: 'ww:report-score', score: null, hasVideo: false, isPipHere: false }),
    true
  );
});

test('isValidScoreReport — odrzuca śmieci', () => {
  assert.equal(Background.isValidScoreReport(null), false);
  assert.equal(Background.isValidScoreReport({}), false);
  assert.equal(Background.isValidScoreReport({ type: 'inny', score: 1, hasVideo: true, isPipHere: false }), false);
  assert.equal(
    Background.isValidScoreReport({ type: 'ww:report-score', score: NaN, hasVideo: true, isPipHere: false }),
    false
  );
  assert.equal(
    Background.isValidScoreReport({ type: 'ww:report-score', score: 1, hasVideo: 'tak', isPipHere: false }),
    false
  );
});

// --- background: pickBestFrameReport ---------------------------------------

function report(frameId, score, hasVideo, isPipHere) {
  return { frameId: frameId, score: score, hasVideo: hasVideo, isPipHere: isPipHere };
}

test('pickBestFrameReport — pusta lista to null', () => {
  assert.equal(Background.pickBestFrameReport([]), null);
  assert.equal(Background.pickBestFrameReport(null), null);
});

test('pickBestFrameReport — najwyższy wynik wygrywa', () => {
  const best = Background.pickBestFrameReport([
    report(0, 100, true, false),
    report(5, 900, true, false),
    report(9, 400, true, false)
  ]);
  assert.equal(best.frameId, 5);
});

test('pickBestFrameReport — remis: niższy frameId (ramka główna) wygrywa', () => {
  const best = Background.pickBestFrameReport([
    report(7, 500, true, false),
    report(0, 500, true, false),
    report(3, 500, true, false)
  ]);
  assert.equal(best.frameId, 0);
});

test('pickBestFrameReport — ramka z aktywnym PiP ma bezwzględne pierwszeństwo', () => {
  const best = Background.pickBestFrameReport([
    report(0, 5000, true, false),
    report(4, 10, false, true)
  ]);
  assert.equal(best.frameId, 4);
});

test('pickBestFrameReport — aktywne PiP w wielu ramkach: najniższy frameId', () => {
  const best = Background.pickBestFrameReport([
    report(9, null, false, true),
    report(2, null, false, true)
  ]);
  assert.equal(best.frameId, 2);
});

test('pickBestFrameReport — brak kandydatów: ramka główna pokaże komunikat', () => {
  const best = Background.pickBestFrameReport([
    report(3, null, false, false),
    report(0, null, false, false)
  ]);
  assert.equal(best.frameId, 0);
});

test('pickBestFrameReport — brak kandydatów i brak ramki głównej: najniższy frameId', () => {
  const best = Background.pickBestFrameReport([
    report(8, null, false, false),
    report(2, null, false, false)
  ]);
  assert.equal(best.frameId, 2);
});

test('pickBestFrameReport — wyniki nie są modyfikowane (czysta funkcja)', () => {
  const input = [report(1, 100, true, false), report(2, 200, true, false)];
  const copy = JSON.parse(JSON.stringify(input));
  Background.pickBestFrameReport(input);
  assert.deepEqual(input, copy);
});

// --- frame-coordinator: funkcje czyste -------------------------------------

test('isValidInvokeMessage', () => {
  assert.equal(FrameCoordinator.isValidInvokeMessage({ type: 'ww:invoke-toggle' }), true);
  assert.equal(FrameCoordinator.isValidInvokeMessage({ type: 'ww:invoke-toggle-broadcast' }), true);
  assert.equal(FrameCoordinator.isValidInvokeMessage({ type: 'ww:report-score' }), false);
  assert.equal(FrameCoordinator.isValidInvokeMessage(null), false);
  assert.equal(FrameCoordinator.isValidInvokeMessage('ww:invoke-toggle'), false);
});

test('buildScoreReport — kandydat istnieje', () => {
  const r = FrameCoordinator.buildScoreReport({ score: 555 }, false);
  assert.deepEqual(r, { type: 'ww:report-score', score: 555, hasVideo: true, isPipHere: false });
});

test('buildScoreReport — brak kandydata', () => {
  const r = FrameCoordinator.buildScoreReport(null, true);
  assert.deepEqual(r, { type: 'ww:report-score', score: null, hasVideo: false, isPipHere: true });
});

test('buildScoreReport — NaN nie przechodzi', () => {
  const r = FrameCoordinator.buildScoreReport({ score: NaN }, false);
  assert.equal(r.hasVideo, false);
  assert.equal(r.score, null);
});

test('reportsEqual', () => {
  const a = { score: 10, hasVideo: true, isPipHere: false };
  const b = { score: 10, hasVideo: true, isPipHere: false };
  const c = { score: 11, hasVideo: true, isPipHere: false };
  assert.equal(FrameCoordinator.reportsEqual(a, b), true);
  assert.equal(FrameCoordinator.reportsEqual(a, c), false);
  assert.equal(FrameCoordinator.reportsEqual(a, null), false);
});

test('stałe protokołu są zgodne między background i frame-coordinator', () => {
  assert.equal(Background.MSG_REPORT_SCORE, FrameCoordinator.MSG_REPORT_SCORE);
  assert.equal(Background.MSG_INVOKE_TOGGLE, FrameCoordinator.MSG_INVOKE_TOGGLE);
  assert.equal(Background.MSG_INVOKE_BROADCAST, FrameCoordinator.MSG_INVOKE_BROADCAST);
});
