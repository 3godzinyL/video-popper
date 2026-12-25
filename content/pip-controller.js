/**
 * Wyciągnij wideo — content/pip-controller.js
 *
 * Odpowiedzialność: wyłącznie natywne operacje Picture-in-Picture.
 *
 * Zasady nadrzędne (patrz README):
 *  1. Używamy WYŁĄCZNIE HTMLVideoElement.requestPictureInPicture() oraz
 *     document.exitPictureInPicture(). Żadnych obejść, żadnych sztucznych
 *     zdarzeń, żadnego usuwania flagi disablePictureInPicture.
 *  2. requestPictureInPicture() jest wywoływane SYNCHRONICZNIE, bezpośrednio
 *     w obsłudze rzeczywistej interakcji użytkownika (kliknięcie przycunku /
 *     skrót / ikona). Przed wywołaniem NIE ma żadnych operacji asynchronicznych,
 *     które mogłyby utracić transient user activation.
 *  3. Błędy API są mapowane na czytelne komunikaty — wyjątki nigdy nie są
 *     połykane bez informacji dla użytkownika.
 *
 * API: globalThis.WW.PipController / module.exports (Node).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.WW = root.WW || {};
  root.WW.PipController = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * Mapuje nazwę wyjątku DOMException na klucz komunikatu (czysta funkcja).
   * Klucze odpowiadają wpisom w plikach _locales (pl i en) w messages.json,
   * bez prefiksu "toast".
   */
  function mapPipErrorName(name) {
    switch (name) {
      case 'NotAllowedError':
        // Brak aktywacji użytkownika lub blokada przeglądarki (Permissions
        // Policy, iframe bez allow="picture-in-picture", Firefox bez gestu).
        return 'not-allowed';
      case 'NotSupportedError':
        return 'not-supported';
      case 'SecurityError':
        // DRM / ograniczenia bezpieczeństwa / blokada przez stronę.
        return 'blocked';
      case 'InvalidStateError':
        return 'invalid-state';
      case 'AbortError':
        return 'aborted';
      default:
        return 'failed';
    }
  }

  /**
   * Synchroniczna klasyfikacja możliwości wywołania PiP dla filmu.
   * Zwraca null (można wywołać) albo klucz komunikatu:
   * 'not-supported' | 'pip-blocked' | 'invalid-state' | 'no-video'.
   * UWAGA: properties are only READ — nigdy nie modyfikujemy
   * disablePictureInPicture ani innych właściwości filmu.
   */
  function classifyPipRequest(videoLike, pipApiEnabled) {
    if (!videoLike) {
      return 'no-video';
    }
    if (!pipApiEnabled) {
      return 'not-supported';
    }
    if (videoLike.disablePictureInPicture) {
      return 'pip-blocked';
    }
    var readyState = Number(videoLike.readyState);
    if (!isFinite(readyState) || readyState < 1) {
      return 'invalid-state';
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Warstwa DOM.
  // ------------------------------------------------------------------

  /**
   * Tworzy kontroler PiP dla okna (ramki).
   * options: {
   *   win,
   *   notify(messageKey),          // np. 'not-allowed' -> tekst z _locales
   *   onPipStateChange(pipVideo|null)
   * }
   */
  function createPipController(options) {
    var win = options.win;
    var doc = win.document;
    var notify = typeof options.notify === 'function' ? options.notify : function () {};
    var onPipStateChange =
      typeof options.onPipStateChange === 'function' ? options.onPipStateChange : function () {};
    var destroyed = false;

    function isSupported() {
      try {
        return (
          'pictureInPictureEnabled' in doc &&
          doc.pictureInPictureEnabled === true &&
          typeof win.HTMLVideoElement === 'function' &&
          typeof win.HTMLVideoElement.prototype.requestPictureInPicture === 'function'
        );
      } catch (e) {
        return false;
      }
    }

    function getPipElement() {
      try {
        return doc.pictureInPictureElement || null;
      } catch (e) {
        return null;
      }
    }

    function isPipActiveHere() {
      return getPipElement() !== null;
    }

    function handlePipPromise(promise) {
      if (!promise || typeof promise.then !== 'function') {
        return;
      }
      promise.then(
        function () {
          // Sukces — stan i tak zostanie odświeżony zdarzeniem
          // enterpictureinpicture; nie ma tu nic do roboty.
        },
        function (error) {
          var key = mapPipErrorName(error && error.name);
          notify(key);
        }
      );
    }

    /**
     * Prosi o PiP dla KONKRETNEGO filmu. Musi być wywołane synchronicznie
     * w obsłudze gestu użytkownika — nie wolno tu dodawać `await` przed
     * requestPictureInPicture().
     */
    function requestPip(video) {
      var vetoKey = classifyPipRequest(video, isSupported());
      if (vetoKey !== null) {
        notify(vetoKey);
        return;
      }
      try {
        // Wywołanie NATYWNE i SYNCHRONICZNE — gest użytkownika zostaje zachowany.
        var promise = video.requestPictureInPicture();
        handlePipPromise(promise);
      } catch (error) {
        // Synchroniczny wyjątek (starsze implementacje) — też komunikujemy.
        notify(mapPipErrorName(error && error.name));
      }
    }

    /** Zamyka aktywne PiP w tym dokumencie. Nie wymaga gestu użytkownika. */
    function exitPip() {
      try {
        if (typeof doc.exitPictureInPicture !== 'function') {
          notify('not-supported');
          return;
        }
        var promise = doc.exitPictureInPicture();
        handlePipPromise(promise);
      } catch (error) {
        notify(mapPipErrorName(error && error.name));
      }
    }

    /**
     * Przełącza PiP dla filmu:
     *  - jeśli ten film jest już w PiP -> zamknij okno;
     *  - w przeciwnym razie -> otwórz (przeglądarka sama przenosi PiP,
     *    jeśli inny element był aktywne — nigdy nie ma kilku okien naraz).
     * Musi być wywołane synchronicznie w obsłudze gestu użytkownika.
     */
    function toggle(video) {
      if (!video) {
        notify('no-video');
        return;
      }
      if (getPipElement() === video) {
        exitPip();
        return;
      }
      requestPip(video);
    }

    /** Przełączenie „najlepszego” filmu w tej ramce (dla ikony/skrótu). */
    function toggleBest(bestCandidate, bestCandidateReason) {
      var pipElement = getPipElement();
      if (pipElement) {
        // Drugie kliknięcie zawsze zamyka aktywne PiP w tym dokumencie.
        exitPip();
        return;
      }
      if (!bestCandidate) {
        if (bestCandidateReason) {
          notify(bestCandidateReason);
        } else {
          notify('no-video');
        }
        return;
      }
      requestPip(bestCandidate);
    }

    function onEnterOrLeave() {
      if (destroyed) {
        return;
      }
      onPipStateChange(getPipElement());
    }

    // Zdarzenia PiP bąbelkują — nasłuch na dokumencie obejmuje też filmy
    // w otwartym Shadow DOM (z zdarzeniami niekomponowanymi pomaga dodatkowy
    // nasłuch bezpośredni przypinany przy przełączaniu — patrz niżej).
    var pipEvents = ['enterpictureinpicture', 'leavepictureinpicture'];
    for (var i = 0; i < pipEvents.length; i++) {
      try {
        doc.addEventListener(pipEvents[i], onEnterOrLeave, true);
      } catch (e) {
        // ignoruj
      }
    }

    return {
      isSupported: isSupported,
      getPipElement: getPipElement,
      isPipActiveHere: isPipActiveHere,
      requestPip: requestPip,
      exitPip: exitPip,
      toggle: toggle,
      toggleBest: toggleBest,
      destroy: function () {
        destroyed = true;
        for (var j = 0; j < pipEvents.length; j++) {
          try {
            doc.removeEventListener(pipEvents[j], onEnterOrLeave, true);
          } catch (e) {
            // ignoruj
          }
        }
      }
    };
  }

  return {
    mapPipErrorName: mapPipErrorName,
    classifyPipRequest: classifyPipRequest,
    createPipController: createPipController
  };
});
