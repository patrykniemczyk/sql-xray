import { Summary } from "./reveal";

const PITFALL = "Pułapka: ";

const GROUPS = [
  {
    topic: "WHERE i NULL",
    examples: [
      {
        label: "Dwa warunki",
        sql: "SELECT imie, nazwisko, srednia\nFROM uczniowie\nWHERE srednia > 4 AND miasto = 'Kraków';",
      },
      {
        label: "Funkcje i daty",
        sql: "SELECT CONCAT(imie, ' ', nazwisko) AS uczen, YEAR(data_urodzenia) AS rocznik\nFROM uczniowie\nWHERE MONTH(data_urodzenia) <= 3;",
      },
      {
        label: "NULL a „różne od”",
        sql: "SELECT nazwisko, miasto FROM uczniowie\nWHERE miasto <> 'Kraków';",
      },
      { label: "Pułapka: = NULL", sql: "SELECT * FROM uczniowie\nWHERE miasto = NULL;" },
      {
        label: "Pułapka: AND i OR",
        sql: "SELECT imie, klasa, miasto FROM uczniowie\nWHERE klasa = '4A' OR klasa = '4B' AND miasto = 'Kraków';",
      },
    ],
  },
  {
    topic: "JOIN",
    examples: [
      {
        label: "Złączenie tabel",
        sql: "SELECT imie, nazwisko, tytul\nFROM uczniowie\nJOIN wypozyczenia ON uczniowie.id = wypozyczenia.id_ucznia;",
      },
      {
        label: "Kto nic nie wypożyczył",
        sql: "SELECT imie, nazwisko\nFROM uczniowie AS u\nLEFT JOIN wypozyczenia AS w ON u.id = w.id_ucznia\nWHERE w.id IS NULL;",
      },
      {
        label: "Pułapka: LEFT JOIN i WHERE",
        sql: "SELECT imie, nazwisko, tytul\nFROM uczniowie AS u\nLEFT JOIN wypozyczenia AS w ON u.id = w.id_ucznia\nWHERE tytul = 'Lalka';",
      },
      {
        label: "Pułapka: brak warunku",
        sql: "SELECT nazwisko, tytul\nFROM uczniowie, wypozyczenia;",
      },
    ],
  },
  {
    topic: "GROUP BY i HAVING",
    examples: [
      {
        label: "Grupowanie",
        sql: "SELECT klasa, COUNT(*) AS uczniow, AVG(srednia) AS srednia_klasy\nFROM uczniowie\nGROUP BY klasa;",
      },
      {
        label: "WHERE i HAVING",
        sql: "SELECT klasa, COUNT(*) AS ile\nFROM uczniowie\nWHERE srednia > 3.5\nGROUP BY klasa\nHAVING COUNT(*) >= 2;",
      },
      {
        label: "Pułapka: COUNT(*)",
        sql: "SELECT imie, nazwisko, COUNT(*) AS wypozyczen\nFROM uczniowie AS u\nLEFT JOIN wypozyczenia AS w ON u.id = w.id_ucznia\nGROUP BY u.id;",
      },
      {
        label: "Pułapka: grupowanie po nazwisku",
        sql: "SELECT nazwisko, COUNT(*) AS wypozyczen\nFROM uczniowie AS u\nJOIN wypozyczenia AS w ON u.id = w.id_ucznia\nGROUP BY nazwisko;",
      },
      {
        label: "Pułapka: grupa NULL",
        sql: "SELECT data_zwrotu, COUNT(*) AS ksiazek\nFROM wypozyczenia\nGROUP BY data_zwrotu\nORDER BY ksiazek DESC\nLIMIT 1;",
      },
    ],
  },
  {
    topic: "Podzapytania",
    examples: [
      {
        label: "Powyżej średniej",
        sql: "SELECT imie, nazwisko, srednia\nFROM uczniowie\nWHERE srednia > (SELECT AVG(srednia) FROM uczniowie);",
      },
      {
        label: "Lepsi niż ich klasa",
        sql: "SELECT imie, klasa, srednia\nFROM uczniowie AS u\nWHERE srednia > (SELECT AVG(srednia)\n                 FROM uczniowie\n                 WHERE klasa = u.klasa);",
      },
      {
        label: "NOT EXISTS",
        sql: "SELECT imie, nazwisko\nFROM uczniowie AS u\nWHERE NOT EXISTS (SELECT *\n                  FROM wypozyczenia\n                  WHERE id_ucznia = u.id);",
      },
      {
        label: "Tabela z podzapytania",
        sql: "SELECT MAX(ile) AS rekord\nFROM (SELECT id_ucznia, COUNT(*) AS ile\n      FROM wypozyczenia\n      GROUP BY id_ucznia) AS t;",
      },
      {
        label: "Pułapka: NOT IN i NULL",
        sql: "SELECT imie, nazwisko\nFROM uczniowie\nWHERE id NOT IN (SELECT id_ucznia FROM wypozyczenia);",
      },
    ],
  },
  {
    topic: "WITH",
    examples: [
      {
        label: "Tabele pomocnicze",
        sql: "WITH liczby AS (\n  SELECT id_ucznia, COUNT(*) AS ile\n  FROM wypozyczenia\n  GROUP BY id_ucznia\n),\nrekord AS (\n  SELECT MAX(ile) AS najwiecej FROM liczby\n)\nSELECT imie, nazwisko, ile\nFROM uczniowie AS u\nJOIN liczby AS l ON u.id = l.id_ucznia\nJOIN rekord AS r ON l.ile = r.najwiecej;",
      },
    ],
  },
  {
    topic: "DISTINCT, ORDER BY, LIMIT",
    examples: [
      {
        label: "Sortowanie",
        sql: "SELECT imie, nazwisko, klasa\nFROM uczniowie\nORDER BY klasa, srednia DESC;",
      },
      { label: "Bez powtórzeń", sql: "SELECT DISTINCT miasto\nFROM uczniowie\nORDER BY miasto;" },
      {
        label: "Pułapka: remis i LIMIT",
        sql: "SELECT imie, nazwisko, srednia\nFROM uczniowie\nORDER BY srednia DESC\nLIMIT 3;",
      },
    ],
  },
];

export const FIRST_QUERY = GROUPS[0]?.examples[0]?.sql ?? "";

interface Props {
  /** The query that was run last. */
  current: string;
  onPick(sql: string): void;
}

export function Examples({ current, onPick }: Props) {
  return (
    <details className="card chooser examples">
      <Summary>
        <h2 className="card-title">Przykłady</h2>
      </Summary>
      {GROUPS.map(({ topic, examples }) => (
        <div className="chip-group" key={topic}>
          <h3>{topic}</h3>
          <div className="chips">
            {examples.map(({ label, sql }) => {
              const pitfall = label.startsWith(PITFALL);
              return (
                <button
                  type="button"
                  key={label}
                  className={pitfall ? "chip chip-pitfall" : "chip"}
                  aria-label={label}
                  aria-current={current === sql}
                  onClick={() => onPick(sql)}
                >
                  {pitfall ? (
                    <>
                      <span aria-hidden="true">⚠ </span>
                      {label.slice(PITFALL.length)}
                    </>
                  ) : (
                    label
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </details>
  );
}
