import type { Diagnostic } from "@codemirror/lint";
import { useMemo, useState } from "react";
import { sampleDatabase } from "../data/sample";
import { type QueryResult, runQuery } from "../engine/execute";
import { SqlError } from "../engine/types";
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
    label: "NULL a „różne od”",
    sql: "SELECT nazwisko, miasto FROM uczniowie\nWHERE miasto <> 'Kraków';",
  },
];

const FIRST_QUERY = EXAMPLES[0]?.sql ?? "";

type Outcome = { sql: string } & ({ result: QueryResult } | { error: SqlError });

function execute(sql: string): Outcome {
  try {
    return { sql, result: runQuery(sql, sampleDatabase) };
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
  const [outcome, setOutcome] = useState(() => execute(FIRST_QUERY));
  // Positions from the last run are meaningless once the text changes.
  const stale = sql !== outcome.sql;
  const diagnostics = useMemo(() => (stale ? [] : diagnosticsFor(outcome)), [outcome, stale]);

  const run = (query: string) => {
    setSql(query);
    setOutcome(execute(query));
  };

  return (
    <main>
      <h1>sql-xray</h1>
      <p>Rentgen zapytań SQL do zadań maturalnych z informatyki.</p>

      <details className="schema">
        <summary>Dostępne tabele (dane przykładowe)</summary>
        <ul>
          {sampleDatabase.map((table) => (
            <li key={table.name}>
              <code>{table.name}</code>:{" "}
              {table.columns.map((column) => `${column.name} (${column.type})`).join(", ")}
            </li>
          ))}
        </ul>
      </details>

      <fieldset className="examples">
        <legend>Przykłady</legend>
        {EXAMPLES.map((example) => (
          <button type="button" key={example.label} onClick={() => run(example.sql)}>
            {example.label}
          </button>
        ))}
      </fieldset>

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
          {outcome.result.pitfalls.map((pitfall) => (
            <p key={pitfall.span.start} className="message warning" role="status">
              <strong>Pułapka:</strong> {pitfall.message}
            </p>
          ))}
          <Stages key={outcome.sql} result={outcome.result} />
        </>
      )}
    </main>
  );
}
