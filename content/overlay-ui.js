/**
 * Wyciągnij wideo — content/overlay-ui.js
 *
 * Odpowiedzialność: przycisk nakładki i komunikaty (toast) na stronie.
 *
 * Cały interfejs żyje w jednym hoście z OTWARTYM Shadow DOM:
 *  - style strony nie przenikają do środka, style rozszerzenia nie
 *    przenikają na stronę;
 *  - otwarty shadow root pozwala testom automatycznym (i tylko im)
 *    sięgnąć do wnętrza.
 *
 * Obsługa: fullscreen (w tym wideo jako element fullscreen — tryb popover),
 * scroll, resize, visualViewport (przycisk zawsze nad filmem).
 * Przycisk NIE znika w trakcie interakcji z nim samym (hover/focus).
 *
 * API: globalThis.WW.OverlayUi / module.exports (Node).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.WW = root.WW || {};
  root.WW.OverlayUi = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var HOST_ID = 'wyciagnij-wideo-host';
  var BUTTON_MARGIN = 8;
  var TOAST_DURATION_MS = 4000;

  /**
   * Czysta funkcja pozycjonowania przycisku w narożniku filmu.
   *
   * rect:     {left, top, width, height}  — prostokąt filmu (layout viewport,
   *           jak getBoundingClientRect()).
   * position: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left'.
   * size:     {width, height}             — rozmiar przycisku.
   * viewport: {width, height, offsetLeft, offsetTop} — visual viewport;
   *           offsety są odejmowane, bo na części platform position:fixed
   *           podąża za visual viewport (na desktopie offsety = 0).
   *
   * Zwraca {x, y} — współrzędne dla position:fixed, zaokrąglone,
   * zawsze w widocznym obszarze (clamping).
   */
  function positionForRect(rect, position, size, viewport) {
    var m = BUTTON_MARGIN;
    var vw = viewport && viewport.width > 0 ? viewport.width : 0;
    var vh = viewport && viewport.height > 0 ? viewport.height : 0;
    var ox = (viewport && viewport.offsetLeft) || 0;
    var oy = (viewport && viewport.offsetTop) || 0;
    var bw = (size && size.width) || 0;
    var bh = (size && size.height) || 0;
    var left = rect.left;
    var top = rect.top;
    var right = rect.left + rect.width;
    var bottom = rect.top + rect.height;
    var x;
    var y;
    switch (position) {
      case 'top-left':
        x = left + m;
        y = top + m;
        break;
      case 'bottom-left':
        x = left + m;
        y = bottom - bh - m;
        break;
      case 'bottom-right':
        x = right - bw - m;
        y = bottom - bh - m;
        break;
      case 'top-right':
      default:
        x = right - bw - m;
        y = top + m;
        break;
    }
    x -= ox;
    y -= oy;
    // Clamping do widocznego obszaru — przycisk nigdy nie wypada poza ekran.
    if (vw > 0) {
      if (x < 0) {
        x = Math.min(m, Math.max(0, vw - bw));
      } else if (x > vw - bw) {
        x = Math.max(0, vw - bw - m);
      }
    }
    if (vh > 0) {
      if (y < 0) {
        y = Math.min(m, Math.max(0, vh - bh));
      } else if (y > vh - bh) {
        y = Math.max(0, vh - bh - m);
      }
    }
    return { x: Math.round(x), y: Math.round(y) };
  }

  var SHADOW_CSS = [
    ':host { all: initial; }',
    '.ww-button {',
    '  position: fixed;',
    '  z-index: 2147483647;',
    '  display: inline-flex;',
    '  align-items: center;',
    '  gap: 6px;',
    '  margin: 0;',
    '  padding: 6px 12px;',
    '  border: 1px solid rgba(255, 255, 255, 0.22);',
    '  border-radius: 999px;',
    '  background: rgba(17, 24, 39, 0.82);',
    '  color: #f9fafb;',
    '  font: 500 13px/1.2 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;',
    '  white-space: nowrap;',
    '  cursor: pointer;',
    '  opacity: 1;',
    '  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);',
    '  -webkit-backdrop-filter: blur(6px);',
    '  backdrop-filter: blur(6px);',
    '  transition: opacity 160ms ease, background-color 160ms ease, transform 120ms ease;',
    '  pointer-events: auto;',
    '  user-select: none;',
    '  -webkit-user-select: none;',
    '}',
    '.ww-button.ww-dimmed { opacity: 0.45; }',
    '.ww-button:hover, .ww-button:focus-visible {',
    '  opacity: 1;',
    '  background: rgba(31, 41, 55, 0.95);',
    '}',
    '.ww-button:active { transform: scale(0.97); }',
    '.ww-button:focus-visible {',
    '  outline: 2px solid #60a5fa;',
    '  outline-offset: 2px;',
    '}',
    '.ww-button[hidden] { display: none; }',
    '.ww-toast {',
    '  position: fixed;',
    '  z-index: 2147483647;',
    '  left: 50%;',
    '  bottom: 24px;',
    '  transform: translateX(-50%);',
    '  max-width: min(420px, calc(100vw - 32px));',
    '  padding: 10px 16px;',
    '  border-radius: 10px;',
    '  background: rgba(17, 24, 39, 0.94);',
    '  color: #f9fafb;',
    '  font: 400 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;',
    '  text-align: center;',
    '  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);',
    '  border: 1px solid rgba(255, 255, 255, 0.14);',
    '  opacity: 0;',
    '  visibility: hidden;',
    '  transition: opacity 200ms ease, visibility 200ms ease;',
    '  pointer-events: auto;',
    '  cursor: pointer;',
    '}',
    '.ww-toast.ww-toast-visible { opacity: 1; visibility: visible; }',
    '@media (prefers-reduced-motion: reduce) {',
    '  .ww-button, .ww-toast { transition: none; }',
    '}'
  ].join('\n');

  /**
   * Tworzy kontroler nakładki.
   * options: {
   *   win,
   *   t(messageKey) -> string,       // tłumaczenia (i18n)
   *   onButtonClick(video)           // wywoływane SYNCHRONICZNIE z kliknięcia
   * }
   * Zwraca kontroler: { update, showToast, setPosition, destroy,
   *                      getHostElement, isButtonVisible }
   */
  function createOverlayUi(options) {
    var win = options.win;
    var doc = win.document;
    var t = typeof options.t === 'function' ? options.t : function (k) { return k; };
    var onButtonClick =
      typeof options.onButtonClick === 'function' ? options.onButtonClick : function () {};

    var host = null;
    var shadow = null;
    var button = null;
    var toast = null;
    var toastTimer = null;
    var repositionFrame = null;
    var destroyed = false;

    var state = {
      visible: false,
      video: null,
      pipActive: false,
      position: 'top-right'
    };
    var buttonHovered = false;
    var buttonFocused = false;
    var dimmed = false;
    var dimTimer = null;
    var popoverActive = false;

    function setImportantStyle(el, name, value) {
      try {
        el.style.setProperty(name, value, 'important');
      } catch (e) {
        el.style[name] = value;
      }
    }

    function ensureHost() {
      if (host && host.isConnected) {
        return;
      }
      host = doc.createElement('div');
      host.id = HOST_ID;
      host.setAttribute('data-ww', '1');
      // Host przezroczysty dla strony; właściwy interfejs jest w Shadow DOM.
      setImportantStyle(host, 'position', 'fixed');
      setImportantStyle(host, 'inset', '0');
      setImportantStyle(host, 'width', 'auto');
      setImportantStyle(host, 'height', 'auto');
      setImportantStyle(host, 'margin', '0');
      setImportantStyle(host, 'padding', '0');
      setImportantStyle(host, 'border', '0');
      setImportantStyle(host, 'background', 'transparent');
      setImportantStyle(host, 'pointer-events', 'none');
      setImportantStyle(host, 'z-index', '2147483647');
      shadow = host.attachShadow({ mode: 'open' });

      var style = doc.createElement('style');
      style.textContent = SHADOW_CSS;
      shadow.appendChild(style);

      button = doc.createElement('button');
      button.type = 'button';
      button.className = 'ww-button';
      button.setAttribute('data-ww-button', '1');
      button.hidden = true;
      button.addEventListener('click', function (event) {
        // Kliknięcie to realny gest użytkownika — przekazujemy je dalej
        // SYNCHRONICZNIE, bez żadnych operacji asynchronicznych.
        event.stopPropagation();
        event.preventDefault();
        if (state.video) {
          onButtonClick(state.video);
        }
      });
      button.addEventListener('pointerenter', function () {
        buttonHovered = true;
        applyDimming();
      });
      button.addEventListener('pointerleave', function () {
        buttonHovered = false;
        applyDimming();
      });
      button.addEventListener('focus', function () {
        buttonFocused = true;
        applyDimming();
      });
      button.addEventListener('blur', function () {
        buttonFocused = false;
        applyDimming();
      });
      shadow.appendChild(button);

      toast = doc.createElement('div');
      toast.className = 'ww-toast';
      toast.setAttribute('data-ww-toast', '1');
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      toast.addEventListener('click', hideToast);
      shadow.appendChild(toast);

      mountHost();
    }

    /** Montuje host w odpowiednim miejscu (fullscreen/documentElement). */
    function mountHost() {
      if (!host) {
        return;
      }
      var fullscreenElement = null;
      try {
        fullscreenElement = doc.fullscreenElement || doc.webkitFullscreenElement || null;
      } catch (e) {
        fullscreenElement = null;
      }
      var target = doc.documentElement;
      if (fullscreenElement) {
        if (fullscreenElement.tagName === 'VIDEO') {
          // Wideo samo w fullscreen: dzieci <video> nie są renderowane,
          // więc jedyną spec-compliant drogą jest warstwa najwyższa
          // (popover). Progressive enhancement z bezpiecznym fallbackiem.
          target = doc.documentElement;
          enterPopoverMode();
        } else {
          exitPopoverMode();
          target = fullscreenElement;
        }
      } else {
        exitPopoverMode();
      }
      try {
        if (host.parentNode !== target) {
          target.appendChild(host);
        }
      } catch (e) {
        // Nie udało się przenieść hosta — spróbuj w documentElement.
        try {
          doc.documentElement.appendChild(host);
        } catch (e2) {
          // brak możliwości montażu; przycisk pozostanie niewidoczny
        }
      }
    }

    function enterPopoverMode() {
      if (popoverActive || !host) {
        return;
      }
      try {
        if ('popover' in host && typeof host.showPopover === 'function') {
          host.setAttribute('popover', 'manual');
          host.showPopover();
          popoverActive = true;
        }
      } catch (e) {
        popoverActive = false;
      }
    }

    function exitPopoverMode() {
      if (!popoverActive || !host) {
        return;
      }
      try {
        if (typeof host.hidePopover === 'function') {
          host.hidePopover();
        }
        host.removeAttribute('popover');
      } catch (e) {
        // ignoruj
      }
      popoverActive = false;
    }

    function getVisualViewportInfo() {
      var vv = null;
      try {
        vv = win.visualViewport || null;
      } catch (e) {
        vv = null;
      }
      var width;
      var height;
      if (vv && vv.width > 0 && vv.height > 0) {
        width = vv.width;
        height = vv.height;
      } else {
        width = win.innerWidth || 0;
        height = win.innerHeight || 0;
      }
      return {
        width: width,
        height: height,
        offsetLeft: vv ? vv.offsetLeft || 0 : 0,
        offsetTop: vv ? vv.offsetTop || 0 : 0
      };
    }

    /** Przycisk nie może zniknąć podczas interakcji z nim samym. */
    function interactionLock() {
      return buttonHovered || buttonFocused;
    }

    function shouldBeVisible() {
      if (interactionLock() && state.video && state.video.isConnected !== false) {
        return true;
      }
      return state.visible && state.video && state.video.isConnected !== false;
    }

    function applyDimming() {
      if (!button) {
        return;
      }
      var keepBright = interactionLock() || state.pipActive || !dimmed;
      if (keepBright) {
        button.classList.remove('ww-dimmed');
      } else {
        button.classList.add('ww-dimmed');
      }
    }

    function scheduleDim() {
      // Przy odtwarzaniu i braku interakcji przycisk jest przygaszony,
      // ale NIGDY nie znika.
      if (dimTimer !== null) {
        win.clearTimeout(dimTimer);
        dimTimer = null;
      }
      dimmed = false;
      applyDimming();
      dimTimer = win.setTimeout(function () {
        dimTimer = null;
        dimmed = true;
        applyDimming();
      }, 2500);
    }

    function reposition() {
      if (!button || !shouldBeVisible() || !state.video) {
        return;
      }
      var rect;
      try {
        rect = state.video.getBoundingClientRect();
      } catch (e) {
        return;
      }
      var size = {
        width: button.offsetWidth || 132,
        height: button.offsetHeight || 30
      };
      var pos = positionForRect(rect, state.position, size, getVisualViewportInfo());
      button.style.left = pos.x + 'px';
      button.style.top = pos.y + 'px';
    }

    function scheduleReposition() {
      if (repositionFrame !== null || destroyed) {
        return;
      }
      try {
        repositionFrame = win.requestAnimationFrame(function () {
          repositionFrame = null;
          reposition();
        });
      } catch (e) {
        repositionFrame = null;
        reposition();
      }
    }

    function updateButtonContent() {
      if (!button) {
        return;
      }
      var label = state.pipActive ? t('buttonExitLabel') : t('buttonLabel');
      button.textContent = label;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', state.pipActive ? 'true' : 'false');
    }

    function setListenersActive(active) {
      var method = active ? 'addEventListener' : 'removeEventListener';
      try {
        win[method]('scroll', onViewportChange, true);
        win[method]('resize', onViewportChange, false);
        if (win.visualViewport) {
          win.visualViewport[method]('resize', onViewportChange, false);
          win.visualViewport[method]('scroll', onViewportChange, false);
        }
        doc[method]('fullscreenchange', onFullscreenChange, true);
        doc[method]('webkitfullscreenchange', onFullscreenChange, true);
      } catch (e) {
        // ignoruj pojedyncze niedostępne API
      }
    }

    function onViewportChange() {
      scheduleReposition();
    }

    function onFullscreenChange() {
      mountHost();
      scheduleReposition();
    }

    function showToast(text) {
      ensureHost();
      if (!toast) {
        return;
      }
      toast.textContent = String(text == null ? '' : text);
      toast.classList.add('ww-toast-visible');
      if (toastTimer !== null) {
        win.clearTimeout(toastTimer);
      }
      toastTimer = win.setTimeout(hideToast, TOAST_DURATION_MS);
    }

    function hideToast() {
      if (toastTimer !== null) {
        win.clearTimeout(toastTimer);
        toastTimer = null;
      }
      if (toast) {
        toast.classList.remove('ww-toast-visible');
      }
    }

    /**
     * Aktualizacja stanu nakładki.
     * next: { visible, video, pipActive, position }
     */
    function update(next) {
      if (destroyed) {
        return;
      }
      var wasVisible = state.visible;
      state.visible = !!(next && next.visible);
      state.video = (next && next.video) || null;
      state.pipActive = !!(next && next.pipActive);
      if (next && typeof next.position === 'string') {
        state.position = next.position;
      }
      ensureHost();
      var show = shouldBeVisible();
      if (button) {
        button.hidden = !show;
      }
      updateButtonContent();
      if (show) {
        mountHost();
        reposition();
        if (!wasVisible) {
          scheduleDim();
        }
      } else if (!show && button) {
        button.hidden = true;
      }
    }

    ensureHost();
    setListenersActive(true);

    return {
      update: update,
      showToast: showToast,
      setPosition: function (position) {
        state.position = position;
        scheduleReposition();
      },
      getHostElement: function () {
        return host;
      },
      isButtonVisible: function () {
        return !!button && !button.hidden;
      },
      destroy: function () {
        destroyed = true;
        setListenersActive(false);
        if (toastTimer !== null) {
          win.clearTimeout(toastTimer);
          toastTimer = null;
        }
        if (dimTimer !== null) {
          win.clearTimeout(dimTimer);
          dimTimer = null;
        }
        if (repositionFrame !== null) {
          try {
            win.cancelAnimationFrame(repositionFrame);
          } catch (e) {
            // ignoruj
          }
          repositionFrame = null;
        }
        exitPopoverMode();
        if (host && host.parentNode) {
          try {
            host.parentNode.removeChild(host);
          } catch (e) {
            // ignoruj
          }
        }
        host = null;
        shadow = null;
        button = null;
        toast = null;
      }
    };
  }

  return {
    HOST_ID: HOST_ID,
    BUTTON_MARGIN: BUTTON_MARGIN,
    positionForRect: positionForRect,
    createOverlayUi: createOverlayUi
  };
});
