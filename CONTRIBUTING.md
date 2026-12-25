# Współtworzenie / Contributing — Video Popper

Zgłoszenia błędów, pomysły i pull requesty są mile widziane.
Bug reports, ideas and pull requests are welcome.

## Zasady projektu / Project rules

1. **Bez bundlera i frameworków** — czysty JavaScript, zwykłe pliki ładowane
   przez manifest. / No bundler or frameworks — plain JS files loaded by the manifest.
2. **Bez zdalnego kodu, CDN i telemetrii** — cały kod w repozytorium.
   / No remote code, CDN or telemetry — all code in the repository.
3. **Minimalne uprawnienia** — nowe uprawnienie wymaga mocnego uzasadnienia
   w README i PRIVACY. / Minimal permissions — a new permission needs strong
   justification in README and PRIVACY.
4. **Bez obchodzenia ograniczeń** — nie usuwamy `disablepictureinpicture`,
   nie obchodzimy DRM, Permissions Policy ani blokad serwisów; pokazujemy
   czytelny komunikat. / No bypassing restrictions — show a readable message instead.
5. **Uczciwe testy** — każdy wynik oznaczony PASS / FAIL / NOT RUN; nie
   deklarujemy testów, których nie wykonaliśmy. / Honest tests — never claim
   results you did not obtain.
6. **Język** — kod i komentarze po polskiemu lub angielskiemu; tłumaczenia
   UI zawsze w parze `_locales/pl` + `_locales/en` (domyślnie polski).

## Jak zacząć / Getting started

```bash
node --test tests/unit/             # testy jednostkowe — muszą przejść
node scripts/validate-manifest.js   # walidacja manifestu — musi przejść
npm install                         # dev: puppeteer-core (opcjonalnie)
node scripts/browser-smoke-test.js  # testy w Chrome headless (wymaga Chrome)
```

Przed zgłoszeniem PR: uruchom testy jednostkowe i walidację manifestu.
Jeśli zmieniasz zachowanie UI, dodaj lub zaktualizuj fixture w
`tests/fixtures/` i wpis w `tests/manual-test-matrix.md`.

## Zgłaszanie błędów / Reporting bugs

Użyj szablonu issue. Dołącz: przeglądarkę i wersję, stronę (jeśli publiczna),
kroki odtworzenia, wynik oczekiwany i rzeczywisty, oraz zapis z konsoli
strony, jeśli występują błędy. Zrzuty ekranu mile widziane.
