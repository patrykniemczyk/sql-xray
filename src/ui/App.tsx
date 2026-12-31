import type { Diagnostic } from "@codemirror/lint";
import { type CSSProperties, useMemo, useRef, useState } from "react";
import { sampleDatabase } from "../data/sample";
import { type QueryResult, runQuery } from "../engine/execute";
import { quoteName } from "../engine/parser";
import { type Database, SqlError, type Table } from "../engine/types";
import { DataPanel } from "./DataPanel";
import { Examples, FIRST_QUERY } from "./Examples";
import { ImportForm } from "./ImportForm";
import { HALF, Splitter } from "./Splitter";
import { SqlEditor } from "./SqlEditor";
import { Stages } from "./Stages";
import { useFileQueue } from "./useFileQueue";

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

  const files = useFileQueue();
  const [split, setSplit] = useState(HALF);
  const results = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);

  const run = (query: string) => {
    setSql(query);
    setExecuted(query);
    // The side panel stays on screen, so the results may be scrolled far down.
    const top = results.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) results.current?.scrollIntoView();
  };

  const pick = (query: string) => {
    run(query);
    // The examples are at the bottom of the panel, and the query they set is at its top.
    side.current?.scrollTo({ top: 0 });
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
    <>
      <header className="topbar">
        <h1>sql-xray</h1>
        <p>Rentgen zapytań SQL do zadań maturalnych z informatyki.</p>
      </header>

      <main className="layout" style={{ "--split": split } as CSSProperties}>
        <div className="side" ref={side}>
          <section className="card" aria-label="Zapytanie">
            <SqlEditor
              value={sql}
              diagnostics={diagnostics}
              onChange={setSql}
              onRun={() => run(sql)}
            />
            <div className="run-row">
              <button type="button" className="primary" onClick={() => run(sql)}>
                <span aria-hidden="true">▶ </span>Prześwietl
              </button>
              <span className="note">
                <kbd>Ctrl</kbd> + <kbd>Enter</kbd>
              </span>
            </div>
            {stale && <p className="note">Wynik pokazuje poprzednią wersję zapytania.</p>}
          </section>

          <DataPanel
            database={database}
            isSample={isSample}
            problem={files.problem}
            onChoose={files.choose}
            onRemove={removeTable}
          />

          {isSample && <Examples current={executed} onPick={pick} />}
        </div>

        <Splitter value={split} onChange={setSplit} />

        <div className="results" ref={results}>
          {files.current && (
            <ImportForm
              key={files.current.id}
              fileName={files.current.name}
              bytes={files.current.bytes}
              existing={isSample ? [] : database.map((table) => table.name)}
              onAdd={(table) => {
                addTable(table);
                files.done();
              }}
              onCancel={files.done}
            />
          )}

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
        </div>
      </main>
    </>
  );
}
