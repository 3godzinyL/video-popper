/**
 * Wyciągnij wideo — content/bootstrap.js
 *
 * Odpowiedzialność: inicjalcja content scriptu w ramce (głównej i każdym
 * iframe), spięcie modułów: discovery -> scoring -> overlay -> pip ->
 * frame-coordinator. Jedyny punkt wejścia.
 *
 * Double-init guard: nawet jeśli skrypt zostanie wstrzyknięty dwukrotnie
 * (np. przyszła iniekcja programowa), druga inicjalizacja jest ignorowana —
 * poprawka błędu z pierwotnej wersji, która potrafiła uruchomić nasłuch
 * dwukrotnie.
 */
(function (root) {
  'use strict';

  // --- Strażnik podwójnej inicjalizacji ------------------------------
  var INIT_FLAG = '__WYCIagnijWideoInitialized__';
  if (root[INIT_FLAG]) {
    return;
  }
  root[INIT_FLAG] = true;

  var WW = root.WW || {};
  var Settings = WW.Settings;
  var VideoDiscovery = WW.VideoDiscovery;
  var PipController = WW.PipController;
  var OverlayUi = WW.OverlayUi;
  var FrameCoordinator = WW.FrameCoordinator;
  if (!Settings || !VideoDiscovery || !PipController || !OverlayUi || !FrameCoordinator) {
    // Brak modułów oznacza błąd pakietu — zgłoś go raz, własnym komunikatem.
    try {
      console.error('[Wyciągnij wideo] Brak modułów content scriptu — sprawdź kolejność plików w manifest.json.');
    } catch (e) {
      // ignoruj
    }
    return;
  }

  var win = root;
  var doc = root.document;
  if (!doc) {
    return;
  }

  var api = Settings.getExtensionApi();
  if (!api || !api.runtime || !api.runtime.id) {
    // Kontekst rozszerzenia już unieważniony (przeładowanie) — nie startujemy.
    return;
  }

  // --- Tłumaczenia ----------------------------------------------------
  var FALLBACK_MESSAGES = {
    buttonLabel: '⧉ Wyciągnij wideo',
    buttonExitLabel: 'Zamknij PiP',
    toastNoVideo: 'Nie znaleziono filmu do wyświetlenia w oknie PiP.',
    toastNotSupported: 'Ta przeglądarka lub strona nie obsługuje obrazu w obrazie.',
    toastNotAllowed: 'Przeglądarka zablokowała okno PiP. Kliknij przycisk bezpośrednio na filmie.',
    toastBlocked: 'Ta strona blokuje obraz w obrazie dla tego filmu.',
    toastInvalidState: 'Film nie jest jeszcze gotowy do wyświetlenia w oknie PiP. Spróbuj ponownie za chwilę.',
    toastAborted: 'Otwarcie okna PiP zostało przerwane.',
    toastFailed: 'Nie udało się otworzyć okna PiP.'
  };

  function t(key) {
    try {
      if (api.i18n && typeof api.i18n.getMessage === 'function') {
        var message = api.i18n.getMessage(key);
        if (message) {
          return message;
        }
      }
    } catch (e) {
      // kontekst unieważniony — użyj fallbacku
    }
    return FALLBACK_MESSAGES[key] || key;
  }

  var NOTIFY_TO_MESSAGE_KEY = {
    'no-video': 'toastNoVideo',
    'not-supported': 'toastNotSupported',
    'not-allowed': 'toastNotAllowed',
    'pip-blocked': 'toastBlocked',
    'blocked': 'toastBlocked',
    'invalid-state': 'toastInvalidState',
    'aborted': 'toastAborted',
    'failed': 'toastFailed'
  };

  // --- Stan ramki -----------------------------------------------------
  var settings = Settings.normalizeSettings(null);
  var overlayAllowedHere = false;
  var overlay = null; // tworzone leniwie — zero śladu w DOM, gdy wyłączony
  var isTopFrame = true;
  try {
    isTopFrame = win.top === win;
  } catch (e) {
    isTopFrame = false; // cross-origin: i tak nie jesteśmy ramką główną
  }
  var destroyed = false;

  function notify(messageKey) {
    var overlayInstance = getOverlay();
    overlayInstance.showToast(t(NOTIFY_TO_MESSAGE_KEY[messageKey] || 'toastFailed'));
  }

  function getOverlay() {
    if (!overlay) {
      overlay = OverlayUi.createOverlayUi({
        win: win,
        t: t,
        onButtonClick: onOverlayButtonClick
      });
    }
    return overlay;
  }

  // --- Moduły ---------------------------------------------------------
  var discovery = VideoDiscovery.createDiscoveryController({
    win: win,
    onChange: function () {
      evaluateAndRender();
    }
  });

  var pipController = PipController.createPipController({
    win: win,
    notify: notify,
    onPipStateChange: function () {
      evaluateAndRender();
      scheduleScoreReport();
    }
  });

  var reporter = FrameCoordinator.createReporter({
    api: api,
    win: win,
    getReportData: function () {
      var best = getBestVisibleCandidate();
      return {
        score: best ? best.score : null,
        hasVideo: !!best,
        isPipHere: pipController.isPipActiveHere()
      };
    }
  });

  // --- Logika wyboru i renderowania ----------------------------------

  /** Kandydaci widoczni (bez ukrytych i odłączonych), posortowani oceną. */
  function getVisibleCandidates() {
    var all = discovery.getCandidates();
    var visible = [];
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      if (c.video.isConnected === false) {
        continue;
      }
      if (c.metrics && c.metrics.visible === false) {
        continue;
      }
      visible.push(c);
    }
    return visible;
  }

  function getBestVisibleCandidate() {
    return VideoDiscovery.pickBestCandidate(getVisibleCandidates());
  }

  /** Kandydat do wyświetlenia przycisku: widoczny, sensownych rozmiarów,
   *  przecinający viewport (albo aktualny element PiP). */
  function getOverlayCandidate() {
    var visible = getVisibleCandidates();
    var viewportVisible = [];
    var pipElement = pipController.getPipElement();
    for (var i = 0; i < visible.length; i++) {
      var c = visible[i];
      var m = c.metrics || {};
      var sizeOk =
        m.renderedWidth >= VideoDiscovery.MIN_RENDERED_WIDTH &&
        m.renderedHeight >= VideoDiscovery.MIN_RENDERED_HEIGHT;
      var inViewport = m.intersectionArea > 0;
      if ((sizeOk && inViewport) || c.video === pipElement) {
        viewportVisible.push(c);
      }
    }
    return VideoDiscovery.pickBestCandidate(viewportVisible);
  }

  function evaluateAndRender() {
    if (destroyed) {
      return;
    }
    var candidate = null;
    var showButton = false;
    if (overlayAllowedHere && pipController.isSupported()) {
      candidate = getOverlayCandidate();
      showButton = !!candidate;
    }
    if (!overlay && !showButton) {
      // Nakładki jeszcze nie ma i nie ma czego pokazywać — nie tworzymy DOM.
      return;
    }
    var pipElement = pipController.getPipElement();
    getOverlay().update({
      visible: showButton,
      video: candidate ? candidate.video : null,
      pipActive: !!(candidate && pipElement === candidate.video),
      position: settings.position
    });
  }

  function scheduleScoreReport() {
    reporter.scheduleReport();
  }

  // --- Interakcje użytkownika (ścieżka podstawowa: przycisk na filmie) --

  function onOverlayButtonClick(video) {
    // Wywoływane SYNCHRONICZNIE z handlera kliknięcia w przycisku.
    // Żadnych operacji asynchronicznych przed requestPictureInPicture().
    discovery.setLastChosen(video);
    pipController.toggle(video);
    evaluateAndRender();
    scheduleScoreReport();
  }

  // --- Ikona na pasku narzędzi / skrót klawiszowy ----------------------
  // Obsługa SYNCHRONICZNA wiadomości — bez await/timeout przed
  // requestPictureInPicture() (zachowanie user activation, patrz README).

  function handleInvokeToggle(isBroadcast) {
    if (destroyed) {
      return;
    }
    // 1. Drugie kliknięcie zawsze zamyka PiP aktywne w TEJ ramce.
    if (pipController.isPipActiveHere()) {
      pipController.exitPip();
      return;
    }
    // 2. Tryb awaryjny (broadcast): działa tylko ramka główna.
    if (isBroadcast && !isTopFrame) {
      return;
    }
    // 3. Świeży, synchroniczny wybór najlepszego kandydata.
    discovery.refreshNow('invoke');
    var best = getBestVisibleCandidate();
    if (!best) {
      if (!isBroadcast || isTopFrame) {
        notify('no-video');
      }
      return;
    }
    discovery.setLastChosen(best.video);
    if (!best.eligible && best.reason) {
      // Np. 'pip-blocked' lub 'loading' — czytelny komunikat zamiast wyjątku.
      pipController.toggleBest(null, best.reason);
    } else {
      pipController.toggleBest(best.video, null);
    }
    evaluateAndRender();
    scheduleScoreReport();
  }

  var removeInvokeListener = FrameCoordinator.addInvokeListener(api, function (msg) {
    handleInvokeToggle(msg.type === FrameCoordinator.MSG_INVOKE_BROADCAST);
  });

  // --- Ustawienia ------------------------------------------------------

  function applySettings(nextSettings) {
    settings = Settings.normalizeSettings(nextSettings);
    var hostname = '';
    try {
      hostname = (win.location && win.location.hostname) || '';
    } catch (e) {
      hostname = '';
    }
    overlayAllowedHere =
      settings.enabled && !Settings.isHostDisabled(hostname, settings.disabledHosts);
    if (overlay) {
      overlay.setPosition(settings.position);
    }
    evaluateAndRender();
  }

  Settings.loadSettings().then(applySettings, function () {
    applySettings(null);
  });
  var unsubscribeSettings = Settings.subscribeToSettingsChanges(function (next) {
    applySettings(next);
  });

  // --- SPA / bfcache ---------------------------------------------------

  function onPageShow() {
    // Powrót z bfcache lub nawigacja SPA — odśwież stan.
    discovery.refresh('pageshow');
    scheduleScoreReport();
  }
  try {
    win.addEventListener('pageshow', onPageShow, false);
  } catch (e) {
    // ignoruj
  }

  // Pierwsze renderowanie i raport.
  evaluateAndRender();
  reporter.reportNow();

  // --- Sprzątanie przy unieważnieniu kontekstu ------------------------

  function teardown() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    try {
      removeInvokeListener();
    } catch (e) {
      // ignoruj
    }
    try {
      unsubscribeSettings();
    } catch (e) {
      // ignoruj
    }
    try {
      win.removeEventListener('pageshow', onPageShow, false);
    } catch (e) {
      // ignoruj
    }
    try {
      reporter.destroy();
    } catch (e) {
      // ignoruj
    }
    try {
      pipController.destroy();
    } catch (e) {
      // ignoruj
    }
    try {
      discovery.destroy();
    } catch (e) {
      // ignoruj
    }
    if (overlay) {
      try {
        overlay.destroy();
      } catch (e) {
        // ignoruj
      }
      overlay = null;
    }
    try {
      delete root[INIT_FLAG];
    } catch (e) {
      root[INIT_FLAG] = false;
    }
  }

  // Rozpoznanie unieważnienia kontekstu rozszerzenia (np. aktualizacja):
  // reporter ustawia flagę; dodatkowa próba przy zdarzeniach strony.
  function checkContextAlive() {
    try {
      if (!api.runtime || !api.runtime.id) {
        teardown();
        return false;
      }
      return true;
    } catch (e) {
      teardown();
      return false;
    }
  }
  try {
    win.addEventListener('pagehide', function (event) {
      // pagehide z persisted=true oznacza bfcache — NIE sprzątamy.
      if (event && event.persisted) {
        return;
      }
      if (!checkContextAlive()) {
        return;
      }
    }, false);
  } catch (e) {
    // ignoruj
  }

  // Uchwyt diagnostyczny (bez wpływu na stronę — świat izolowany).
  root.WW.bootstrapState = {
    teardown: teardown,
    checkContextAlive: checkContextAlive
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
