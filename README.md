# sql-xray

Rentgen zapytań SQL do zadań maturalnych z informatyki (dialekt MySQL/MariaDB).

## Uruchomienie

Wymaga Node.js 22.12 lub nowszego.

```sh
npm install
npm run dev    # serwer deweloperski
npm run check  # typy, lint i testy
npm run test:e2e  # testy w przeglądarce (najpierw: npx playwright install chromium)
npm run build  # wersja produkcyjna w dist/
```
