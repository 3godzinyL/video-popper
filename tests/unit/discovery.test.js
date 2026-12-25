/**
 * Testy jednostkowe: wyszukiwanie wideo (collectVideos) na atrapach DOM
 * oraz pozostałe czyste funkcje video-discovery.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const VideoDiscovery = require('../../content/video-discovery.js');

// ---------------------------------------------------------------------------
// Atrapy DOM: wystarczające interfejsy dla collectVideos
// (node.children, node.shadowRoot, node.tagName).
// ---------------------------------------------------------------------------

function el(tagName, children) {
  return { tagName: tagName, children: children || [], shadowRoot: null };
}

function shadowHost(tagName, shadowChildren, lightChildren) {
  const host = el(tagName, lightChildren || []);
  host.shadowRoot = { children: shadowChildren };
  return host;
}

test('collectVideos znajduje filmy w zwykłym drzewie', () => {
  const v1 = el('VIDEO');
  const v2 = el('VIDEO');
  const doc = el('#document', [el('HTML', [el('BODY', [el('DIV', [v1]), el('DIV', [v2])])])]);
  const found = VideoDiscovery.collectVideos(doc);
  assert.equal(found.length, 2);
  assert.equal(found[0].video, v1);
  assert.equal(found[1].video, v2);
  assert.equal(found[0].domIndex, 0);
  assert.equal(found[1].domIndex, 1);
});

test('collectVideos wchodzi w otwarty Shadow DOM', () => {
  const innerVideo = el('VIDEO');
  const hostNode = shadowHost('DIV', [el('SPAN', [innerVideo])]);
  const doc = el('#document', [el('HTML', [el('BODY', [hostNode])])]);
  const found = VideoDiscovery.collectVideos(doc);
  assert.equal(found.length, 1);
  assert.equal(found[0].video, innerVideo);
});

test('collectVideos obsługuje zagnieżdżone Shadow DOM (cień w cieniu)', () => {
  const deepVideo = el('VIDEO');
  const innerHost = shadowHost('SECTION', [deepVideo]);
  const outerHost = shadowHost('DIV', [innerHost]);
  const doc = el('#document', [el('HTML', [el('BODY', [outerHost])])]);
  const found = VideoDiscovery.collectVideos(doc);
  assert.equal(found.length, 1);
  assert.equal(found[0].video, deepVideo);
});

test('collectVideos: film w shadow i film w świetle — kolejność deterministyczna', () => {
  const lightVideo = el('VIDEO');
  const shadowVideo = el('VIDEO');
  const hostNode = shadowHost('DIV', [shadowVideo], [lightVideo]);
  const doc = el('#document', [el('HTML', [el('BODY', [hostNode])])]);
  const found1 = VideoDiscovery.collectVideos(doc);
  const found2 = VideoDiscovery.collectVideos(doc);
  assert.equal(found1.length, 2);
  // Kolejność drzewa: najpierw zawartość shadowRoot hosta, potem children.
  assert.deepEqual(
    found1.map((f) => f.video === shadowVideo ? 'shadow' : 'light'),
    found2.map((f) => f.video === shadowVideo ? 'shadow' : 'light')
  );
});

test('collectVideos: pusty dokument / brak dzieci', () => {
  assert.deepEqual(VideoDiscovery.collectVideos(el('#document')), []);
  assert.deepEqual(VideoDiscovery.collectVideos(null), []);
});

test('collectVideos: duplikat tego samego węzła nie jest liczony dwukrotnie', () => {
  const shared = el('VIDEO');
  const parentA = el('DIV', [shared]);
  const parentB = el('DIV', [shared]);
  const doc = el('#document', [el('HTML', [el('BODY', [parentA, parentB])])]);
  const found = VideoDiscovery.collectVideos(doc);
  assert.equal(found.length, 1);
});

test('progi rozmiaru są eksportowane i spójne', () => {
  assert.equal(VideoDiscovery.MIN_RENDERED_WIDTH, 160);
  assert.equal(VideoDiscovery.MIN_RENDERED_HEIGHT, 90);
});

test('buildMetrics działa na atrapie wideo (wstrzyknięte win)', () => {
  const fakeWin = {
    document: { pictureInPictureElement: null },
    innerWidth: 1280,
    innerHeight: 720,
    getComputedStyle: function () {
      return { display: 'block', visibility: 'visible', opacity: '1' };
    }
  };
  const fakeVideo = {
    isConnected: true,
    readyState: 4,
    paused: false,
    ended: false,
    disablePictureInPicture: false,
    getBoundingClientRect: function () {
      return { left: 100, top: 50, width: 640, height: 360 };
    },
    parentElement: null,
    nodeType: 1,
    getRootNode: function () {
      return { host: null };
    }
  };
  const m = VideoDiscovery.buildMetrics(fakeVideo, 0, { win: fakeWin, lastChosen: null });
  assert.equal(m.isConnected, true);
  assert.equal(m.renderedWidth, 640);
  assert.equal(m.intersectionArea, 640 * 360);
  assert.equal(m.visible, true);
  assert.equal(m.domIndex, 0);
});
