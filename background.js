/**
 * Wyciągnij wideo — background.js
 *
 * Modularny background MV3:
 *  - Chromium: service worker (manifest.background.service_worker)
 *  - Firefox/Safari: event page (manifest.background.scripts)
 *
 * Odpowiedzialność:
 *  1. Inicjalizacja domyślnych ustawień po instalacji (storage.local).
 *  2. Koordynacja przełączania PiP na żądanie użytkownika (ikona na pasku
 *     narzędzi / skrót klawiszowy) — wybór ramki z najlepszym kandydatem
 *     na podstawie raportów content scripts (patrz frame-coordinator.js).
 *  3. Utrzymanie pamięci podręcznej raportów (tabId -> frameId -> raport).
 *
 * Background nie wykonuje żadnych operacji sieciowych i nie zapisuje
 * żadnych danych poza preferencjami użytkownika w storage.local.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.WW = root.WW || {};
  root.WW.Background = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var MSG_REPORT_SCORE = 'ww:report-score';
  var MSG_INVOKE_TOGGLE = 'ww:invoke-toggle';
  var MSG_INVOKE_BROADCAST = 'ww:invoke-toggle-broadcast';
  var COMMAND_TOGGLE_PIP = 'toggle-pip';

  /** Czy raport ramki ma poprawny kształt (czysta funkcja, testowalna). */
  function isValidScoreReport(msg) {
    if (!msg || typeof msg !== 'object') {
      return false;
    }
    if (msg.type !== MSG_REPORT_SCORE) {
      return false;
    }
    var scoreOk = msg.score === null || (typeof msg.score === 'number' && isFinite(msg.score));
    return (
      scoreOk &&
      typeof msg.hasVideo === 'boolean' &&
      typeof msg.isPipHere === 'boolean'
    );
  }

  /**
   * Deterministyczny wybór ramki docelowej (czysta funkcja, testowalna).
   * reports: Array<{ frameId, score, hasVideo, isPipHere }>
   * Zasady (udokumentowane w README):
   *  1. Jeśli któraś ramka ma aktywne PiP — wybierz ją (drugie kliknięcie
   *     zawsze zamyka aktywne okno PiP).
   *  2. W przeciwnym razie: najwyższy wynik; przy remisie niższy frameId
   *     (ramka główna wygrywa remisy).
   *  3. Jeśli nie ma żadnego kandydata — ramka główna (frameId 0) pokaże
   *     komunikat „nie znaleziono filmu”.
   * Zwraca raport albo null, jeśli lista raportów jest pusta.
   */
  function pickBestFrameReport(reports) {
    if (!Array.isArray(reports) || reports.length === 0) {
      return null;
    }
    var pipHolders = reports.filter(function (r) {
      return r && r.isPipHere === true;
    });
    if (pipHolders.length > 0) {
      return pipHolders.slice().sort(function (a, b) {
        return a.frameId - b.frameId;
      })[0];
    }
    var candidates = reports.filter(function (r) {
      return r && r.hasVideo === true && typeof r.score === 'number' && isFinite(r.score);
    });
    if (candidates.length > 0) {
      return candidates.slice().sort(function (a, b) {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        return a.frameId - b.frameId;
      })[0];
    }
    var main = reports.filter(function (r) {
      return r && r.frameId === 0;
    })[0];
    if (main) {
      return main;
    }
    return reports.slice().sort(function (a, b) {
      return a.frameId - b.frameId;
    })[0];
  }

  var exported = {
    MSG_REPORT_SCORE: MSG_REPORT_SCORE,
    MSG_INVOKE_TOGGLE: MSG_INVOKE_TOGGLE,
    MSG_INVOKE_BROADCAST: MSG_INVOKE_BROADCAST,
    COMMAND_TOGGLE_PIP: COMMAND_TOGGLE_PIP,
    isValidScoreReport: isValidScoreReport,
    pickBestFrameReport: pickBestFrameReport
  };

  // ------------------------------------------------------------------
  // Rejestracja nasłuchujących — tylko w środowisku rozszerzenia.
  // ------------------------------------------------------------------
  var api = null;
  if (typeof browser !== 'undefined' && browser && browser.runtime) {
    api = browser;
  } else if (typeof chrome !== 'undefined' && chrome && chrome.runtime) {
    api = chrome;
  }
  if (!api || !api.runtime || !api.runtime.onMessage) {
    return exported; // Node.js (testy jednostkowe) — bez rejestracji.
  }

  // Współdzielony moduł ustawień (ten sam plik co w content scripts i options).
  try {
    if (typeof importScripts === 'function') {
      importScripts('shared/settings.js');
    }
  } catch (e) {
    // importScripts niedostępne (np. środowisko testowe) — ustawienia
    // domyślne zostaną zapisane poniżej z lokalnej kopii wartości.
  }
  var Settings = (root.WW && root.WW.Settings) || null;

  /** tabId -> Map(frameId -> {frameId, score, hasVideo, isPipHere, ts}) */
  var frameReports = new Map();

  function clearTabCache(tabId) {
    frameReports.delete(tabId);
  }

  function storeReport(tabId, frameId, msg) {
    var perTab = frameReports.get(tabId);
    if (!perTab) {
      perTab = new Map();
      frameReports.set(tabId, perTab);
    }
    if (!msg.hasVideo && !msg.isPipHere) {
      perTab.delete(frameId);
      if (perTab.size === 0) {
        frameReports.delete(tabId);
      }
      return;
    }
    perTab.set(frameId, {
      frameId: frameId,
      score: typeof msg.score === 'number' ? msg.score : null,
      hasVideo: msg.hasVideo,
      isPipHere: msg.isPipHere,
      ts: Date.now()
    });
  }

  function getReportsForTab(tabId) {
    var perTab = frameReports.get(tabId);
    if (!perTab) {
      return [];
    }
    var out = [];
    perTab.forEach(function (report) {
      out.push(report);
    });
    return out;
  }

  /**
   * Próbuje przekazać żądanie przełączenia PiP do najlepszej ramki.
   * WAŻNE dla user activation (zwłaszcza Firefox): tabs.sendMessage jest
   * wywoływane SYNCHRONICZNIE w obsłudze kliknięcia ikony / skrótu —
   * bez wcześniejszych operacji asynchronicznych. Dzięki temu Firefox może
   * przekazać interakcję użytkownika do content scriptu.
   */
  function triggerToggle(tabId, source) {
    var reports = getReportsForTab(tabId);
    var target = pickBestFrameReport(reports);
    var sendPromise;
    if (target !== null) {
      sendPromise = api.tabs.sendMessage(
        tabId,
        { type: MSG_INVOKE_TOGGLE, source: source },
        { frameId: target.frameId }
      );
    } else {
      // Brak raportów (np. content script właśnie się załadował):
      // tryb awaryjny — ramka główna przełącza własnego kandydata,
      // pozostałe ramki zamykają PiP tylko, jeśli jest u nich aktywny.
      sendPromise = api.tabs.sendMessage(tabId, {
        type: MSG_INVOKE_BROADCAST,
        source: source
      });
    }
    if (sendPromise && typeof sendPromise.catch === 'function') {
      sendPromise.catch(function () {
        // Oczekiwany stan: strona bez content scriptu (chrome://, sklep, PDF).
        // Daj użytkownikowi dyskretną informację zamiast błędu w konsoli.
        flashUnavailableBadge(tabId);
      });
    }
  }

  /** Krótki sygnał na ikonie: na tej stronie rozszerzenie nie działa. */
  function flashUnavailableBadge(tabId) {
    try {
      if (!api.action || !api.action.setBadgeText) {
        return;
      }
      api.action.setBadgeText({ tabId: tabId, text: '–' });
      if (api.action.setBadgeBackgroundColor) {
        api.action.setBadgeBackgroundColor({ tabId: tabId, color: '#6b7280' });
      }
      setTimeout(function () {
        try {
          api.action.setBadgeText({ tabId: tabId, text: '' });
        } catch (e) {
          // karta mogła zostać zamknięta — ignoruj
        }
      }, 1500);
    } catch (e) {
      // API ikony niedostępne — ignoruj
    }
  }

  // --- Zdarzenia rozszerzenia -----------------------------------------

  api.runtime.onInstalled.addListener(function () {
    // Zapewnij istnienie domyślnych ustawień (bez nadpisywania istniejących).
    var defaults = Settings
      ? Settings.normalizeSettings(null)
      : { enabled: true, position: 'top-right', disabledHosts: [] };
    try {
      Promise.resolve(api.storage.local.get('settings'))
        .then(function (data) {
          if (!data || !data.settings) {
            return api.storage.local.set({ settings: defaults });
          }
          return undefined;
        })
        .catch(function () {
          // brak dostępu do storage — preferencje zostaną zapisane przy
          // pierwszym użyciu strony opcji
        });
    } catch (e) {
      // jw.
    }
  });

  if (api.action && api.action.onClicked) {
    api.action.onClicked.addListener(function (tab) {
      if (!tab || typeof tab.id !== 'number') {
        return;
      }
      triggerToggle(tab.id, 'action');
    });
  }

  if (api.commands && api.commands.onCommand) {
    api.commands.onCommand.addListener(function (command, tab) {
      if (command !== COMMAND_TOGGLE_PIP || !tab || typeof tab.id !== 'number') {
        return;
      }
      triggerToggle(tab.id, 'command');
    });
  }

  api.runtime.onMessage.addListener(function (msg, sender) {
    if (!isValidScoreReport(msg) || !sender || !sender.tab || typeof sender.tab.id !== 'number') {
      return undefined;
    }
    var frameId = typeof sender.frameId === 'number' ? sender.frameId : 0;
    storeReport(sender.tab.id, frameId, msg);
    return undefined; // brak odpowiedzi — to tylko raport
  });

  if (api.tabs && api.tabs.onRemoved) {
    api.tabs.onRemoved.addListener(function (tabId) {
      clearTabCache(tabId);
    });
  }
  if (api.tabs && api.tabs.onUpdated) {
    api.tabs.onUpdated.addListener(function (tabId, changeInfo) {
      if (changeInfo && changeInfo.status === 'loading') {
        clearTabCache(tabId);
      }
    });
  }

  return exported;
});
