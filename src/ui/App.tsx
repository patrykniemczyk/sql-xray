import type { Diagnostic } from "@codemirror/lint";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { sampleDatabase } from "../data/sample";
import { type QueryResult, runQuery } from "../engine/execute";
import { quoteName } from "../engine/parser";
import { type Database, SqlError, type Table } from "../engine/types";
import { check } from "../tasks/check";
import type { Task } from "../tasks/tasks";
import { DataPanel } from "./DataPanel";
import { Examples, FIRST_QUERY } from "./Examples";
import { Help } from "./Help";
import { ImportForm } from "./ImportForm";
import { HALF, Splitter } from "./Splitter";
import { SqlEditor } from "./SqlEditor";
import { Stages } from "./Stages";
import { TaskCard, TaskList, VerdictView } from "./Tasks";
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

  // Nothing has been run right after a task is opened.
  const outcome = useMemo(
    () => (executed.trim() ? execute(executed, database) : null),
    [executed, database],
  );
  // Positions from the last run are meaningless once the text changes.
  const stale = sql !== executed;
  const diagnostics = useMemo(
    () => (stale || !outcome ? [] : diagnosticsFor(outcome)),
    [outcome, stale],
  );

  const [task, setTask] = useState<Task | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [solved, setSolved] = useState<ReadonlySet<string>>(new Set());
  const expected = useMemo(
    () => (task ? runQuery(task.solution, sampleDatabase).result : null),
    [task],
  );
  const given = outcome && "result" in outcome ? outcome.result.result : null;
  const verdict = useMemo(
    () => (given && expected ? check(given, expected, task?.ordered ?? false) : null),
    [given, expected, task],
  );
  useEffect(() => {
    if (task && verdict?.kind === "correct" && !revealed) {
      setSolved((ids) => (ids.has(task.id) ? ids : new Set(ids).add(task.id)));
    }
  }, [task, verdict, revealed]);

  const files = useFileQueue();
  const [split, setSplit] = useState(HALF);
  const results = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);

  const show = (query: string) => {
    setSql(query);
    setExecuted(query);
  };

  const run = (query: string) => {
    show(query);
    results.current?.scrollTo({ top: 0 });
    // On a narrow screen the results are below the whole panel.
    requestAnimationFrame(() => {
      const top = results.current?.getBoundingClientRect().top ?? 0;
      if (query && (top < 0 || top > window.innerHeight / 2)) results.current?.scrollIntoView();
    });
  };

  const pick = (query: string) => {
    run(query);
    // Tasks and examples are at the bottom of the panel, and what they set is at its top.
    side.current?.scrollTo({ top: 0 });
    // A task has no query yet; on a narrow screen its text is at the top of the page.
    if (!query && (side.current?.getBoundingClientRect().top ?? 0) < 0) {
      side.current?.scrollIntoView();
    }
  };

  const openTask = (next: Task) => {
    setTask(next);
    setRevealed(false);
    pick("");
  };

  const addTable = (table: Table) => {
    const others = imported.filter(
      (other) => other.name.toLowerCase() !== table.name.toLowerCase(),
    );
    setImported([...others, table]);
    // The query on screen was about the sample data.
    if (isSample) {
      setTask(null);
      run(`SELECT * FROM ${quoteName(table.name)};`);
    }
  };

  const removeTable = (name: string) => {
    const others = imported.filter((table) => table.name !== name);
    setImported(others);
    if (others.length === 0) show(FIRST_QUERY);
  };

  return (
    <>
      <header className="topbar">
        <h1>sql-xray</h1>
        <p>Rentgen zapytań SQL do zadań maturalnych z informatyki.</p>
        {/* A new tab, because imported tables do not survive leaving the page. */}
        <a href="https://github.com/patrykniemczyk/sql-xray" target="_blank" rel="noreferrer">
          GitHub
        </a>
      </header>

      <main className="layout" style={{ "--split": split } as CSSProperties}>
        <div className="side" ref={side}>
          {task && (
            <TaskCard
              key={task.id}
              task={task}
              revealed={revealed}
              onReveal={() => setRevealed(true)}
              onRun={run}
              onPick={openTask}
              onClose={() => setTask(null)}
            />
          )}

          <section className="card" aria-label="Zapytanie">
            <SqlEditor
              value={sql}
              diagnostics={diagnostics}
              database={database}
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
            {stale && outcome && (
              <p className="note">Wynik pokazuje poprzednią wersję zapytania.</p>
            )}
          </section>

          <DataPanel
            database={database}
            isSample={isSample}
            problem={files.problem}
            onChoose={files.choose}
            onRemove={removeTable}
          />

          {isSample && (
            <>
              <TaskList current={task} solved={solved} onPick={openTask} />
              <Examples
                current={executed}
                onPick={(query) => {
                  setTask(null);
                  pick(query);
                }}
              />
            </>
          )}

          <Help />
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

          {verdict && given && expected && (
            <VerdictView
              key={executed}
              verdict={verdict}
              given={given}
              expected={expected}
              revealed={revealed}
            />
          )}

          {!outcome ? (
            <p className="card note">
              Napisz zapytanie i naciśnij „Prześwietl”.
              {task && " Wynik zostanie porównany z rozwiązaniem zadania."}
            </p>
          ) : "error" in outcome ? (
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
