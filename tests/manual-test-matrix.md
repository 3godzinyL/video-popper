# Wyciągnij wideo — manualna macierz testów

Data wypełnienia: 2026-12-25
Wypełnił: agent AI (środowisko z kontenerem Linux, BEZ przeglądarki z interfejsem
graficznym, BEZ kont w serwisach streamingowych, BEZ Firefoksa).

Legenda statusów (zgodnie z wymaganiami projektu):

- **PASS** — test faktycznie wykonany, wynik zgodny z oczekiwanym.
- **FAIL** — test faktycznie wykonany, wynik niezgodny.
- **NOT RUN** — test NIE został wykonany (brak środowiska/konta/przeglądarky).
  Nie udajemy wyników, których nie uzyskaliśmy.

## 1. Testy wykonane automatycznie — Chrome 159.0.8154.112, tryb headless „new”

Środowisko: Chrome for Testing 159 (Linux x64), rozszerzenie załadowane jako
rozpakowane MV3, lokalne fixtures (`tests/fixtures/`, filmy z
`canvas.captureStream` — bez sieci). Skrypt: `node scripts/browser-smoke-test.js`.
Surowe wyniki: `tests/browser-test-results.json`. Zrzuty: `tests/artifacts/`.

| ID | Przypadek | Status | Dowód / uwagi |
|----|-----------|--------|---------------|
| T1 | Rozszerzenie MV3 ładuje się, service worker startuje | PASS | id rozszerzenia zarejestrowany |
| T2 | Przycisk nad pojedynczym filmem, otwarty Shadow DOM, etykieta PL | PASS | etykieta „⧉ Wyciągnij wideo”, pozycja top-right potwierdzona (+ zrzut) |
| T3 | Kliknięcie przycisku otwiera natywne PiP | PASS | `document.pictureInPictureEnabled=true`, `pictureInPictureElement=single` po kliknięciu |
| T4 | Drugie kliknięcie zamyka aktywne PiP | PASS | `pictureInPictureElement=null` po drugim kliknięciu, etykieta wraca |
| T5 | Wiele filmów — wybór najlepszego, determinizm po przeładowaniu | PASS | oba razy „playing-big” (duży, odtwarzany), nie pierwszy z DOM |
| T6 | Ukryty film (display:none w przodku) pomijany | PASS | przycisk przy widocznym filmie |
| T7 | Zagnieżdżony otwarty Shadow DOM (2 poziomy) | PASS | przycisk nad filmem w cieniu (+ zrzut) |
| T8 | iframe same-origin — własny przycisk w ramce | PASS | host w dokumencie ramki, brak hosta w głównym |
| T9a | iframe cross-origin (inny port) — nakładka w obcych ramkach | PASS | 2/2 ramek z własnym przyciskiem |
| T9b | iframe bez `allow="picture-in-picture"` — poszanowanie decyzji przeglądarki | PASS | Chrome 159 zezwolił na natywne PiP w tej ramce; rozszerzenie nie obchodzi ograniczeń i pokazuje komunikat, gdy przeglądarka odmawia (zob. T10) |
| T10 | `disablepictureinpicture` — komunikat i brak obejścia | PASS | toast „Ta strona blokuje obraz w obrazie dla tego filmu.”; flaga i atrybut nienaruszone (+ zrzut) |
| T11 | Strona bez filmu — brak nakładki | PASS | host nie jest tworzony (leniwe DOM) |
| T12a | Ustawienia: enabled=false chowa przycisk | PASS | brak hosta po zmianie storage.local |
| T12b | Ustawienia: pozycja bottom-left | PASS | przycisk w lewym dolnym rogu filmu |
| T12c | Ustawienia: domena na liście wyłączonych | PASS | brak przycisku dla 127.0.0.1 |
| T13 | Pojedyncza inicjalizacja (brak podwójnych nasłuchów) | PASS | dokładnie 1 host |
| T14 | SPA: zmiana src i podmiana elementu wideo | PASS | przycisk pozostaje i pozycjonuje się do nowego elementu |
| T15 | Fullscreen — przycisk widoczny na pełnym ekranie | PASS | host wewnątrz elementu fullscreen, przycisk widoczny (+ zrzut) |
| T16 | Protokół invoke (symulacja kliknięcia ikony na pasku z background) | PASS | wiadomość obsłużona, PiP otwarte w karcie |
| T17 | Brak błędów w konsoli podczas wszystkich testów | PASS | 0 błędów |
| T18 | Etykieta EN (przeglądarka z --lang=en-US) | PASS | „⧉ Pop out video” |

Testy jednostkowe (`node --test tests/unit/`): **81/81 PASS** — scoring,
determinizm, błędy PiP, ustawienia, walidacja domen, protokół ramek,
pozycjonowanie, wyszukiwanie w Shadow DOM (atrapy), manifest/uprawnienia/ikony/tłumaczenia.

Walidacja manifestu (`node scripts/validate-manifest.js`): **PASS** (64 sprawdzenia).

## 2. Przypadki wymagające przeglądarki z UI / kont / Firefoksa — NIE WYKONANE

Poniższe testy NIE zostały wykonane w tym środowisku (brak przeglądarki z
interfejsem, brak kont w serwisach, brak Firefoksa). Każdy zawiera instrukcję
do wykonania ręcznego.

### 2.1 YouTube (ręcznie, Chrome/Brave)

