import { useContext, useMemo, useState } from "react";
import type { QueryResult, SubqueryInfo, SubqueryRun } from "../engine/execute";
import { toArray } from "../engine/list";
import type { Value } from "../engine/types";
import { reveal } from "./reveal";
import { format, OpensAlone, StageOwner } from "./Stage";
import { Stages } from "./Stages";

type Each = "wiersza" | "grupy";

/** Number of values of a list shown in a cell. */
const SHOWN = 5;

const written = (value: Value) =>
  value === null ? "NULL" : typeof value === "string" ? `'${value}'` : String(value);

/** What a run of a subquery gave to the condition that uses it. */
function answer(kind: SubqueryInfo["kind"], run: SubqueryRun): string {
  if (kind === "exists") return run.count > 0 ? `wierszy: ${format(run.count)}` : "brak wierszy";
  if (kind === "value") {
    return run.count === 0 ? "NULL (brak wierszy)" : String(run.values.at(0) ?? "NULL");
  }
  if (run.count === 0) return "pusta lista";
  const values = toArray(run.values);
  const rest = values.length > SHOWN ? ", …" : "";
  // A NULL changes what NOT IN returns, so it must not hide among the values left out.
  const hidden = values.slice(SHOWN).includes(null) ? ", NULL" : "";
  return `(${values.slice(0, SHOWN).map(written).join(", ")}${rest}${hidden})`;
}

const labelOf = (infos: SubqueryInfo[], info: SubqueryInfo) =>
  infos.length > 1 ? `podzapytanie ${infos.indexOf(info) + 1}` : "podzapytanie";

/** A part of a condition with its subqueries replaced by their names, to keep headers short. */
export function abbreviate(text: string, infos: SubqueryInfo[]): string {
  return infos.reduce((short, info) => {
    const name = `(${labelOf(infos, info)})`;
    return short.replaceAll(info.text, info.kind === "exists" ? `EXISTS ${name}` : name);
  }, text);
}

/** Removes the indentation that lines after the first one had in the whole query. */
function dedent(sql: string): string {
  const [first, ...rest] = sql.split("\n");
  const indents = rest.filter((line) => line.trim()).map((line) => line.search(/\S/));
  const common = indents.length > 0 ? Math.min(...indents) : 0;
  return [first, ...rest.map((line) => line.slice(common))].join("\n");
}

/** The stages of a subquery, shown inside a stage of the query around it. */
export function Nested({
  title,
  sql,
  result,
  asked,
}: {
  title: string;
  sql: string;
  result: QueryResult;
  /** Whether the user has just asked for these stages. */
  asked?: boolean;
}) {
  const outer = useContext(StageOwner);
  return (
    <section className="subquery" aria-label={title} ref={asked ? reveal : undefined}>
      <h3>{title}</h3>
      <pre>
        <code>{dedent(sql)}</code>
      </pre>
      <StageOwner value={outer ? `${outer}, ${title}` : title}>
        <Stages result={result} nested />
      </StageOwner>
    </section>
  );
}

function Run({ title, run, asked }: { title: string; run: SubqueryRun; asked: boolean }) {
  const opened = useMemo(() => run.open(), [run]);
  return <Nested title={title} {...opened} asked={asked} />;
}

interface ListProps {
  infos: SubqueryInfo[];
  /** What a correlated subquery runs for: a row or a group. */
  each?: Each;
}

/** The subqueries of a condition or of SELECT, listed above its table. */
export function SubqueryList({ infos, each = "wiersza" }: ListProps) {
  if (infos.length === 0) return null;
  return (
    <ul className="subqueries">
      {infos.map((info) => (
        <Item
          key={`${info.text} ${infos.indexOf(info)}`}
          info={info}
          label={labelOf(infos, info)}
          each={each}
        />
      ))}
    </ul>
  );
}

function Item({ info, label, each }: { info: SubqueryInfo; label: string; each: Each }) {
  // Null until the button is used.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const alone = useContext(OpensAlone);
  const open = chosen ?? alone;
  const { once } = info;
  return (
    <li>
      <p>
        <strong>{label.charAt(0).toUpperCase() + label.slice(1)}</strong> <code>{info.text}</code>
      </p>
      {once ? (
        <p>
          Nie używa kolumn zapytania zewnętrznego, więc wykonuje się raz. Wynik:{" "}
          <code>{answer(info.kind, once)}</code>{" "}
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Prześwietl ${label}`}
            onClick={() => setChosen(!open)}
          >
            prześwietl
          </button>
        </p>
      ) : (
        <p>
          Skorelowane: używa <code>{info.uses.join(", ")}</code> z zapytania zewnętrznego, więc
          wykonuje się dla {each === "grupy" ? "każdej grupy" : "każdego wiersza"}. Przycisk
          „prześwietl” w tabeli pokazuje jego etapy.
        </p>
      )}
      {open && once && <Run title={`Etapy: ${label}`} run={once} asked={chosen === true} />}
    </li>
  );
}

/**
 * The table columns of correlated subqueries: what each one returned for a row, with a button that
 * opens its stages below the table.
 */
export function useRuns(infos: SubqueryInfo[], each: Each = "wiersza") {
  const [open, setOpen] = useState<{ id: string; title: string; run: SubqueryRun } | null>(null);
  const correlated = infos.filter((info) => !info.once);

  const headers = correlated.map((info) => (
    <th key={labelOf(infos, info)}>{labelOf(infos, info)}</th>
  ));

  const cells = (row: number, runs: SubqueryRun[], withAnswer: boolean) =>
    correlated.map((info, position) => {
      const run = runs[position] as SubqueryRun;
      const label = labelOf(infos, info);
      const id = `${row} ${position}`;
      const expanded = open?.id === id;
      const uses = info.uses
        .map((name, i) => `${name} = ${written(run.bindings[i] ?? null)}`)
        .join(", ");
      return (
        <td key={label} className="action">
          {withAnswer && <span className="answer">{answer(info.kind, run)}</span>}
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`Prześwietl ${label}, wiersz ${row + 1}`}
            onClick={() =>
              setOpen(
                expanded
                  ? null
                  : {
                      id,
                      title: `Dla ${each}: ${uses}${correlated.length > 1 ? ` (${label})` : ""}`,
                      run,
                    },
              )
            }
          >
            prześwietl
          </button>
        </td>
      );
    });

  const panel = open && <Run key={open.id} title={open.title} run={open.run} asked />;

  return { headers, cells, panel, close: () => setOpen(null) };
}
