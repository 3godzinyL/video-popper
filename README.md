<div align="center">

<img src="docs/banner.svg" alt="Video Popper (Wyciągnij wideo) — obraz w obrazie dla każdej strony" width="100%">

[![wersja](https://img.shields.io/badge/wersja-1.0.0-3b82f6)](CHANGELOG.md)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-22c55e)](manifest.json)
[![przeglądarki](https://img.shields.io/badge/Chrome%20%7C%20Brave%20%7C%20Edge%20%7C%20Opera%20%7C%20Vivaldi%20%7C%20Firefox%20153%2B-1f2937)](#instalacja)
[![testy](https://img.shields.io/badge/testy-81%20jednostkowych%20%2B%2021%20przeglądarkowych-22c55e)](#testy-i-jakość)
[![licencja MIT](https://img.shields.io/badge/licencja-MIT-f59e0b)](LICENSE)

**Video Popper** · po polsku „Wyciągnij wideo” · **Polski** · [English](README.en.md)

</div>

Mały, dyskretny przycisk **„obraz w obrazie”** bezpośrednio na filmach.
Jedno kliknięcie otwiera natywne okno PiP przeglądarki, drugie je zamyka.
Bez telemetrii, bez zbierania danych, bez zdalnego kodu — jedna baza kodu dla
przeglądarek Chromium i Firefoksa.

![Przycisk Wyciągnij wideo na filmie](docs/screenshots/button-on-video.png)

## Funkcje

- 🎯 **Przycisk na filmie** — w narożniku filmu (4 pozycje do wyboru, domyślnie prawy górny róg), w otwartym Shadow DOM: style strony nie zepsują przycisku, przycisk nie zepsuje strony.
- 🖼️ **Natywne PiP** — wyłącznie `requestPictureInPicture()` / `exitPictureInPicture()`; żadnych obejść, żadnego usuwania `disablepictureinpicture`, żadnych sztucznych zdarzeń.
- 🔁 **Drugie kliknięcie zamyka PiP** — etykieta zmienia się na „Zamknij PiP”, gdy okno jest aktywne.
- 🧠 **Deterministyczny wybór filmu** — przy wielu filmach zawsze wygrywa ten sam, policzalny kandydat (gra + rozmiar + widoczność), nigdy „pierwszy z DOM”. Kliknięcie przycisku przy filmie zawsze dotyczy tego filmu.
- ⚡ **SPA i dynamiczny DOM** — YouTube i podobne serwisy: przejście do kolejnego filmu bez przeładowania nie gubi przycisku (MutationObserver + zdarzenia medialne + ResizeObserver, tworzone raz).
- 🧩 **Shadow DOM** — filmy w otwartych cieniach, także zagnieżdżonych.
- 🖥️ **Iframe** — każda ramka (także cross-origin) ma własny kontroler; ograniczenia Permissions Policy respektowane z czytelnym komunikatem.
- ⛶ **Fullscreen, scroll, resize, visualViewport** — przycisk podąża za filmem, również na pełnym ekranie.
- ⚙️ **Ustawienia** — włącznik globalny, pozycja, lista wyłączonych domen; zapis lokalny w `storage.local`.
- 🌍 **PL / EN** — kompletne tłumaczenia, domyślnie polski.
- ♿ **Dostępność** — zwykły `<button>`: działa z klawiaturą (Enter/Spacja) i dotykiem.

## Spis treści

[Instalacja](#instalacja) · [Ustawienia](#ustawienia) · [Skrót i ikona](#skrót-klawiszowy-i-ikona-na-pasku) · [Jak to działa](#jak-to-działa) · [Uprawnienia](#uprawnienia) · [Zrzuty ekranu](#zrzuty-ekranu) · [Testy](#testy-i-jakość) · [Ograniczenia](#ograniczenia) · [Safari](#safari) · [Publikacja](#publikacja-w-sklepach) · [Prywatność](#prywatność)

## Instalacja

### Chromium — Chrome, Brave, Edge, Opera, Vivaldi

1. Pobierz `video-popper-chromium-1.0.0.zip` z [Releases](../../releases) i rozpakuj (albo sklonuj to repozytorium).
2. Otwórz `chrome://extensions` (Brave: `brave://extensions`, Edge: `edge://extensions`, Opera: `opera://extensions`, Vivaldi: `vivaldi://extensions`).
3. Włącz **Tryb dewelopera** → **Załaduj rozpakowane** → wskaż katalog z `manifest.json`.
4. Gotowe — otwórz dowolną stronę z filmem.

Pliki lokalne (`file:///*.mp4`): w szczegółach rozszerzenia włącz „Zezwól na dostęp do adresów URL plików”.

### Firefox 153+

1. Pobierz `video-popper-firefox-1.0.0.zip` z [Releases](../../releases) i rozpakuj.
2. Otwórz `about:debugging#/runtime/this-firefox`.
3. **Załaduj tymczasowy dodatek…** → wskaż `manifest.json`.

Dodatek tymczasowy działa do zamknięcia Firefoksa; instalacja stała wymaga podpisu AMO (patrz [Publikacja](#publikacja-w-sklepach)).

## Ustawienia

**Opcje rozszerzenia** (ikonka na liście dodatków → Opcje; Firefox: `about:addons` → Preferencje):

| Ustawienie | Opis |
|---|---|
| Pokazuj przycisk na filmach | Globalny włącznik nakładki |
| Pozycja przycisku | Prawy górny (domyślnie), lewy górny, prawy dolny, lewy dolny |
| Domeny bez przycisku | Jedna na linię, np. `example.com` (obejmuje subdomeny); ikona na pasku nadal tam działa |

Preferencje zapisywane są lokalnie (`storage.local`) i działają natychmiast na otwartych kartach. Rozmiar okna PiP ustala przeglądarka — rozszerzenie go nie zmienia.

## Skrót klawiszowy i ikona na pasku

- Domyślny skrót: **Alt+Shift+P** (zmiana: `chrome://extensions/shortcuts`; Firefox: `about:addons` → Zarządzaj skrótami).
- Ikona na pasku i skrót przełączają PiP dla „najlepszego” filmu na stronie.
- ⚠️ **Najpewniejszą ścieżką jest przycisk bezpośrednio na filmie** — patrz [Ograniczenia](#ograniczenia), punkt 1.

## Jak to działa

Bez bundlera — zwykłe pliki JS ładowane po kolei przez manifest. Każdy moduł ma jedną odpowiedzialność:

```
WYCIĄGNIJ WIDEO
        │
  ┌─────┴─────┐
  │           │
BACKGROUND   OPTIONS (options/)
  MV3         USTAWIENIA
  │           │
  │        STORAGE (storage.local)
  │
FRAME COORDINATOR (content/frame-coordinator.js)
  │
┌─┼──────┐
│  │      │
FRAME FRAME FRAME    ← all_frames + about:blank + origin fallback
│  │      │
└─┼──────┘
  │
VIDEO DISCOVERY (content/video-discovery.js)
  │
CANDIDATE SCORE (czyste funkcje, deterministyczne)
  │
PIP CONTROLLER (content/pip-controller.js)
  │
NATYWNE PiP (requestPictureInPicture — synchronicznie, w geście użytkownika)
```

| Plik | Odpowiedzialność |
|------|------------------|
| `background.js` | Ustawienia domyślne, koordynacja ikony/skrótu, deterministyczny wybór ramki |
| `shared/settings.js` | Normalizacja ustawień, walidacja i dopasowanie domen |
| `content/bootstrap.js` | Punkt wejścia, spięcie modułów, strażnik podwójnej inicjalizacji |
| `content/video-discovery.js` | Wyszukiwanie `<video>` (dokument + otwarte Shadow DOM), obserwacja DOM, punktacja kandydatów |
| `content/pip-controller.js` | Wyłącznie natywne operacje PiP + mapowanie błędów na komunikaty |
| `content/overlay-ui.js` | Przycisk i toast w otwartym Shadow DOM, pozycjonowanie, fullscreen/visualViewport |
| `content/frame-coordinator.js` | Protokół raporty/invoke między ramką a background |
| `options/`, `_locales/`, `icons/` | Ustawienia, tłumaczenia PL/EN, ikony PNG generowane skryptem |

<details>
<summary><b>Deterministyczna punktacja kandydatów</b> (kliknij, aby rozwinąć)</summary>

Każdy kandydat dostaje całkowitoliczbowy wynik (czysta funkcja `scoreCandidate`, w pełni pokryta testami):

| Składnik | Punkty |
|----------|--------|
| Faktyczne odtwarzanie (`!paused && !ended && readyState≥2`) | +400 |
| Zatrzymany (ale nie zakończony) | +40 |
| Zakończony (ended) | −150 |
| readyState 4 / 3 / 2 | +60 / +40 / +20 |
| Proporcja widocznej części w viewport (0–1) | ×300 |
| Film całkowicie poza viewportem | −100 |
| Rozmiar rendered (nasyca się przy 1280×720) | do +250 |
| Miniatura / mały element (<160×90) | −200 |
| Element aktualnie w PiP | +5000 |
| Ostatnio wybrany przez użytkownika | +150 |
| `disablePictureInPicture` (blokada strony — NIE obchodzimy) | −10000, `eligible=false` |
| Ukryty w łańcuchu przodków (display:none / visibility:hidden / opacity≈0) | dyskwalifikacja |
| Brak metadanych (readyState 0) | `eligible=false` |

Remisy rozstrzyga stały komparator: wynik → odtwarzanie → większy obszar → niższy indeks w kolejności DOM. Kliknięcie przycisku przy konkretnym filmie zawsze dotyczy tego filmu.

</details>

<details>
<summary><b>Protokół ramek</b> (kliknij, aby rozwinąć)</summary>

1. Każda ramka raportuje backgroundowi wynik swojego najlepszego kandydata (tylko przy zmianach; lokalna komunikacja wewnątrz rozszerzenia, bez sieci).
2. Kliknięcie ikony/skrótu: background **synchronicznie** wybiera ramkę (aktywne PiP → zamknij; w przeciwnym razie najwyższy wynik, remis: ramka główna) i wysyła do niej `ww:invoke-toggle` — bez wcześniejszych operacji asynchronicznych, żeby nie tracić aktywacji użytkownika.
3. Tryb awaryjny (brak raportów): ramka główna przełącza własnego kandydata, pozostałe tylko zamykają własne PiP — bez wyścigu kilku okien.

</details>

## Uprawnienia

| Uprawnienie | Po co |
|-------------|-------|
| `storage` | Zapis preferencji użytkownika w `storage.local`. |

To **wszystkie** uprawnienia. Świadomie nie używamy: `tabs`, `webRequest`, `cookies`, `history`, `downloads`, `activeTab`, `scripting`, `host_permissions`. Deklaracja `content_scripts.matches` (`http://*/*`, `https://*/*`, `file://*/*`) jest konieczna, aby w ogóle móc pokazać przycisk na filmie — bez dostępu do historii, kart i sieci. `data_collection_permissions` = `none`.

## Zrzuty ekranu

| | |
|---|---|
| ![PiP aktywne](docs/screenshots/pip-active.png) | ![Shadow DOM](docs/screenshots/shadow-dom.png) |
| Natywne okno PiP otwarte jednym kliknięciem | Film w zagnieżdżonym otwartym Shadow DOM |
| ![Fullscreen](docs/screenshots/fullscreen.png) | ![Blokada PiP](docs/screenshots/blocked-message.png) |
| Przycisk widoczny na pełnym ekranie | Blokada strony = czytelny komunikat, nie obejście |

## Testy i jakość

Uczciwe wyniki — każde PASS poniżej został **faktycznie wykonany**; przypadki niewykonane są oznaczone jako NOT RUN w [`tests/manual-test-matrix.md`](tests/manual-test-matrix.md).

| Warstwa | Wynik | Środowisko |
|---|---|---|
| Testy jednostkowe (`node --test`) | **81/81 PASS** | Node.js 20 |
| Testy przeglądarkowe (`scripts/browser-smoke-test.js`) | **21/21 PASS** | Chrome for Testing 159, headless „new”, zaufane kliknięcia, lokalne fixtures |
| Walidacja manifestu/ikon/tłumaczeń | **PASS** (64 sprawdzenia) | `scripts/validate-manifest.js` |
| Paczka ZIP z `dist/` załadowana do przeglądarki | **PASS** | SW startuje, przycisk PL działa, PiP się otwiera, 0 błędów |
| YouTube / Twitch / Vimeo / Netflix / Firefox / Safari | **NOT RUN** | brak przeglądarki z UI, kont i Firefoksa w środowisku — instrukcje testów ręcznych w macierzy |

Co m.in. potwierdzono w prawdziwej przeglądarce: otwieranie i zamykanie natywnego PiP, etykiety PL i EN, determinizm wyboru filmu, pomijanie ukrytych filmów, zagnieżdżony Shadow DOM, iframe same- i cross-origin, komunikat dla `disablepictureinpicture` (flaga nienaruszona), działanie ustawień na żywo, przeżywanie SPA i fullscreen, **0 błędów w konsoli**. Surowe wyniki: [`tests/browser-test-results.json`](tests/browser-test-results.json).

```bash
node --test tests/unit/             # testy jednostkowe (81)
node scripts/validate-manifest.js   # walidacja paczki
node scripts/generate-icons.js      # regeneracja ikon PNG
node scripts/build.js               # paczki ZIP → dist/
npm install                         # dev: tylko puppeteer-core
node scripts/browser-smoke-test.js  # testy dymne w Chrome headless (21)
```

## Ograniczenia

Uczciwa lista — bez obietnic bez pokrycia:

1. **Firefox: aktywacja użytkownika przy ikonie/skrócie.** Firefox nie gwarantuje przekazania aktywacji z kliknięcia ikony do content scriptu. Gdy `requestPictureInPicture()` zostanie odrzucone (`NotAllowedError`), rozszerzenie pokazuje „Przeglądarka zablokowała okno PiP. Kliknij przycisk bezpośrednio na filmie.” i **nie próbuje obejść** (żadnego syntetycznego `dispatchEvent`). Niezawodny jest przycisk na filmie, gdzie kliknięcie jest realnym gestem. Klasyczne `HTMLVideoElement.requestPictureInPicture()` to nie to samo co `Document Picture-in-Picture.requestWindow()` — używamy wyłącznie tego pierwszego.
2. **Zamknięty Shadow DOM** (`mode: "closed"`) jest nieosiągalny dla content scripts; nie monkey-patchujemy `attachShadow`.
3. **DRM / blokady serwisów** — jeśli strona ustawi `disablepictureinpicture` lub przeglądarka odmówi (DRM, Permissions Policy), pokazujemy czytelny komunikat. Nigdy nie usuwamy flagi ani nie obchodzimy DRM.
4. **Permissions Policy w iframe** — PiP w ramce cross-origin wymaga `allow="picture-in-picture"`; decyzję podejmuje przeglądarka, my ją respektujemy.
5. **Automatyczne PiP przez MediaSession — świadomie niewdrożone.** Przejęcie `setActionHandler('enterpictureinpicture')` nadpisywałoby handlery stron (psując np. YouTube), więc funkcji nie wymuszamy. Automatyczne PiP można włączyć w ustawieniach samej przeglądarki.
6. **Strony systemowe** (`chrome://`, sklep, PDF) — content scripts tam nie działają; ikona pokazuje wtedy znacznik „–”.
7. **Pliki `file://`** — wymagają ręcznego włączenia „Zezwól na dostęp do adresów URL plików”.
8. **Sam `<video>` jako element fullscreen** — nakładka korzysta z trybu popover (top layer); w starszych przeglądarkach przycisk może być tam niewidoczny (ikona/skrót nadal działają).

## Safari

Safari wymaga oficjalnej konwersji na macOS z Xcode — **nie została tu wykonada (brak środowiska) i nie udajemy, że ją wykonano.** Źródło: `dist/video-popper-safari-source-1.0.0.zip`.

```bash
xcrun safari-web-extension-converter video-popper-safari-source-1.0.0 \
  --app-name "Wyciągnij wideo" --bundle-identifier pl.wyciagnij.wideo --macos-only
```

Po konwersji: Build & Run w Xcode, testy w Safari (Ustawienia → Zaawansowane → menu Rozwoju → „Niepodpisane rozszerzenia”), dystrybucja przez App Store.

## Publikacja w sklepach

<details>
<summary><b>Chrome Web Store</b></summary>

1. Konto dewelopera Chrome Web Store (jednorazowa opłata).
2. `node scripts/build.js` → `dist/video-popper-chromium-<wersja>.zip`.
3. [Developer Dashboard](https://chrome.google.com/webstore/devconsole) → Nowa pozycja → prześlij ZIP.
4. Karta produktu: nazwa i opis PL/EN (z `_locales`), kategoria „Produktywność”, ikona 128×128, zrzuty (`docs/screenshots/`), link do polityki prywatności (treść `PRIVACY.md`).
5. Uzasadnienie uprawnień: `storage` — zapis preferencji; content scripts — działanie przycisku na stronach z filmami. Brak zbierania danych.
6. Prześlij do weryfikacji.

</details>

<details>
<summary><b>AMO (Firefox)</b></summary>

1. Konto na [addons.mozilla.org](https://addons.mozilla.org).
2. `node scripts/build.js` → `dist/video-popper-firefox-<wersja>.zip`.
3. Developer Hub → „Submit a New Add-on” → ZIP → kanał dystrybucji.
4. Opis PL/EN, polityka prywatności (`PRIVACY.md`), uwagi dla recenzenta: `data_collection_permissions: none`, brak zdalnego kodu, jedyne uprawnienie `storage`, `strict_min_version: 153.0`.
5. **gecko.id**: manifest używa `wyciagnij-wideo@wyciagnij.pl` — przed pierwszą publikacją zmień na ID w swojej domenie (format e-mailowy) i potem go nie zmieniaj.

</details>

<details>
<summary><b>Edge Add-ons</b></summary>

1. Konto w [Microsoft Partner Center](https://partner.microsoft.com/dashboard/microsoftedge).
2. Ten sam ZIP co dla Chrome: `dist/video-popper-chromium-<wersja>.zip`.
3. Nowe rozszerzenie → ZIP → opis PL/EN, ikony, zrzuty, polityka prywatności.
4. Weryfikacja zwykle kilka dni roboczych.

</details>

## Struktura repozytorium

```
├── manifest.json              # wspólny manifest MV3 (Chromium + Firefox/Safari)
├── background.js              # service worker / event page
├── content/                   # moduły content scriptu (bootstrap, discovery, pip, overlay, coordinator)
├── shared/settings.js         # wspólny moduł ustawień
├── options/                   # strona ustawień
├── _locales/pl, _locales/en   # tłumaczenia (domyślnie polski)
├── icons/                     # PNG 16/32/48/128 (generowane)
├── scripts/                   # generate-icons, validate-manifest, build, browser-smoke-test
├── tests/                     # unit (81), fixtures offline, macierz testów, wyniki, zrzuty
├── docs/                      # baner i zrzuty do README
├── dist/                      # paczki ZIP (budowane, w Releases)
├── PRIVACY.md · CHANGELOG.md · CONTRIBUTING.md · LICENSE (MIT)
```

## Prywatność

Rozszerzenie nie zbiera, nie przechowuje i nie wysyła żadnych danych. Jedyny zapis to Twoje ustawienia w lokalnym `storage.local`. Zero sieci, zero telemetrii, zero zdalnego kodu. Pełna polityka: **[PRIVACY.md](PRIVACY.md)** (PL/EN).

## Współtworzenie

Zgłoszenia i pull requesty mile widziane — patrz [CONTRIBUTING.md](CONTRIBUTING.md). Zasady projektu: bez bundlera i frameworków, bez zdalnego kodu, bez obchodzenia ograniczeń przeglądarek i serwisów, testy opisane uczciwie (PASS/FAIL/NOT RUN).

## Licencja

[MIT](LICENSE) — używaj, forkuj, publikuj.

<div align="center">
<sub>Wyciągnij wideo · PL domyślnie · <a href="README.en.md">English version</a></sub>
</div>
