# sql-xray

Rentgen zapytań SQL do zadań maturalnych z informatyki (dialekt MySQL/MariaDB).

## Własne dane

Pliki `.txt` i `.csv` wczytuje się przyciskiem nad edytorem. Kodowanie, separator, nagłówek i typy
kolumn są rozpoznawane automatycznie i można je poprawić przed dodaniem tabeli. Dane nie opuszczają
przeglądarki i znikają po odświeżeniu strony.

## Uruchomienie

Wymaga Node.js 22.12 lub nowszego.

```sh
npm install
npm run dev    # serwer deweloperski
npm run check  # typy, lint i testy
npm run test:e2e  # testy w przeglądarce (najpierw: npx playwright install chromium)
npm run build  # wersja produkcyjna w dist/
```
