/**
 * Video Popper — popup/popup.js
 *
 * Panel po kliknięciu ikony rozszerzenia:
 *  - „Bieżąca karta”: wykrywanie filmu na żądanie (+ mini okno, + odśwież kartę);
 *  - „Karty z wideo”: żywa lista kart, na których content script widzi film
 *    (raporty z frame-coordinator → background), akcje: „Mini okno”, „Otwórz kartę”;
 *  - przełącznik globalnego włączenia przycisku, skrót do ustawień.
 *
 * Odświeżanie stanu co 1 s (panel jest krótko żyjący). Wszystko lokalnie —
 * panel nie wykonuje żadnych operacji sieciowych ani nie zapisuje historii.
 */
(function () {
  'use strict';

  var Settings = (typeof globalThis !== 'undefined' && globalThis.WW && globalThis.WW.Settings) || null;

  function getApi() {
    return Settings ? Settings.getExtensionApi() : null;
  }
  var api = getApi();

  /**
   * Tłumaczenie z podstawianiem parametrów.
   * Chrome/Firefox podstawiają $NAZWA$ przez „placeholders” w messages.json;
   * dla pewności (i dla starszych silników) dokładamy podstawianie po stronie JS,
   * żeby w panelu nigdy nie pojawił się surowy szablon typu „$COUNT$”.
   */
  function t(key, substitutions) {
    var message = '';
    try {
      if (api && api.i18n && typeof api.i18n.getMessage === 'function') {
        message = api.i18n.getMessage(key, substitutions) || '';
      }
    } catch (e) {
      message = '';
    }
    if (!message) {
      message = key;
    }
    if (substitutions && substitutions.length && message.indexOf('$') !== -1) {
      var index = 0;
      message = message.replace(/\$[A-Z0-9_]+\$/g, function () {
        var value = substitutions[index];
        index++;
        return value === undefined || value === null ? '' : String(value);
      });
    }
    return message;
  }

  // --- Elementy ---------------------------------------------------------
  var enabledToggle = document.getElementById('enabledToggle');
  var activeFavicon = document.getElementById('activeFavicon');
  var activeTitle = document.getElementById('activeTitle');
  var activeBadge = document.getElementById('activeBadge');
  var detectBtn = document.getElementById('detectBtn');
  var activePipBtn = document.getElementById('activePipBtn');
  var detectStatus = document.getElementById('detectStatus');
  var reloadTabBtn = document.getElementById('reloadTabBtn');
  var cardsList = document.getElementById('cardsList');
  var cardsCount = document.getElementById('cardsCount');
  var emptyState = document.getElementById('emptyState');
  var settingsBtn = document.getElementById('settingsBtn');
  var versionLabel = document.getElementById('versionLabel');

  var lastState = null;
  var detectInProgress = false;

  // --- Lokalizacja statycznych napisów ---------------------------------
  (function localize() {
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-i18n');
      var message = t(key);
      if (message && message !== key) {
        nodes[i].textContent = message;
      }
    }
    try {
      document.title = t('extensionName') || 'Video Popper';
    } catch (e) {
      // ignoruj
    }
    try {
      var manifest = api && api.runtime && api.runtime.getManifest ? api.runtime.getManifest() : null;
      if (manifest && manifest.version) {
        versionLabel.textContent = t('popupVersion', [manifest.version]);
      }
    } catch (e) {
      // ignoruj
    }
    enabledToggle.setAttribute('aria-label', t('popupToggleEnabled'));
  })();

  // --- Komunikacja z background -----------------------------------------

  function sendToBackground(message) {
    return new Promise(function (resolve) {
      try {
        var maybePromise = api.runtime.sendMessage(message);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resolve, function (error) {
            resolve({ ok: false, error: (error && error.message) || 'unknown' });
          });
        } else {
          // starszy styl callback — brak wsparcia, potraktuj jako błąd
          resolve({ ok: false, error: 'no-promise-api' });
        }
      } catch (error) {
        resolve({ ok: false, error: (error && error.message) || 'unknown' });
      }
    });
  }

  function setStatus(element, text, kind) {
    element.textContent = text || '';
    element.classList.remove('error', 'success');
    if (kind) {
      element.classList.add(kind);
    }
  }

  // --- Render ------------------------------------------------------------

  var FALLBACK_FAVICON =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" rx="4" fill="#334155"/><circle cx="8" cy="8" r="3" fill="#94a3b8"/></svg>'
    );

  function applyFavicon(img, url) {
    img.src = url || FALLBACK_FAVICON;
    img.onerror = function () {
      img.onerror = null;
      img.src = FALLBACK_FAVICON;
    };
  }

  function badgeFor(state) {
    if (state.isPipHere) {
      return { text: t('popupBadgePip'), cls: 'badge pip' };
    }
    if (state.playing) {
      return { text: t('popupBadgePlaying'), cls: 'badge playing' };
    }
    return { text: t('popupBadgeReady'), cls: 'badge ready' };
  }

  function renderActiveTab(state) {
    var tab = state.activeTab;
    if (!tab) {
      activeTitle.textContent = '—';
      detectBtn.disabled = true;
      activePipBtn.hidden = true;
      reloadTabBtn.hidden = true;
      return;
    }
    activeTitle.textContent = tab.title || '';
    activeTitle.title = tab.title || '';
    applyFavicon(activeFavicon, tab.favIconUrl);
    var badge = badgeFor(tab);
    activeBadge.textContent = badge.text;
    activeBadge.className = badge.cls;

    if (!tab.accessible) {
      detectBtn.disabled = true;
      activePipBtn.hidden = true;
      reloadTabBtn.hidden = true;
      if (!detectInProgress) {
        setStatus(detectStatus, t('popupNoAccess'), 'error');
      }
      return;
    }
    detectBtn.disabled = detectInProgress;
    activePipBtn.hidden = !(tab.hasVideo || tab.isPipHere);
    activePipBtn.textContent = tab.isPipHere ? t('popupCloseMini') : t('popupOpenMini');
    activePipBtn.classList.toggle('is-close', !!tab.isPipHere);
  }

  function createCard(card) {
    var root = document.createElement('div');
    root.className = 'video-card';
    root.setAttribute('data-tab-id', String(card.tabId));

    var row = document.createElement('div');
    row.className = 'tab-row';
    var favicon = document.createElement('img');
    favicon.className = 'favicon';
    favicon.alt = '';
    applyFavicon(favicon, card.favIconUrl);
    var title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = card.title || '';
    title.title = card.title || '';
    var badge = document.createElement('span');
    var b = badgeFor(card);
    badge.className = b.cls;
    badge.textContent = b.text;
    row.appendChild(favicon);
    row.appendChild(title);
    row.appendChild(badge);
    root.appendChild(row);

    var actions = document.createElement('div');
    actions.className = 'card-actions';

    var pipBtn = document.createElement('button');
    pipBtn.type = 'button';
    pipBtn.className = card.isPipHere ? 'btn accent small is-close' : 'btn accent small';
    pipBtn.textContent = card.isPipHere ? t('popupCloseMini') : t('popupMini');
    pipBtn.setAttribute('data-action', 'pip');
    pipBtn.setAttribute('data-tab-id', String(card.tabId));
    pipBtn.disabled = !card.accessible;

    var openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn small';
    openBtn.textContent = t('popupOpenTab');
    openBtn.setAttribute('data-action', 'open-tab');
    openBtn.setAttribute('data-tab-id', String(card.tabId));

    actions.appendChild(pipBtn);
    actions.appendChild(openBtn);
    root.appendChild(actions);
    return root;
  }

  function renderCards(state) {
    var activeId = state.activeTab ? state.activeTab.tabId : -1;
    var cards = (state.cards || []).filter(function (card) {
      return card.tabId !== activeId;
    });
    cardsCount.textContent = String(cards.length);
    cardsList.textContent = '';
    for (var i = 0; i < cards.length; i++) {
      cardsList.appendChild(createCard(cards[i]));
    }
    emptyState.hidden = cards.length > 0;
  }

  function render(state) {
    if (!state || state.ok !== true) {
      if (state && state.error) {
        setStatus(detectStatus, t('popupError', [String(state.error)]), 'error');
      }
      return;
    }
    lastState = state;
    enabledToggle.checked = state.enabled !== false;
    renderActiveTab(state);
    renderCards(state);
  }

  function refresh() {
    return sendToBackground({ type: 'ww:get-state' }).then(render);
  }

  // --- Akcje -------------------------------------------------------------

  function currentTabId() {
    return lastState && lastState.activeTab ? lastState.activeTab.tabId : null;
  }

  detectBtn.addEventListener('click', function () {
    var tabId = currentTabId();
    if (tabId === null || detectInProgress) {
      return;
    }
    detectInProgress = true;
    detectBtn.disabled = true;
    detectBtn.textContent = t('popupDetecting');
    reloadTabBtn.hidden = true;
    setStatus(detectStatus, '', null);
    sendToBackground({ type: 'ww:popup-action', action: 'detect', tabId: tabId }).then(function (response) {
      detectInProgress = false;
      detectBtn.disabled = false;
      detectBtn.textContent = t('popupDetect');
      if (!response || response.ok !== true) {
        if (response && response.noAccess) {
          setStatus(detectStatus, t('popupNoAccess'), 'error');
        } else {
          setStatus(detectStatus, t('popupError', [String(response && response.error)]), 'error');
          reloadTabBtn.hidden = false;
        }
        return;
      }
      if (response.hasVideo || response.isPipHere) {
        var found = t('popupDetectFound', [
          String(response.videoCount || 1),
          response.playing ? t('popupDetectPlaying') : ''
        ]);
        if (response.injected) {
          found += ' ' + t('popupDetectInjected');
        }
        setStatus(detectStatus, found, 'success');
        activePipBtn.hidden = false;
      } else {
        setStatus(detectStatus, t('popupDetectNone'), 'error');
        reloadTabBtn.hidden = false;
      }
      refresh();
    });
  });

  /**
   * Wysyła żądanie PiP i sprawdza po chwili, czy okno faktycznie się otworzyło.
   * Dzięki temu panel nigdy nie kłamie: przy blokadzie (brak aktywacji
   * użytkownika w Chrome) pokazuje konkretną podpowiedź, zamiast ciszy.
   */
  function requestPip(tabId) {
    setStatus(detectStatus, t('popupPipRequested'), null);
    return sendToBackground({ type: 'ww:popup-action', action: 'pip', tabId: tabId })
      .then(function () {
        return new Promise(function (resolve) {
          setTimeout(resolve, 900);
        });
      })
      .then(function () {
        return sendToBackground({ type: 'ww:get-state' });
      })
      .then(function (state) {
        render(state);
        var card = null;
        if (state && state.ok) {
          var all = (state.cards || []).slice();
          if (state.activeTab) {
            all.push(state.activeTab);
          }
          for (var i = 0; i < all.length; i++) {
            if (all[i].tabId === tabId) {
              card = all[i];
              break;
            }
          }
        }
        if (card && card.isPipHere) {
          setStatus(detectStatus, t('popupPipOk'), 'success');
        } else {
          setStatus(detectStatus, t('popupPipBlocked'), 'error');
        }
        return state;
      });
  }

  activePipBtn.addEventListener('click', function () {
    var tabId = currentTabId();
    if (tabId === null) {
      return;
    }
    activePipBtn.disabled = true;
    requestPip(tabId).then(function () {
      activePipBtn.disabled = false;
    });
  });

  reloadTabBtn.addEventListener('click', function () {
    var tabId = currentTabId();
    if (tabId === null) {
      return;
    }
    sendToBackground({ type: 'ww:popup-action', action: 'reload-tab', tabId: tabId });
    setStatus(detectStatus, '', null);
    reloadTabBtn.hidden = true;
  });

  cardsList.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || target.tagName !== 'BUTTON') {
      return;
    }
    var action = target.getAttribute('data-action');
    var tabId = parseInt(target.getAttribute('data-tab-id'), 10);
    if (!action || isNaN(tabId)) {
      return;
    }
    if (action === 'pip') {
      target.disabled = true;
      requestPip(tabId).then(function () {
        target.disabled = false;
      });
    } else if (action === 'open-tab') {
      sendToBackground({ type: 'ww:popup-action', action: 'open-tab', tabId: tabId });
    }
  });

  enabledToggle.addEventListener('change', function () {
    if (!Settings) {
      return;
    }
    Settings.loadSettings().then(function (settings) {
      settings.enabled = !!enabledToggle.checked;
      return Settings.saveSettings(settings);
    }).then(function () {
      refresh();
    });
  });

  settingsBtn.addEventListener('click', function () {
    try {
      if (api.runtime && typeof api.runtime.openOptionsPage === 'function') {
        api.runtime.openOptionsPage();
      }
    } catch (e) {
      // ignoruj
    }
  });

  // --- Start + odświeżanie na żywo --------------------------------------
  refresh();
  var pollTimer = setInterval(refresh, 1000);
  window.addEventListener('unload', function () {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  });
})();
