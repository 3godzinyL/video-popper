# Changelog

## 1.0.0 (2026-12-25)

Nazwa / Naming: marka angielska **Video Popper**, polska nazwa UI **Wyciągnij wideo**
(domyślny locale PL). Paczki: `video-popper-chromium / -firefox / -safari-source`.

Pierwsze wydanie produkcyjne — kompletna przebudowa względem wersji 0.x.

### Dodano
- Przycisk „Wyciągnij wideo” na filmach (otwarty Shadow DOM, 4 pozycje,
  domyślnie prawy górny róg), drugi klik zamyka PiP.
- Deterministyczna punktacja kandydatów (odtwarzanie, readyState, rozmiar,
  widoczność, przecięcie z viewportem, ended/paused, miniatury, ostatni wybór).
- Obsługa SPA i dynamicznego DOM (MutationObserver, zdarzenia medialne,
  ResizeObserver) — bez tworzenia observerów przy ruchu myszy.
- Wsparcie iframe: all_frames, match_about_blank, match_origin_as_fallback;
  każda ramka ma własny kontroler; protokół raportów do background.
- Obsługa fullscreen (przenosiny hosta; tryb popover, gdy pełnoekranowy jest
  sam `<video>`), scroll/resize/visualViewport; przycisk nie znika w trakcie
  interakcji z nim samym.
- Ustawienia w `storage.local`: włączenie globalne, pozycja, lista domen
  z wyłączonym przyciskiem; strona opcji PL/EN.
- Ikona na pasku i skrót Alt+Shift+P (deterministyczny wybór ramki i filmu).
- Komunikaty błędów dla: braku filmu, braku wsparcia, NotAllowedError,
  NotSupportedError, SecurityError/DRM, InvalidStateError, AbortError.
- Kompletne tłumaczenia PL (domyślny) i EN; ikony PNG 16/32/48/128
  generowane skryptem (własny enkoder PNG, bez zależności).
- Testy: 81 jednostkowych (node --test), 21 dymnych w Chrome headless
  (puppeteer-core, dev), fixtures offline, macierz testów ręcznych.
- Dokumentacja: README (instalacja/build/ustawienia/ograniczenia/publikacja
  CWS/AMO/Edge/Safari), PRIVACY (PL/EN), walidator manifestu, builder ZIP.

### Zmienione / naprawione względem wersji 0.x
- Usunięto usuwanie `disablepictureinpicture` — rozszerzenie respektuje
  blokady stron i DRM, pokazując czytelny komunikat.
- Usunięto podwójną iniekcję skryptu przez `scripting.executeScript`
  (uprawnienia `activeTab` i `scripting` usunięte — jedyne uprawnienie to
  `storage`); dodano strażnika podwójnej inicjalizacji.
- Przycisk nie znika już po 2,5 s ani przy scrollu; UI w otwartym Shadow DOM
  zamiast zamkniętego.
- Sygnalizacja błędów zamiast cichego połykania wyjątków.

### Znane ograniczenia
- Firefox: kliknięcie ikony/skrót mogą nie przekazać aktywacji użytkownika —
  niezawodny jest przycisk na filmie ( opis w README).
- Zamknięty Shadow DOM jest nieosiągalny (bez monkey-patchingu attachShadow).
- Automatyczne PiP przez MediaSession świadomie niewdrożone.
