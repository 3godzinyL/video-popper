/**
 * Testy jednostkowe: deterministyczny system oceny kandydatów
 * (content/video-discovery.js — funkcje czyste).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const VideoDiscovery = require('../../content/video-discovery.js');

function metrics(overrides) {
  return Object.assign(
    {
      isConnected: true,
      readyState: 4,
      paused: false,
      ended: false,
      renderedWidth: 640,
      renderedHeight: 360,
      visible: true,
      viewportWidth: 1920,
      viewportHeight: 1080,
      intersectionArea: 640 * 360,
      isPipActive: false,
      isLastChosen: false,
      disablePictureInPicture: false,
      domIndex: 0
    },
    overrides
  );
}

function candidate(overrides, domIndex) {
  const m = metrics(overrides);
  const scored = VideoDiscovery.scoreCandidate(m);
  return {
    video: { id: 'v' + (domIndex === undefined ? m.domIndex : domIndex) },
    domIndex: domIndex === undefined ? m.domIndex : domIndex,
    score: scored.score,
    eligible: scored.eligible,
    reason: scored.reason,
    playing: !m.paused && !m.ended,
    area: m.renderedWidth * m.renderedHeight,
    metrics: m
  };
}

test('grający, duży i widoczny film wygrywa z zatrzymanym', () => {
  const playing = candidate({ paused: false });
  const paused = candidate({ paused: true });
  const best = VideoDiscovery.pickBestCandidate([paused, playing]);
  assert.equal(best.video.id, 'v0');
  assert.ok(playing.score > paused.score);
});

test('ukryty film (visible=false) nie jest kandydatem', () => {
  const hidden = VideoDiscovery.scoreCandidate(metrics({ visible: false }));
  assert.equal(hidden.eligible, false);
  assert.equal(hidden.reason, 'not-visible');
  assert.ok(hidden.score < 0);
});

test('odłączony element jest dyskwalifikowany', () => {
  const gone = VideoDiscovery.scoreCandidate(metrics({ isConnected: false }));
  assert.equal(gone.eligible, false);
  assert.equal(gone.reason, 'disconnected');
});

test('film ended przegrywa z odtwarzanym', () => {
  const playing = VideoDiscovery.scoreCandidate(metrics({}));
  const ended = VideoDiscovery.scoreCandidate(metrics({ ended: true, paused: true }));
  assert.ok(playing.score > ended.score);
});

test('readyState 0 (brak metadanych) — niedopuszczalny, reason=loading', () => {
  const loading = VideoDiscovery.scoreCandidate(metrics({ readyState: 0, paused: true }));
  assert.equal(loading.eligible, false);
  assert.equal(loading.reason, 'loading');
});

test('disablePictureInPicture — NIE obchodzimy: eligible=false, reason=pip-blocked', () => {
  const blocked = VideoDiscovery.scoreCandidate(metrics({ disablePictureInPicture: true }));
  assert.equal(blocked.eligible, false);
  assert.equal(blocked.reason, 'pip-blocked');
  assert.ok(blocked.score < 0);
});

test('aktywny element PiP dominuje (drugie kliknięcie go zamyka)', () => {
  const normal = candidate({});
  const pipActive = candidate({ isPipActive: true, paused: true, renderedWidth: 320, renderedHeight: 180 }, 1);
  const best = VideoDiscovery.pickBestCandidate([normal, pipActive]);
  assert.equal(best.video.id, 'v1');
});

test('ostatnio wybrany element ma pierwszeństwo przy remisie', () => {
  const a = candidate({ domIndex: 0 }, 0);
  const b = candidate({ domIndex: 1, isLastChosen: true }, 1);
  const best = VideoDiscovery.pickBestCandidate([a, b]);
  assert.equal(best.video.id, 'v1');
});

test('miniatura jest ujemnie punktowana względem pełnego filmu', () => {
  const full = VideoDiscovery.scoreCandidate(metrics({}));
  const thumb = VideoDiscovery.scoreCandidate(
    metrics({ renderedWidth: 120, renderedHeight: 68, intersectionArea: 120 * 68 })
  );
  assert.ok(full.score > thumb.score);
  // Kara za miniaturę jest wyraźna (co najmniej 200 punktów różnicy).
  assert.ok(thumb.score <= full.score - 200, 'różnica: ' + (full.score - thumb.score));
});

test('film poza viewportem dostaje karę, ale pozostaje kandydatem', () => {
  const onscreen = VideoDiscovery.scoreCandidate(metrics({}));
  const offscreen = VideoDiscovery.scoreCandidate(metrics({ intersectionArea: 0 }));
  assert.ok(onscreen.score > offscreen.score);
  assert.equal(offscreen.eligible, true);
});

test('większe przecięcie z viewportem daje wyższy wynik', () => {
  const fully = VideoDiscovery.scoreCandidate(metrics({}));
  const half = VideoDiscovery.scoreCandidate(metrics({ intersectionArea: 640 * 180 }));
  assert.ok(fully.score > half.score);
});

test('determinizm: identyczne wejście -> identyczny wynik (100 powtórzeń)', () => {
  const listA = [candidate({ domIndex: 0 }, 0), candidate({ domIndex: 1, paused: true }, 1), candidate({ domIndex: 2 }, 2)];
  const listB = [candidate({ domIndex: 0 }, 0), candidate({ domIndex: 1, paused: true }, 1), candidate({ domIndex: 2 }, 2)];
  for (let i = 0; i < 100; i++) {
    const a = VideoDiscovery.pickBestCandidate(listA);
    const b = VideoDiscovery.pickBestCandidate(listB.slice().reverse());
    assert.equal(a.video.id, b.video.id);
  }
});

test('remis wyników: odtwarzany wygrywa, potem większy obszar, potem niższy domIndex', () => {
  // Identyczny score ensured through playing+area path of compareCandidates.
  const playingSmall = { score: 100, playing: true, area: 100, domIndex: 5 };
  const pausedBig = { score: 100, playing: false, area: 9999, domIndex: 1 };
  assert.equal(VideoDiscovery.compareCandidates(playingSmall, pausedBig) < 0, true);

  const big = { score: 100, playing: true, area: 500, domIndex: 9 };
  const small = { score: 100, playing: true, area: 100, domIndex: 1 };
  assert.equal(VideoDiscovery.compareCandidates(big, small) < 0, true);

  const earlier = { score: 100, playing: true, area: 100, domIndex: 1 };
  const later = { score: 100, playing: true, area: 100, domIndex: 7 };
  assert.equal(VideoDiscovery.compareCandidates(earlier, later) < 0, true);
});

test('pusta lista kandydatów -> null', () => {
  assert.equal(VideoDiscovery.pickBestCandidate([]), null);
  assert.equal(VideoDiscovery.pickBestCandidate(null), null);
});

test('computeViewportIntersectionArea — przecięcia', () => {
  const viewport = { width: 1000, height: 800 };
  assert.equal(
    VideoDiscovery.computeViewportIntersectionArea({ left: 0, top: 0, width: 100, height: 50 }, viewport),
    5000
  );
  // Częściowo poza prawą krawędzią.
  assert.equal(
    VideoDiscovery.computeViewportIntersectionArea({ left: 950, top: 0, width: 100, height: 50 }, viewport),
    2500
  );
  // Całkowicie poza ekranem.
  assert.equal(
    VideoDiscovery.computeViewportIntersectionArea({ left: 2000, top: 0, width: 100, height: 50 }, viewport),
    0
  );
  assert.equal(VideoDiscovery.computeViewportIntersectionArea(null, viewport), 0);
});

test('suma punktów jest liczbą całkowitą (pełna deterministyka)', () => {
  const s = VideoDiscovery.scoreCandidate(metrics({ renderedWidth: 333, renderedHeight: 217, intersectionArea: 12345 }));
  assert.equal(Number.isInteger(s.score), true);
});
