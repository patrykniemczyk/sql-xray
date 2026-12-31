# sql-xray

Rentgen zapytań SQL do zadań maturalnych z informatyki (dialekt MySQL/MariaDB). Pokazuje etapy
wykonania zapytania, odrzucone wiersze i grupy oraz ostrzega przed typowymi pułapkami. Działa
w całości w przeglądarce.

Strona: <https://patrykniemczyk.github.io/sql-xray/>

Instrukcja obsługi jest w aplikacji, w polu „Jak korzystać”.

## Co potrafi

- etapy od `FROM` do `LIMIT`, z rozróżnieniem `FALSE` i `UNKNOWN`,
- złączenia, grupowanie, podzapytania (także skorelowane), `WITH`, remisy przy `LIMIT`,
- import plików `.txt` i `.csv` (kodowanie, separator, nagłówek i typy kolumn są rozpoznawane
  i można je poprawić); dane nie opuszczają przeglądarki i znikają po odświeżeniu strony,
- zadania do samodzielnego rozwiązania ze sprawdzaniem wyniku,
- edytor, który podpowiada nazwy tabel i kolumn i pisze słowa kluczowe wielkimi literami.

Nie obsługuje zmiany danych, `UNION`, `WITH RECURSIVE`, funkcji okienkowych ani `ANY`/`ALL`.

## Uruchomienie

Wymaga Node.js 22.13 lub nowszego.

```sh
npm install
npm run dev       # serwer deweloperski
npm run check     # typy, lint i testy
npm run test:e2e  # testy w przeglądarce (najpierw: npx playwright install chromium)
npm run build     # wersja produkcyjna w dist/
```

## Wdrożenie

Każde wypchnięcie na `main` uruchamia `.github/workflows/deploy.yml`, który po przejściu testów
publikuje `dist/` w GitHub Pages. Jednorazowo trzeba w ustawieniach repozytorium (Settings → Pages)
wybrać źródło „GitHub Actions”.

Ścieżki w zbudowanej stronie są względne, więc `dist/` można też umieścić na dowolnym innym
serwerze plików statycznych.

## Budowa

- `src/engine` — własny lekser, parser i silnik zapisujący ślad wykonania (TypeScript, bez
  zależności od przeglądarki); SQLite służy w testach jako wyrocznia,
- `src/import` — wczytywanie plików,
- `src/tasks` — zadania i porównywanie wyników,
- `src/ui` — interfejs w React.

## Dodawanie zadań

Zadanie to wpis w `src/tasks/tasks.ts`: polecenie (wymienia kolumny w oczekiwanej kolejności)
i rozwiązanie wzorcowe. Oczekiwane wiersze dopisuje się ręcznie w `src/tasks/check.test.ts`.
