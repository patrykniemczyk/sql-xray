import type { Diagnostic } from "@codemirror/lint";
import { useMemo, useState } from "react";
import { sampleDatabase } from "../data/sample";
import { type QueryResult, runQuery } from "../engine/execute";
import { quoteName } from "../engine/parser";
import { type Database, SqlError, type Table } from "../engine/types";
import { DataPanel } from "./DataPanel";
import { SqlEditor } from "./SqlEditor";
import { Stages } from "./Stages";

const EXAMPLES = [
  {
    label: "Dwa warunki",
    sql: "SELECT imie, nazwisko, srednia\nFROM uczniowie\nWHERE srednia > 4 AND miasto = 'Kraków';",
  },
  { label: "Pułapka: = NULL", sql: "SELECT * FROM uczniowie\nWHERE miasto = NULL;" },
  {
    label: "Pułapka: AND i OR",
    sql: "SELECT imie, klasa, miasto FROM uczniowie\nWHERE klasa = '4A' OR klasa = '4B' AND miasto = 'Kraków';",
  },
  {
    label: "Funkcje i daty",
    sql: "SELECT CONCAT(imie, ' ', nazwisko) AS uczen, YEAR(data_urodzenia) AS rocznik\nFROM uczniowie\nWHERE MONTH(data_urodzenia) <= 3;",
  },
  {
    label: "NULL a „różne od”",
    sql: "SELECT nazwisko, miasto FROM uczniowie\nWHERE miasto <> 'Kraków';",
  },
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
    label: "Sortowanie",
    sql: "SELECT imie, nazwisko, klasa\nFROM uczniowie\nORDER BY klasa, srednia DESC;",
  },
  {
    label: "Bez powtórzeń",
    sql: "SELECT DISTINCT miasto\nFROM uczniowie\nORDER BY miasto;",
  },
  {
    label: "Pułapka: remis i LIMIT",
    sql: "SELECT imie, nazwisko, srednia\nFROM uczniowie\nORDER BY srednia DESC\nLIMIT 3;",
  },
];

const FIRST_QUERY = EXAMPLES[0]?.sql ?? "";

type Outcome = { sql: string } & ({ result: QueryResult } | { error: SqlError });

function execute(sql: string, database: Database): Outcome {
  try {
    return { sql, result: runQuery(sql, database) };
  } catch (error) {
    if (error instanceof SqlError) return { sql, error };
    throw error;
  }
}

function diagnosticsFor(outcome: Outcome): Diagnostic[] {
  const marks =
    "error" in outcome
      ? [{ ...outcome.error.span, message: outcome.error.message, severity: "error" as const }]
      : outcome.result.pitfalls.map((pitfall) => ({
          ...pitfall.span,
          message: pitfall.message,
          severity: "warning" as const,
        }));
  return marks.map(({ start, end, message, severity }) => ({
    from: start,
    to: end,
    message,
    severity,
  }));
}

export function App() {
  const [sql, setSql] = useState(FIRST_QUERY);
  const [executed, setExecuted] = useState(FIRST_QUERY);
  const [imported, setImported] = useState<Table[]>([]);
  const isSample = imported.length === 0;
  const database = isSample ? sampleDatabase : imported;

  const outcome = useMemo(() => execute(executed, database), [executed, database]);
  // Positions from the last run are meaningless once the text changes.
  const stale = sql !== executed;
  const diagnostics = useMemo(() => (stale ? [] : diagnosticsFor(outcome)), [outcome, stale]);

  const run = (query: string) => {
    setSql(query);
    setExecuted(query);
  };

  const addTable = (table: Table) => {
    const others = imported.filter(
      (other) => other.name.toLowerCase() !== table.name.toLowerCase(),
    );
    setImported([...others, table]);
    // The query on screen was about the sample data.
    if (isSample) run(`SELECT * FROM ${quoteName(table.name)};`);
  };

  const removeTable = (name: string) => {
    const others = imported.filter((table) => table.name !== name);
    setImported(others);
    if (others.length === 0) run(FIRST_QUERY);
  };

  return (
    <main>
      <h1>sql-xray</h1>
      <p>Rentgen zapytań SQL do zadań maturalnych z informatyki.</p>

      <DataPanel database={database} isSample={isSample} onAdd={addTable} onRemove={removeTable} />

      {isSample && (
        <fieldset className="examples">
          <legend>Przykłady</legend>
          {EXAMPLES.map((example) => (
            <button type="button" key={example.label} onClick={() => run(example.sql)}>
              {example.label}
            </button>
          ))}
        </fieldset>
      )}

      <SqlEditor value={sql} diagnostics={diagnostics} onChange={setSql} onRun={() => run(sql)} />
      <p>
        <button type="button" className="run" onClick={() => run(sql)}>
          Prześwietl
        </button>{" "}
        <span className="note">Ctrl+Enter</span>
        {stale && <span className="note"> · Poniżej wynik poprzedniej wersji zapytania.</span>}
      </p>

      {"error" in outcome ? (
        <p className="message error" role="alert">
          {outcome.error.message}
        </p>
      ) : (
        <>
          {outcome.result.pitfalls.map((pitfall, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is replaced as a whole
            <p key={index} className="message warning" role="status">
              <strong>Pułapka:</strong> {pitfall.message}
            </p>
          ))}
          <Stages key={executed} result={outcome.result} />
        </>
      )}
    </main>
  );
}
