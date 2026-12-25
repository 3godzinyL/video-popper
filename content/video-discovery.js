/**
 * Wyciągnij wideo — content/video-discovery.js
 *
 * Odpowiedzialność:
 *  1. Czyste funkcje oceny kandydatów (scoring) — deterministyczne,
 *     testowalne bez DOM (uruchamiane w Node.js w testach jednostkowych).
 *  2. Warstwa DOM: wyszukiwanie elementów <video> w dokumencie oraz
 *     w zagnieżdżonych OTWARTYCH Shadow DOM, obserwacja dynamicznych zmian
 *     (MutationObserver + zdarzenia medialne + ResizeObserver).
 *
 * Zamknięty Shadow DOM (mode: "closed") jest nieosiągalny dla content
 * scripts — to udokumentowane ograniczenie techniczne. Moduł NIE podmienia
 *globalAttachShadow (żadnego monkey-patchingu).
 *
 * API: globalThis.WW.VideoDiscovery / module.exports (Node).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.WW = root.WW || {};
  root.WW.VideoDiscovery = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ------------------------------------------------------------------
  // Stałe progowe (udokumentowane w README).
  // ------------------------------------------------------------------
  var MIN_RENDERED_WIDTH = 160;   // poniżej: kara w punktacji (miniatura)
  var MIN_RENDERED_HEIGHT = 90;
  var AREA_CAP = 1280 * 720;      // punktacja wielkości filmu nasyca się w 720p
  var SCORE_PLAYING = 400;
  var SCORE_PAUSED = 40;
  var SCORE_ENDED_PENALTY = -150;
  var SCORE_READY_STATE = { 4: 60, 3: 40, 2: 20, 1: 0 };
  var SCORE_VISIBILITY_WEIGHT = 300;  // proporcja widocznej części w viewport
  var SCORE_AREA_WEIGHT = 250;
  var SCORE_OFFSCREEN_PENALTY = -100;
  var SCORE_THUMBNAIL_PENALTY = -200;
  var SCORE_PIP_ACTIVE = 5000;
  var SCORE_LAST_CHOSEN = 150;
  var SCORE_BLOCKED_PENALTY = -10000;
  var SCORE_NOT_VISIBLE = -1000;
  var SCORE_LOADING_PENALTY = -500;

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }

  /**
   * Pole przecięcia prostokąta filmu z viewportem (px²).
   * rect: {left, top, width, height}; viewport: {width, height}.
   * Czysta funkcja — używana też przez testy jednostkowe.
   */
  function computeViewportIntersectionArea(rect, viewport) {
    if (!rect || !viewport) {
      return 0;
    }
    var left = Math.max(rect.left, 0);
    var top = Math.max(rect.top, 0);
    var right = Math.min(rect.left + rect.width, viewport.width);
    var bottom = Math.min(rect.top + rect.height, viewport.height);
    var width = right - left;
    var height = bottom - top;
    if (width <= 0 || height <= 0) {
      return 0;
    }
    return width * height;
  }

  /**
   * Deterministyczna ocena pojedynczego kandydata.
   *
   * metrics: {
   *   isConnected, readyState, paused, ended,
   *   renderedWidth, renderedHeight,
   *   visible (łańcuch stylów: display/visibility/opacity),
   *   viewportWidth, viewportHeight, intersectionArea,
   *   isPipActive, isLastChosen, disablePictureInPicture,
   *   domIndex
   * }
   *
   * Zwraca: { score: number, eligible: boolean, reason: string|null }
   *  - eligible=false oznacza, że NIE WOLNO teraz wywołać
   *    requestPictureInPicture() z powodu `reason`
   *    ('disconnected' | 'not-visible' | 'loading' | 'pip-blocked').
   *  - Kolejność wyboru i tak determinuje `score` (funkcja czysta).
   */
  function scoreCandidate(metrics) {
    var m = metrics || {};
    if (!m.isConnected) {
      return { score: -1, eligible: false, reason: 'disconnected' };
    }
    var score = 0;
    var eligible = true;
    var reason = null;

    if (m.visible === false) {
      // Ukryty film (display:none / visibility:hidden / opacity:0 w łańcuchu
      // przodków) nigdy nie jest kandydatem.
      return { score: SCORE_NOT_VISIBLE, eligible: false, reason: 'not-visible' };
    }

    var renderedWidth = Number(m.renderedWidth) || 0;
    var renderedHeight = Number(m.renderedHeight) || 0;
    var renderedArea = renderedWidth * renderedHeight;

    // 1. Faktyczne odtwarzanie i stan ended/paused.
    var readyState = Number(m.readyState) || 0;
    if (!m.paused && !m.ended && readyState >= 2) {
      score += SCORE_PLAYING;
    } else if (m.ended) {
      score += SCORE_ENDED_PENALTY;
    } else {
      score += SCORE_PAUSED;
    }

    // 2. readyState.
    if (readyState < 1) {
      eligible = false;
      reason = 'loading';
      score += SCORE_LOADING_PENALTY;
    } else {
      score += SCORE_READY_STATE[readyState] || 0;
    }

    // 3. Rozmiar filmu (nasyca się w 720p).
    score += Math.round(SCORE_AREA_WEIGHT * Math.min(renderedArea / AREA_CAP, 1));

    // 4. Widoczność w viewport (przecięcie).
    var intersectionArea = Number(m.intersectionArea) || 0;
    var visibilityRatio = renderedArea > 0 ? clamp(intersectionArea / renderedArea, 0, 1) : 0;
    score += Math.round(SCORE_VISIBILITY_WEIGHT * visibilityRatio);
    if (intersectionArea <= 0) {
      score += SCORE_OFFSCREEN_PENALTY;
    }

    // 5. Miniatury i małe elementy.
    if (renderedWidth < MIN_RENDERED_WIDTH || renderedHeight < MIN_RENDERED_HEIGHT) {
      score += SCORE_THUMBNAIL_PENALTY;
    }

    // 6. Aktualny element PiP — drugie kliknięcie ma go zamykać.
    if (m.isPipActive) {
      score += SCORE_PIP_ACTIVE;
    }

    // 7. Element ostatnio wybrany przez użytkownika (ciągłość wyboru).
    if (m.isLastChosen) {
      score += SCORE_LAST_CHOSEN;
    }

    // 8. Blokada strony (disablepictureinpicture) — NIE obchodzimy jej.
    if (m.disablePictureInPicture) {
      eligible = false;
      if (reason === null) {
        reason = 'pip-blocked';
      }
      score += SCORE_BLOCKED_PENALTY;
    }

    return { score: score, eligible: eligible, reason: reason };
  }

  /**
   * Deterministyczny komparator kandydatów.
   * candidate: { score, playing, area, domIndex }
   * Kolejność: score malejąco -> playing najpierw -> większy obszar ->
   * niższy indeks w kolejności DOM. Nigdy nie zależy od „pierwszego
   * elementu DOM” jako jedynego kryterium.
   */
  function compareCandidates(a, b) {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    var aPlaying = a.playing ? 1 : 0;
    var bPlaying = b.playing ? 1 : 0;
    if (bPlaying !== aPlaying) {
      return bPlaying - aPlaying;
    }
    if (b.area !== a.area) {
      return b.area - a.area;
    }
    return (a.domIndex || 0) - (b.domIndex || 0);
  }

  /**
   * Wybiera najlepszego kandydata z listy.
   * candidates: Array<{video, score, eligible, reason, playing, area, domIndex}>
   * Zwraca najlepszego kandydata albo null dla pustej listy.
   * Deterministyczne: sortuje kopię pełnym komparatorem.
   */
  function pickBestCandidate(candidates) {
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return null;
    }
    var sorted = candidates.slice().sort(compareCandidates);
    return sorted[0];
  }

  // ------------------------------------------------------------------
  // Warstwa DOM (wymaga przeglądarki; parametry win/doc wstrzykiwane).
  // ------------------------------------------------------------------

  /**
   * Zbiera elementy <video> w kolejności drzewa, wchodząc rekurencyjnie
   * w otwarte Shadow DOM. Działa na prawdziwym DOM i na atrapach w testach
   * (potrzebuje tylko: node.children, node.shadowRoot, node.tagName).
   * Zwraca Array<{video, domIndex}>.
   */
  function collectVideos(rootNode) {
    var out = [];
    var index = 0;
    var visited = typeof WeakSet === 'function' ? new WeakSet() : null;

    function walk(node) {
      if (!node) {
        return;
      }
      if (visited) {
        if (visited.has(node)) {
          return;
        }
        visited.add(node);
      }
      if (node.tagName === 'VIDEO') {
        out.push({ video: node, domIndex: index });
        index++;
      }
      // Otwarty Shadow DOM: wchodzimy do środka (zamknięty jest nieosiągalny).
      var shadow = node.shadowRoot;
      if (shadow) {
        var shadowChildren = shadow.children || [];
        for (var s = 0; s < shadowChildren.length; s++) {
          walk(shadowChildren[s]);
        }
      }
      var children = node.children || [];
      for (var i = 0; i < children.length; i++) {
        walk(children[i]);
      }
    }

    walk(rootNode);
    return out;
  }

  /**
   * Czy element jest widoczny z punktu widzenia stylów (łańcuch przodków).
   * Nie uwzględnia pozycji poza viewportem od tego jest przecięcie.
   */
  function isElementVisible(el, win) {
    try {
      var rect = el.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        return false;
      }
      var node = el;
      var depth = 0;
      while (node && node.nodeType === 1 && depth < 100) {
        var style = win.getComputedStyle(node);
        if (style) {
          if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
            return false;
          }
          // opacity: 0 (z małym marginesem) traktujemy jako ukrycie.
          var opacity = parseFloat(style.opacity);
          if (!isNaN(opacity) && opacity < 0.05) {
            return false;
          }
        }
        node = node.parentElement || (node.getRootNode && node.getRootNode().host) || null;
        depth++;
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  /** Aktualny rozmiar viewportu (layout) w px. */
  function getViewportSize(win) {
    try {
      var docEl = win.document.documentElement;
      return {
        width: win.innerWidth || (docEl && docEl.clientWidth) || 0,
        height: win.innerHeight || (docEl && docEl.clientHeight) || 0
      };
    } catch (e) {
      return { width: 0, height: 0 };
    }
  }

  /** Buduje metryki kandydaca dla elementu <video>. */
  function buildMetrics(video, domIndex, ctx) {
    var win = ctx.win;
    var rect;
    try {
      rect = video.getBoundingClientRect();
    } catch (e) {
      rect = { left: 0, top: 0, width: 0, height: 0 };
    }
    var viewport = ctx.viewport || getViewportSize(win);
    var pipElement = null;
    try {
      pipElement = win.document.pictureInPictureElement || null;
    } catch (e) {
      pipElement = null;
    }
    return {
      isConnected: video.isConnected !== false,
      readyState: Number(video.readyState) || 0,
      paused: !!video.paused,
      ended: !!video.ended,
      renderedWidth: rect.width,
      renderedHeight: rect.height,
      visible: isElementVisible(video, win),
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      intersectionArea: computeViewportIntersectionArea(rect, viewport),
      isPipActive: pipElement === video,
      isLastChosen: ctx.lastChosen === video,
      disablePictureInPicture: !!video.disablePictureInPicture,
      domIndex: domIndex
    };
  }

  /**
   * Tworzy kontroler wyszukiwania wideo dla okna (ramki).
   * Observerzy i nasłuchiwacze powstają RAZ (nie przy każdym ruchu myszy).
   *
   * options: { win, onChange(reason) }
   * Zwraca: {
   *   getCandidates(), refresh(reason), setLastChosen(video),
   *   getVideoDomIndex(video), destroy()
   * }
   */
  function createDiscoveryController(options) {
    var win = options.win;
    var doc = win.document;
    var onChange = typeof options.onChange === 'function' ? options.onChange : function () {};
    var lastChosen = null;
    var destroyed = false;
    var cachedCandidates = [];
    var cachedDomIndex = new Map(); // video -> domIndex
    var observedRoots = typeof WeakSet === 'function' ? new WeakSet() : null;
    var observedVideos = typeof WeakSet === 'function' ? new WeakSet() : null;
    var debounceTimer = null;
    var DEBOUNCE_MS = 250;

    var mutationObserver = null;
    var resizeObserver = null;
    var mediaEvents = ['play', 'pause', 'ended', 'emptied', 'loadedmetadata', 'loadeddata', 'durationchange'];

    function scheduleRefresh(reason) {
      if (destroyed) {
        return;
      }
      if (debounceTimer !== null) {
        win.clearTimeout(debounceTimer);
      }
      debounceTimer = win.setTimeout(function () {
        debounceTimer = null;
        refreshNow(reason);
      }, DEBOUNCE_MS);
    }

    function observeRoot(node) {
      if (!mutationObserver || !observedRoots || !node) {
        return;
      }
      if (observedRoots.has(node)) {
        return;
      }
      try {
        mutationObserver.observe(node, { childList: true, subtree: true });
        observedRoots.add(node);
      } catch (e) {
        // Niektóre korzenie mogą nie być obserwowalne — pomijamy je.
      }
    }

    function observeVideo(video) {
      if (!resizeObserver || !observedVideos) {
        return;
      }
      if (observedVideos.has(video)) {
        return;
      }
      try {
        resizeObserver.observe(video);
        observedVideos.add(video);
      } catch (e) {
        // jw.
      }
    }

    /** Pełne, synchroniczne odświeżenie listy kandydatów. */
    function refreshNow(reason) {
      if (destroyed) {
        return;
      }
      var collected;
      try {
        collected = collectVideos(doc);
      } catch (e) {
        collected = [];
      }
      var viewport = getViewportSize(win);
      var candidates = [];
      cachedDomIndex = new Map();
      for (var i = 0; i < collected.length; i++) {
        var entry = collected[i];
        var video = entry.video;
        var domIndex = entry.domIndex;
        cachedDomIndex.set(video, domIndex);
        observeVideo(video);
        var metrics;
        try {
          metrics = buildMetrics(video, domIndex, { win: win, viewport: viewport, lastChosen: lastChosen });
        } catch (e) {
          continue;
        }
        var scored = scoreCandidate(metrics);
        candidates.push({
          video: video,
          domIndex: domIndex,
          score: scored.score,
          eligible: scored.eligible,
          reason: scored.reason,
          playing: !video.paused && !video.ended,
          area: metrics.renderedWidth * metrics.renderedHeight,
          metrics: metrics
        });
        // Obserwuj także otwarte shadow rooty napotkane po drodze.
      }
      observeDiscoveredShadowRoots(doc, observeRoot);
      cachedCandidates = candidates;
      onChange(reason || 'refresh');
    }

    function onMediaEvent(event) {
      // Zdarzenia medialne przechwycone w fazie capture — działają także
      // dla filmów w otwartych Shadow DOM (zdarzenia kompozytowe).
      var target = event && event.target;
      if (!target || target.tagName !== 'VIDEO') {
        return;
      }
      scheduleRefresh('media:' + event.type);
    }

    // Inicjalizacja observerów (jednorazowo).
    try {
      mutationObserver = new win.MutationObserver(function () {
        scheduleRefresh('mutation');
      });
      observeRoot(doc.documentElement || doc);
    } catch (e) {
      mutationObserver = null;
    }
    try {
      if (typeof win.ResizeObserver === 'function') {
        resizeObserver = new win.ResizeObserver(function () {
          scheduleRefresh('resize');
        });
      }
    } catch (e) {
      resizeObserver = null;
    }
    for (var i = 0; i < mediaEvents.length; i++) {
      try {
        doc.addEventListener(mediaEvents[i], onMediaEvent, true);
      } catch (e) {
        // ignoruj pojedyncze nieobsługiwane zdarzenia
      }
    }

    // Pierwsze skanowanie.
    refreshNow('init');

    return {
      getCandidates: function () {
        // Odfiltruj odłączone elementy bez pełnego skanowania.
        cachedCandidates = cachedCandidates.filter(function (c) {
          return c.video.isConnected !== false;
        });
        return cachedCandidates;
      },
      refresh: function (reason) {
        scheduleRefresh(reason || 'manual');
      },
      refreshNow: refreshNow,
      setLastChosen: function (video) {
        lastChosen = video || null;
      },
      getLastChosen: function () {
        return lastChosen;
      },
      getVideoDomIndex: function (video) {
        return cachedDomIndex.has(video) ? cachedDomIndex.get(video) : -1;
      },
      destroy: function () {
        destroyed = true;
        if (debounceTimer !== null) {
          win.clearTimeout(debounceTimer);
          debounceTimer = null;
        }
        if (mutationObserver) {
          try {
            mutationObserver.disconnect();
          } catch (e) {
            // ignoruj
          }
          mutationObserver = null;
        }
        if (resizeObserver) {
          try {
            resizeObserver.disconnect();
          } catch (e) {
            // ignoruj
          }
          resizeObserver = null;
        }
        for (var j = 0; j < mediaEvents.length; j++) {
          try {
            doc.removeEventListener(mediaEvents[j], onMediaEvent, true);
          } catch (e) {
            // ignoruj
          }
        }
        cachedCandidates = [];
        cachedDomIndex = new Map();
      }
    };
  }

  /** Obserwuje wszystkie otwarte shadow rooty w drzewie dokumentu. */
  function observeDiscoveredShadowRoots(rootNode, observeRoot) {
    var visited = typeof WeakSet === 'function' ? new WeakSet() : null;
    function walk(node) {
      if (!node) {
        return;
      }
      if (visited) {
        if (visited.has(node)) {
          return;
        }
        visited.add(node);
      }
      if (node.shadowRoot) {
        observeRoot(node.shadowRoot);
        walk(node.shadowRoot.children ? { children: node.shadowRoot.children } : null);
        var shadowChildren = node.shadowRoot.children || [];
        for (var s = 0; s < shadowChildren.length; s++) {
          walk(shadowChildren[s]);
        }
      }
      var children = node.children || [];
      for (var i = 0; i < children.length; i++) {
        walk(children[i]);
      }
    }
    walk(rootNode);
  }

  return {
    MIN_RENDERED_WIDTH: MIN_RENDERED_WIDTH,
    MIN_RENDERED_HEIGHT: MIN_RENDERED_HEIGHT,
    computeViewportIntersectionArea: computeViewportIntersectionArea,
    scoreCandidate: scoreCandidate,
    compareCandidates: compareCandidates,
    pickBestCandidate: pickBestCandidate,
    collectVideos: collectVideos,
    isElementVisible: isElementVisible,
    getViewportSize: getViewportSize,
    buildMetrics: buildMetrics,
    createDiscoveryController: createDiscoveryController
  };
});
