/**
 * Wyciągnij wideo — content/frame-coordinator.js
 *
 * Odpowiedzialność: koordynacja TEJ ramki z background i innymi ramkami.
 *
 * Protokół (wszystko lokalnie, w obrębie rozszerzenia — żadnej sieci):
 *  1. Ramka wysyła do background raport swojego najlepszego kandydata
 *     {type:'ww:report-score', score, hasVideo, isPipHere} — tylko gdy dane
 *     faktycznie się zmieniły (debounce). Background zna frameId nadawcy.
 *  2. Na kliknięcie ikony/skrótu background wybiera deterministycznie ramkę
 *     (patrz background.js: pickBestFrameReport) i wysyła do niej
 *     {type:'ww:invoke-toggle'} — ramka przełącza PiP SYNCHRONICZNIE
 *     w obsłudze wiadomości (bez operacji asynchronicznych przed
 *     requestPictureInPicture — zachowanie user activation w Firefox).
 *  3. Tryb awaryjny bez raportów: {type:'ww:invoke-toggle-broadcast'} —
 *     ramka główna przełącza własnego kandydata, pozostałe ramki tylko
 *     zamykają aktywne u siebie PiP (determinizm bez wyścigu kilku ramek).
 *
 * Każda ramka (także cross-origin iframe) ma WŁASNĄ instancję content
 * scriptu — żadna ramka nie sięga do DOM obcej domeny.
 *
 * API: globalThis.WW.FrameCoordinator / module.exports (Node).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.WW = root.WW || {};
  root.WW.FrameCoordinator = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Stałe protokołu — muszą być zgodne z background.js.
  var MSG_REPORT_SCORE = 'ww:report-score';
  var MSG_INVOKE_TOGGLE = 'ww:invoke-toggle';
  var MSG_INVOKE_BROADCAST = 'ww:invoke-toggle-broadcast';

  /** Walidacja wiadomości invoke (czysta funkcja, testowalna). */
  function isValidInvokeMessage(msg) {
    if (!msg || typeof msg !== 'object') {
      return false;
    }
    return msg.type === MSG_INVOKE_TOGGLE || msg.type === MSG_INVOKE_BROADCAST;
  }

  /**
   * Buduje raport wyniku dla background (czysta funkcja, testowalna).
   * best: {score} | null (najlepszy kandydat tej ramki)
   * isPipHere: boolean
   */
  function buildScoreReport(best, isPipHere) {
    var hasVideo = !!best && typeof best.score === 'number' && isFinite(best.score);
    return {
      type: MSG_REPORT_SCORE,
      score: hasVideo ? best.score : null,
      hasVideo: hasVideo,
      isPipHere: !!isPipHere
    };
  }

  /** Czy dwa raporty są identyczne (czysta funkcja, testowalna). */
  function reportsEqual(a, b) {
    if (!a || !b) {
      return false;
    }
    return a.score === b.score && a.hasVideo === b.hasVideo && a.isPipHere === b.isPipHere;
  }

  // ------------------------------------------------------------------
  // Warstwa rozszerzenia (wymaga API runtime; bez sieci).
  // ------------------------------------------------------------------

  /**
   * Tworzy reportera wyników dla tej ramki.
   * options: {
   *   api,                    // chrome/browser runtime
   *   win,                   // okno ramki
   *   getReportData() -> {score, hasVideo, isPipHere}
   * }
   * Zwraca: { reportNow(), scheduleReport(reason), destroy() }
   */
  function createReporter(options) {
    var api = options.api;
    var win = options.win;
    var getReportData = options.getReportData;
    var lastSent = null;
    var timer = null;
    var destroyed = false;
    var contextInvalidated = false;
    var REPORT_DEBOUNCE_MS = 400;

    function send(report) {
      if (contextInvalidated || destroyed) {
        return;
      }
      try {
        var maybePromise = api.runtime.sendMessage(report);
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(handleSendError);
        }
      } catch (e) {
        handleSendError(e);
      }
    }

    function handleSendError(error) {
      // "Extension context invalidated" — rozszerzenie zostało przeładowane;
      // zamykamy reportera, żeby nie zaśmiecać konsoli strony.
      var message = (error && error.message) || '';
      if (message.indexOf('Extension context invalidated') !== -1) {
        contextInvalidated = true;
      }
      // Inne błędy (np. background chwilowo nieaktywny w MV3) są oczekiwane
      // i nie wymagają działania — kolejny raport spróbuje ponownie.
    }

    function reportNow() {
      if (destroyed) {
        return;
      }
      var data;
      try {
        data = getReportData();
      } catch (e) {
        return;
      }
      var report = {
        type: MSG_REPORT_SCORE,
        score: data && typeof data.score === 'number' && isFinite(data.score) ? data.score : null,
        hasVideo: !!(data && data.hasVideo),
        isPipHere: !!(data && data.isPipHere)
      };
      if (reportsEqual(report, lastSent)) {
        return; // bez zmian — nie obciążamy background
      }
      lastSent = report;
      send(report);
    }

    function scheduleReport() {
      if (destroyed || contextInvalidated) {
        return;
      }
      if (timer !== null) {
        win.clearTimeout(timer);
      }
      timer = win.setTimeout(function () {
        timer = null;
        reportNow();
      }, REPORT_DEBOUNCE_MS);
    }

    function onPageHide() {
      // Ramka znika — wyczyść raport w background (best effort).
      lastSent = null;
      send({ type: MSG_REPORT_SCORE, score: null, hasVideo: false, isPipHere: false });
    }

    try {
      win.addEventListener('pagehide', onPageHide, false);
    } catch (e) {
      // ignoruj
    }

    return {
      reportNow: reportNow,
      scheduleReport: scheduleReport,
      isContextInvalidated: function () {
        return contextInvalidated;
      },
      destroy: function () {
        destroyed = true;
        if (timer !== null) {
          win.clearTimeout(timer);
          timer = null;
        }
        try {
          win.removeEventListener('pagehide', onPageHide, false);
        } catch (e) {
          // ignoruj
        }
      }
    };
  }

  /**
   * Rejestruje nasłuch wiadomości invoke z background.
   * handler(msg) jest wywoływany SYNCHRONICZNIE — bez żadnych obietnic
   * ani timeoutów po drodze (kluczowe dla user activation).
   * Zwraca funkcję wyrejestrowującą.
   */
  function addInvokeListener(api, handler) {
    function listener(msg, sender, sendResponse) {
      if (!isValidInvokeMessage(msg)) {
        return undefined;
      }
      try {
        handler(msg);
        if (typeof sendResponse === 'function') {
          sendResponse({ handled: true });
        }
      } catch (e) {
        // Błąd obsługi nie może wyciec do konsoli strony; background i tak
        // otrzyma odpowiedź z informacją.
        try {
          if (typeof sendResponse === 'function') {
            sendResponse({ handled: false, error: String(e && e.message) });
          }
        } catch (e2) {
          // ignoruj
        }
      }
      return false;
    }
    api.runtime.onMessage.addListener(listener);
    return function removeInvokeListener() {
      try {
        api.runtime.onMessage.removeListener(listener);
      } catch (e) {
        // kontekst unieważniony — ignoruj
      }
    };
  }

  return {
    MSG_REPORT_SCORE: MSG_REPORT_SCORE,
    MSG_INVOKE_TOGGLE: MSG_INVOKE_TOGGLE,
    MSG_INVOKE_BROADCAST: MSG_INVOKE_BROADCAST,
    isValidInvokeMessage: isValidInvokeMessage,
    buildScoreReport: buildScoreReport,
    reportsEqual: reportsEqual,
    createReporter: createReporter,
    addInvokeListener: addInvokeListener
  };
});
