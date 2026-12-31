import { type ReactNode, useState } from "react";
import type { FromStage, QueryResult, SelectStage, WhereStage } from "../engine/execute";
import type { Value } from "../engine/types";
import { TruthCell, ValueCell } from "./cells";
import { usePaged } from "./usePaged";

export function Stages({ result }: { result: QueryResult }) {
  const { from, where, select } = result;
  return (
    <>
      <p className="pipeline" data-testid="pipeline">
        FROM: {from.rows.length} → {where && <>WHERE: {select.sourceRows.length} → </>}
        SELECT: {select.rows.length}
      </p>
      <FromView stage={from} />
      {where && <WhereView stage={where} source={from} />}
      <SelectView stage={select} step={where ? 3 : 2} />
    </>
  );
}

function Stage({ title, summary, children }: StageProps) {
  return (
    <section aria-label={title}>
      <details open>
        <summary>
          <h2>{title}</h2> <span>{summary}</span>
        </summary>
        {children}
      </details>
    </section>
  );
}

interface StageProps {
  title: string;
  summary: string;
  children: ReactNode;
}

function Table({ columns, rows }: { columns: string[]; rows: Value[][] }) {
  const { visible, first, pager } = usePaged(rows);
  return (
    <>
      {pager}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {columns.map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, order is fixed
                <th key={index}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
              <tr key={first + rowIndex}>
                {row.map((value, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
                  <ValueCell key={index} value={value} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function FromView({ stage }: { stage: FromStage }) {
  const name = stage.alias ? `${stage.table} (alias ${stage.alias})` : stage.table;
  return (
    <Stage title="1. FROM" summary={`tabela ${name}, wierszy: ${stage.rows.length}`}>
      <Table columns={stage.columns.map((column) => column.name)} rows={stage.rows} />
    </Stage>
  );
}

const FILTERS = [
  { id: "all", label: "wszystkie" },
  { id: "kept", label: "przepuszczone" },
  { id: "rejected", label: "odrzucone" },
] as const;

function WhereView({ stage, source }: { stage: WhereStage; source: FromStage }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const kept = stage.rows.filter((row) => row.verdict === true).length;
  const unknown = stage.rows.filter((row) => row.verdict === null).length;
  const rejected = stage.rows.length - kept;
  // With a single atom equal to the whole condition, its column would repeat the verdict.
  const showAtoms = stage.atoms.length > 1 || stage.atoms[0] !== stage.condition;
  const shown = stage.rows
    .map((row, rowIndex) => ({ row, rowIndex }))
    .filter(({ row }) => filter === "all" || (row.verdict === true) === (filter === "kept"));
  const { visible, pager } = usePaged(shown);

  return (
    <Stage
      title="2. WHERE"
      summary={`przepuszczone: ${kept}, odrzucone: ${rejected} (w tym UNKNOWN: ${unknown})`}
    >
      <p>
        Warunek: <code>{stage.condition}</code>
      </p>
      {stage.grouping && (
        <p className="note">
          AND ma pierwszeństwo przed OR. Ten warunek jest czytany jako:{" "}
          <code>{stage.grouping}</code>
        </p>
      )}
      <p className="note">
        WHERE przepuszcza tylko wiersze z wynikiem TRUE. FALSE i UNKNOWN (porównanie z NULL) są
        odrzucane.
      </p>
      <fieldset>
        <legend>Pokaż wiersze</legend>
        {FILTERS.map((option) => (
          <label key={option.id}>
            <input
              type="radio"
              name="where-filter"
              checked={filter === option.id}
              onChange={() => setFilter(option.id)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      {pager}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>wynik WHERE</th>
              {showAtoms &&
                stage.atoms.map((atom, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: atoms may repeat
                  <th key={index} className="atom">
                    <code>{atom}</code>
                  </th>
                ))}
              {source.columns.map((column) => (
                <th key={column.name}>{column.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map(({ row, rowIndex }) => {
              const passed = row.verdict === true;
              return (
                <tr key={rowIndex} className={passed ? undefined : "rejected"}>
                  <TruthCell truth={row.verdict} />
                  {showAtoms &&
                    row.atoms.map((truth, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: atoms never reorder
                      <TruthCell key={index} truth={truth} />
                    ))}
                  {source.rows[rowIndex]?.map((value, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
                    <ValueCell key={index} value={value} />
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Stage>
  );
}

function SelectView({ stage, step }: { stage: SelectStage; step: number }) {
  return (
    <Stage title={`${step}. SELECT`} summary={`wynik, wierszy: ${stage.rows.length}`}>
      <Table columns={stage.columns} rows={stage.rows} />
    </Stage>
  );
}
