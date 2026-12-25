/**
 * Wyciągnij wideo — options/options.js
 *
 * Strona ustawień: globalne włączenie przycisku, pozycja, lista domen
 * z wyłączonym przyciskiem. Zapis wyłącznie w storage.local.
 * Żadna historia oglądania ani URL-e filmów nie są nigdzie zapisywane.
 */
(function () {
  'use strict';

  var Settings = (typeof globalThis !== 'undefined' && globalThis.WW && globalThis.WW.Settings) || null;

  function getApi() {
    return Settings ? Settings.getExtensionApi() : null;
  }

  function t(key, substitutions) {
    var api = getApi();
    try {
      if (api && api.i18n && typeof api.i18n.getMessage === 'function') {
        var message = api.i18n.getMessage(key, substitutions);
        if (message) {
          return message;
        }
      }
    } catch (e) {
      // ignoruj — fallback poniżej
    }
    return key;
  }

  function localizeStaticStrings() {
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-i18n');
      var message = t(key);
      if (message && message !== key) {
        nodes[i].textContent = message;
      }
    }
    try {
      document.title = t('optionsTitle');
    } catch (e) {
      // ignoruj
    }
  }

  var enabledInput = document.getElementById('enabled');
  var positionSelect = document.getElementById('position');
  var disabledHostsInput = document.getElementById('disabledHosts');
  var saveButton = document.getElementById('save');
  var resetButton = document.getElementById('reset');
  var statusEl = document.getElementById('status');
  var statusTimer = null;

  function setStatus(text, isError) {
    if (statusTimer !== null) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    statusEl.textContent = text || '';
    statusEl.classList.toggle('error', !!isError);
    if (text) {
      statusTimer = setTimeout(function () {
        statusEl.textContent = '';
        statusEl.classList.remove('error');
        statusTimer = null;
      }, 4000);
    }
  }

  function populateForm(settings) {
    enabledInput.checked = settings.enabled;
    positionSelect.value = settings.position;
    disabledHostsInput.value = settings.disabledHosts.join('\n');
  }

  function readForm() {
    var parsed = Settings.parseHostList(disabledHostsInput.value);
    return {
      settings: {
        enabled: !!enabledInput.checked,
        position: positionSelect.value,
        disabledHosts: parsed.hosts
      },
      invalidHosts: parsed.invalid
    };
  }

  function onSave() {
    var form = readForm();
    if (form.invalidHosts.length > 0) {
      setStatus(t('optionsInvalidDomain', [form.invalidHosts[0]]), true);
      return;
    }
    Settings.saveSettings(form.settings).then(
      function (saved) {
        // Pokazujemy postać znormalizowaną — użytkownik widzi, co zapisano.
        populateForm(saved);
        setStatus(t('optionsSaved'), false);
      },
      function () {
        setStatus(t('optionsInvalidDomain', ['storage']), true);
      }
    );
  }

  function onReset() {
    var defaults = Settings.normalizeSettings(null);
    Settings.saveSettings(defaults).then(function (saved) {
      populateForm(saved);
      setStatus(t('optionsSaved'), false);
    });
  }

  localizeStaticStrings();

  if (!Settings) {
    setStatus('Brak modułu ustawień.', true);
    return;
  }

  Settings.loadSettings().then(function (settings) {
    populateForm(settings);
  });

  saveButton.addEventListener('click', onSave);
  resetButton.addEventListener('click', onReset);
})();
