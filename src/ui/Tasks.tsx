import type { List } from "../engine/list";
import { list, toArray } from "../engine/list";
import type { Value } from "../engine/types";
import type { Result, Verdict } from "../tasks/check";
import { TASKS, type Task } from "../tasks/tasks";
import { Summary } from "./reveal";
import { format, Table } from "./Stage";

const TOPICS = [...new Set(TASKS.map((task) => task.topic))];

interface ListProps {
  current: Task | null;
  solved: ReadonlySet<string>;
  onPick(task: Task): void;
}

export function TaskList({ current, solved, onPick }: ListProps) {
  return (
    <details className="card chooser tasks">
      <Summary>
        <h2 className="card-title">Zadania</h2>{" "}
        <span className="note">
          rozwiązane: {solved.size} z {TASKS.length}
        </span>
      </Summary>
      {TOPICS.map((topic) => (
        <div className="chip-group" key={topic}>
          <h3>{topic}</h3>
          <div className="chips">
            {TASKS.map((task, index) => {
              const done = solved.has(task.id);
              const name = `${index + 1}. ${task.title}`;
              return (
                task.topic === topic && (
                  <button
                    type="button"
                    key={task.id}
                    className={done ? "chip chip-solved" : "chip"}
                    aria-label={done ? `${name} (rozwiązane)` : name}
                    aria-current={current === task}
                    onClick={() => onPick(task)}
                  >
                    {done && <span aria-hidden="true">✓ </span>}
                    {name}
                  </button>
                )
              );
            })}
          </div>
        </div>
      ))}
    </details>
  );
}

interface CardProps {
  task: Task;
  revealed: boolean;
  onReveal(): void;
  onRun(sql: string): void;
  onPick(task: Task): void;
  onClose(): void;
}

export function TaskCard({ task, revealed, onReveal, onRun, onPick, onClose }: CardProps) {
  const index = TASKS.indexOf(task);
  const next = TASKS[index + 1];
  return (
    <section className="card task" aria-label="Zadanie">
      <h2 className="card-title">
        Zadanie {index + 1} z {TASKS.length} · {task.topic}
      </h2>
      <p>{task.statement}</p>
      {revealed && (
        <>
          <pre>
            <code>{task.solution}</code>
          </pre>
          <p className="note">To jedno z możliwych rozwiązań.</p>
        </>
      )}
      <div className="task-actions">
        {revealed ? (
          <button type="button" onClick={() => onRun(task.solution)}>
            Prześwietl rozwiązanie
          </button>
        ) : (
          <button type="button" onClick={onReveal}>
            Pokaż rozwiązanie
          </button>
        )}
        {next && (
          <button type="button" onClick={() => onPick(next)}>
            Następne zadanie
          </button>
        )}
        <button type="button" onClick={onClose}>
          Zakończ
        </button>
      </div>
    </section>
  );
}

const rowsOf = (rows: Value[][]): List<Value[]> =>
  list(rows.length, (index) => rows[index] as Value[]);

interface VerdictProps {
  verdict: Verdict;
  given: Result;
  expected: Result;
  revealed: boolean;
}

export function VerdictView({ verdict, given, expected, revealed }: VerdictProps) {
  if (verdict.kind === "correct") {
    return (
      <p className="message success" role="status">
        <strong>Dobrze!</strong> Wynik jest zgodny ze wzorcowym.
        {verdict.columnsMoved && " Kolumny są w innej kolejności niż w poleceniu."}
        {revealed
          ? " Rozwiązanie było odsłonięte, więc zadanie nie zostaje oznaczone jako rozwiązane."
          : " Na innych danych zapytanie mogłoby jednak zawieść, więc porównaj je z rozwiązaniem."}
      </p>
    );
  }
  return (
    <div className="message error" role="status">
      <p>
        <strong>Jeszcze nie.</strong>{" "}
        {verdict.kind === "columns" &&
          `Liczba kolumn w wyniku: ${verdict.given}, a polecenie wymaga: ${verdict.expected}.`}
        {verdict.kind === "order" && "Wiersze są właściwe, ale w złej kolejności."}
        {verdict.kind === "rows" &&
          `Brakujące wiersze: ${format(verdict.missing.length)}, nadmiarowe: ${format(
            verdict.extra.length,
          )} (wynik ma mieć ${format(toArray(expected.rows).length)}).`}
      </p>
      {verdict.kind === "rows" && (
        <details>
          <Summary>Pokaż różnice</Summary>
          {verdict.missing.length > 0 && (
            <>
              <h3>Brakuje w Twoim wyniku</h3>
              <Table columns={expected.columns} rows={rowsOf(verdict.missing)} />
            </>
          )}
          {verdict.extra.length > 0 && (
            <>
              <h3>Nie powinno być w wyniku</h3>
              <Table columns={given.columns} rows={rowsOf(verdict.extra)} />
            </>
          )}
        </details>
      )}
    </div>
  );
}
