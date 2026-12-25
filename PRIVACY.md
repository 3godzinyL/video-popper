# Polityka prywatności / Privacy Policy — Video Popper (Wyciągnij wideo)

Wersja / Version: 1.0.0 · Data / Date: 2026-12-25

---

## Polski

### Krótko

Rozszerzenie **Video Popper (Wyciągnij wideo)** nie zbiera, nie przechowuje, nie przetwarza
i nie wysyła żadnych danych użytkownika. Nie zawiera telemetrii, analityki,
reklam ani kodu zdalnego. Nie łączy się z żadnymi serwerami.

### Jakie dane są przetwarzane i gdzie

1. **Ustawienia użytkownika** — globalne włączenie przycisku, wybrana pozycja
   przycunku oraz lista domen z wyłączonym przyciskiem. Są zapisywane
   wyłącznie lokalnie, w pamięci przeglądarki (`storage.local`) na Twoim
   urządzeniu. Nie są synchronizowane ani wysyłane.
2. **Informacje o filmach na aktualnie otwartej stronie** — aby pokazać
   przycisk i otworzyć okno PiP, rozszerzenie wyszukuje elementy `<video>`
   w aktywnej karcie i ocenia je (czy grają, jaki mają rozmiar, czy są
   widoczne). Te informacje żyją wyłącznie w pamięci podręcznej procesu
   przeglądarki, wyłącznie po to, by wybrać najlepszy film po kliknięciu
   ikony. **Nie są nigdzie zapisywane** — ani na dysk, ani w storage — i
   znikają wraz z zamknięciem karty/przeglądarki.
3. **Adresy URL i historia oglądania** — rozszerzenie NIE zapisuje adresów
   stron, filmów ani historii Twojego oglądania. Rozpoznanie domeny służy
   wyłącznie sprawdzeniu, czy nie znajduje się na Twojej własnej liście
   wyłączeń (porównanie w pamięci, bez zapisu).

### Uprawnienia i dlaczego są potrzebne

- **`storage`** — wyłącznie do zapisu Twoich ustawień (punkt 1).
- **Content scripts na stronach** (`http://*/*`, `https://*/*`, `file://*/*`)
  — niezbędne, aby w ogóle wyświetlić przycisk przy filmie na odwiedzanej
  stronie. Rozszerzenie nie modyfikuje treści stron poza dodaniem własnego,
  odizolowanego przycisku i komunikatu.

Rozszerzenie **nie ma** uprawnień: `tabs`, `webRequest`, `cookies`,
`history`, `downloads`, `activeTab`, `scripting` ani dostępu do sieci.

### Komunikacja

Jedyna komunikacja to wewnętrzne wiadomości między częściami samego
rozszerzenia (skrypt tła ↔ skrypty na stronie) oraz odczyt/zapis Twoich
ustawień. **Żadne dane nie opuszczają Twojego urządzenia.** Rozszerzenie nie
wykonuje żadnych połączeń sieciowych — cały kod jest dołączony do paczki
(brak CDN, brak zdalnego kodu).

### Dane dzieci

Rozszerzenie nie zbiera danych nikogo, w tym dzieci.

### Zmiany polityki

Ewentualne zmiany tej polityki będą publikowane wraz z nową wersją
rozszerzenia w tym samym pliku `PRIVACY.md`.

### Kontakt

Pytania: zgłoszenia w repozytorium projektu (sekcja „Issues”).

---

## English

### In short

**Video Popper** (PL: „Wyciągnij wideo”) does not collect, store, process or
transmit any user data. It contains no telemetry, analytics, ads or remote
code. It does not connect to any server.

### What is processed and where

1. **User settings** — the global button switch, button position and the list
   of domains where the button is disabled. Stored only locally in the
   browser (`storage.local`) on your device. Never synced or sent anywhere.
2. **Information about videos on the currently open page** — to show the
   button and open the PiP window, the extension finds `<video>` elements in
   the active tab and scores them (playing state, size, visibility). This
   information lives only in the browser process memory, only to pick the
   best video when the toolbar icon is clicked. **It is never persisted** —
   neither on disk nor in storage — and disappears when the tab/browser
   is closed.
3. **URLs and viewing history** — the extension does NOT store page URLs,
   video URLs or your viewing history. The page hostname is read only to
   check it against your own disable list (in-memory comparison, no writes).

### Permissions and why

- **`storage`** — only to save your settings (point 1).
- **Content scripts on pages** (`http://*/*`, `https://*/*`, `file://*/*`) —
  required to display the button next to a video on the page you visit.
  Pages are not modified apart from adding the extension's own isolated
  button and message.

The extension does **not** have: `tabs`, `webRequest`, `cookies`, `history`,
`downloads`, `activeTab`, `scripting` or any network access.

### Communication

The only communication is internal messaging between the extension's own
parts (background ↔ content scripts) and reading/writing your settings.
**No data ever leaves your device.** The extension performs no network
requests — all code is bundled in the package (no CDN, no remote code).

### Children's data

The extension collects no data from anyone, including children.

### Policy changes

Any changes will be published with the new extension version in this same
`PRIVACY.md` file.

### Contact

Questions: please use the project repository ("Issues" section).
