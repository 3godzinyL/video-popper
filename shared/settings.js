/**
 * Wyciągnij wideo — shared/settings.js
 *
 * Wspólny moduł ustawień używany przez: content scripts, stronę opcji i background.
 * Ładowany jako zwykły skrypt (bez bundlera). Udostępnia API jako:
 *   - globalThis.WW.Settings  (przeglądarka: content scripts, options, background)
 *   - module.exports          (Node.js: testy jednostkowe)
 *
 * Moduł nie wykonuje żadnych operacji sieciowych. Jedyne dane zapisywane
 * w storage.local to preferencje użytkownika (klucz "settings").
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.WW = root.WW || {};
  root.WW.Settings = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STORAGE_KEY = 'settings';

  var POSITIONS = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];

  var DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    position: 'top-right',
    disabledHosts: Object.freeze([])
  });

  /** Zwraca namespace API rozszerzenia (Firefox: browser, Chromium: chrome). */
  function getExtensionApi() {
    if (typeof browser !== 'undefined' && browser && browser.runtime) {
      return browser;
    }
    if (typeof chrome !== 'undefined' && chrome && chrome.runtime) {
      return chrome;
    }
    return null;
  }

  /**
   * Normalizuje pojedynczy wpis domeny.
   * akceptuje: "example.com", "*.example.com", "https://example.com/path",
   * wielkie litery, spacje. Zwraca hostname (małe litery, bez portu/ścieżki)
   * albo null, jeśli wpis jest niepoprawny.
   */
  function normalizeHostEntry(line) {
    if (typeof line !== 'string') {
      return null;
    }
    var value = line.trim().toLowerCase();
    if (!value) {
      return null;
    }
    // Usuń protokół, jeśli użytkownik wkleił pełny URL.
    value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
    // Usuń wszystko po pierwszym ukośniku (ścieżkę) oraz po znaku zapytania/#.
    value = value.split(/[/?#]/)[0];
    // Usuń prefiks "*." (i ewentualne same "*").
    value = value.replace(/^\*\./, '').replace(/^\*$/, '');
    // Usuń port.
    value = value.replace(/:\d+$/, '');
    // Usuń końcową kropkę (FQDN).
    value = value.replace(/\.$/, '');
    if (!value) {
      return null;
    }
    if (value === 'localhost') {
      return value;
    }
    // Walidacja hostname: etykiety [a-z0-9-] (w tym punycode xn--), min. jedna kropka.
    if (value.length > 253) {
      return null;
    }
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(value)) {
      return null;
    }
    return value;
  }

  /**
   * Parsuje tekst z pola tekstowego (jedna domena na linię).
   * Zwraca { hosts: string[], invalid: string[] }.
   */
  function parseHostList(text) {
    var hosts = [];
    var invalid = [];
    var seen = Object.create(null);
    if (typeof text !== 'string') {
      return { hosts: hosts, invalid: invalid };
    }
    var lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      if (!raw || !raw.trim()) {
        continue;
      }
      var normalized = normalizeHostEntry(raw);
      if (normalized === null) {
        invalid.push(raw.trim());
      } else if (!seen[normalized]) {
        seen[normalized] = true;
        hosts.push(normalized);
      }
    }
    hosts.sort();
    return { hosts: hosts, invalid: invalid };
  }

  /**
   * Sprawdza, czy przycisk ma być wyłączony dla danego hostname.
   * Wpis "example.com" pasuje do "example.com" i do "*.example.com".
   */
  function isHostDisabled(hostname, disabledHosts) {
    if (typeof hostname !== 'string' || !hostname) {
      return false;
    }
    var host = hostname.toLowerCase().replace(/\.$/, '');
    if (!Array.isArray(disabledHosts)) {
      return false;
    }
    for (var i = 0; i < disabledHosts.length; i++) {
      var entry = typeof disabledHosts[i] === 'string' ? disabledHosts[i].toLowerCase() : '';
      if (!entry) {
        continue;
      }
      if (host === entry || host.slice(-(entry.length + 1)) === '.' + entry) {
        return true;
      }
    }
    return false;
  }

  /**
   * Normalizuje dowolny obiekt ustawień do poprawnej postaci.
   * Zawsze zwraca kompletny, bezpieczny obiekt.
   */
  function normalizeSettings(raw) {
    var result = {
      enabled: DEFAULT_SETTINGS.enabled,
      position: DEFAULT_SETTINGS.position,
      disabledHosts: []
    };
    if (!raw || typeof raw !== 'object') {
      return result;
    }
    if (typeof raw.enabled === 'boolean') {
      result.enabled = raw.enabled;
    }
    if (typeof raw.position === 'string' && POSITIONS.indexOf(raw.position) !== -1) {
      result.position = raw.position;
    }
    if (Array.isArray(raw.disabledHosts)) {
      var parsed = parseHostList(raw.disabledHosts.join('\n'));
      result.disabledHosts = parsed.hosts;
    }
    return result;
  }

  /** Promise: wczytaj ustawienia z storage.local (z normalizacją). */
  function loadSettings() {
    var api = getExtensionApi();
    if (!api || !api.storage || !api.storage.local) {
      return Promise.resolve(normalizeSettings(null));
    }
    try {
      return Promise.resolve(api.storage.local.get(STORAGE_KEY)).then(function (data) {
        return normalizeSettings(data && data[STORAGE_KEY]);
      }, function () {
        return normalizeSettings(null);
      });
    } catch (e) {
      return Promise.resolve(normalizeSettings(null));
    }
  }

  /** Promise: zapisz ustawienia do storage.local (z normalizacją). */
  function saveSettings(settings) {
    var api = getExtensionApi();
    var normalized = normalizeSettings(settings);
    if (!api || !api.storage || !api.storage.local) {
      return Promise.resolve(normalized);
    }
    var payload = {};
    payload[STORAGE_KEY] = normalized;
    return Promise.resolve(api.storage.local.set(payload)).then(function () {
      return normalized;
    });
  }

  /**
   * Subskrypcja zmian ustawień. Wywołuje callback(normalizedSettings)
   * przy każdej zmianie klucza "settings" w storage.local.
   * Zwraca funkcję anulującą subskrypcję.
   */
  function subscribeToSettingsChanges(callback) {
    var api = getExtensionApi();
    if (!api || !api.storage || !api.storage.onChanged) {
      return function () {};
    }
    function listener(changes, areaName) {
      if (areaName !== 'local' || !changes || !changes[STORAGE_KEY]) {
        return;
      }
      callback(normalizeSettings(changes[STORAGE_KEY].newValue));
    }
    api.storage.onChanged.addListener(listener);
    return function unsubscribe() {
      try {
        api.storage.onChanged.removeListener(listener);
      } catch (e) {
        /* kontekst rozszerzenia mógł zostać unieważniony — ignoruj */
      }
    };
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    POSITIONS: POSITIONS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    getExtensionApi: getExtensionApi,
    normalizeHostEntry: normalizeHostEntry,
    parseHostList: parseHostList,
    isHostDisabled: isHostDisabled,
    normalizeSettings: normalizeSettings,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    subscribeToSettingsChanges: subscribeToSettingsChanges
  };
});