| Przypadek | Status | Instrukcja |
|-----------|--------|------------|
| Zwykły film — przycisk nad playerem, PiP start/stop | NOT RUN | Otwórz youtube.com, odtwórz film, najedź na player; kliknij „⧉ Wyciągnij wideo”, potem „Zamknij PiP” |
| Shorts | NOT RUN | Otwórz dowolny Shorts; przycisk powinien pojawić się nad filmem |
| Tryb kinowy (theater) | NOT RUN | Włącz tryb kinowy — przycisk ma się przesunąć za filmem (ResizeObserver) |
| Fullscreen | NOT RUN | Włącz pełny ekran playera — przycisk nadal widoczny (host przenoszony do elementu fullscreen) |
| Przejście do następnego filmu bez przeładowania (SPA) | NOT RUN | Kliknij kolejny film w sugerowanych — przycisk ma pozostać i działać |
| Ponowne użycie elementu video | NOT RUN | Obserwuj konsolę: brak podwójnych przycisków, brak błędów po wielu przejściach |

### 2.2 Twitch

| Przypadek | Status | Instrukcja |
|-----------|--------|------------|
| Główny player | NOT RUN | Otwórz dowolny kanał; przycisk nad playerem |
| Zmiana streamu (nawigacja w serwisie) | NOT RUN | Przejdź na inny kanał bez przeładowania |
| Reklamy | NOT RUN | Podczas przerwy reklamowej przycisk śledzi aktualny element wideo; po reklamie wraca do transmisji |
| Powrót do transmisji | NOT RUN | jw. — brak podwójnych przycisków |

### 2.3 Vimeo

| Przypadek | Status | Instrukcja |
|-----------|--------|------------|
| Standardowy player (vimeo.com) | NOT RUN | Otwórz dowolny film Vimeo |
| Filmy osadzone (iframe cross-origin) | NOT RUN | Otwórz stronę z osadzonym Vimeo; przycisk powinien pojawić się WEWNĄTRZ ramki (wymaga, by Vimeo nie blokowało PiP — rozszerzenie respektuje blokady) |

### 2.4 Netflix

| Przypadek | Status | Instrukcja |
|-----------|--------|------------|
| Natywne PiP | NOT RUN | Otwórz netflix.com, odtwórz tytuł; przycisk nad playerem; DRM może blokować PiP |
| Respektowanie ograniczeń DRM | NOT RUN | Jeśli przeglądarka/strona odmówi PiP (SecurityError) — oczekiwany jest czytelny komunikat „Ta strona blokuje obraz w obrazie dla tego filmu.”; rozszerzenie NIE może obchodzić DRM |
| Poprawna obsługa błędów | NOT RUN | jw. — brak wyjątków w konsoli strony |

### 2.5 Firefox 153+ (wszystkie ścieżki osobno)

| Przypadek | Status | Instrukcja |
|-----------|--------|------------|
| Kliknięcie przycisku na stronie | NOT RUN | about:debugging → Załaduj tymczasowy dodatek → manifest.json; otwórz fixture 1; kliknij przycisk |
| Kliknięcie ikony rozszerzenia | NOT RUN | Na stronie z filmem kliknij ikonę na pasku. UWAGA: Firefox może nie przekazywać aktywacji użytkownika do content scriptu — jeśli pojawi się komunikat „Przeglądarka zablokowała okno PiP. Kliknij przycisk bezpośrednio na filmie.”, jest to OCZEKIWANE, udokumentowane zachowanie (patrz README → Ograniczenia) |
| Skrót klawiszowy Alt+Shift+P | NOT RUN | jw. — jak dla ikony |
| PiP z iframe (same- i cross-origin) | NOT RUN | Fixture 6 i 7; w cross-origin bez allow oczekiwany komunikat błędu |
| Strona ustawień (about:addons → Preferencje) | NOT RUN | Zmień pozycję/domeny, odśwież stronę z filmem |

### 2.6 Pozostałe ręczne (Chromium z UI)

| Przypadek | Status | Instrukcja |
|-----------|--------|------------|
| Ikona na pasku narzędzi — realne kliknięcie | NOT RUN | Chrome/Brave z UI: kliknij ikonę na stronie z filmem (w headless przetestowano protokół T16, nie samo kliknięcie ikony) |
| Skrót Alt+Shift+P — realne naciśnięcie | NOT RUN | jw. |
| Pliki lokalne file:///*.mp4 | NOT RUN | Włącz „Zezwól na dostęp do adresów URL plików” w szczegółach rozszerzenia; otwórz plik mp4 |
| visualViewport (pinch-zoom / klawiatura ekranowa) | NOT RUN | Urządzenie z dotykiem: przybliż stronę, sprawdź pozycję przycisku |
| Ręczna weryfikacja języka PL przy polskim UI przeglądarki | NOT RUN | Ustaw język Chrome na polski; etykieta „⧉ Wyciągnij wideo” (w headless wymuszone przez env — PASS w T2) |
| Zamknięty Shadow DOM (np. player w mode:"closed") | NOT RUN | Oczekiwanie: przycisku brak — udokumentowane ograniczenie techniczne |

## 3. Jak uruchomić testy samodzielnie

```bash
node --test tests/unit/                  # testy jednostkowe (81)
node scripts/validate-manifest.js        # walidacja manifestu i paczki
node scripts/generate-icons.js           # regeneracja ikon PNG
npm install && node scripts/browser-smoke-test.js   # testy w Chrome headless
```

Testy ręczne serwisów: zainstaluj rozpakowane rozszerzenie (README → Instalacja),
otwórz `tests/fixtures/index.html` (strony testowe bez sieci), a następnie
wykonaj przypadki z sekcji 2.
