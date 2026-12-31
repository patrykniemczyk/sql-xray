import { Fragment, useContext, useState } from "react";
import type { FromStage, QueryResult, SelectStage } from "../engine/execute";
import { ValueCell } from "./cells";
import { FilterView } from "./FilterView";
import { GroupView } from "./GroupView";
import { JoinView } from "./JoinView";
import { DistinctView, LimitView, OrderView, ResultView } from "./OrderViews";
import { Scroll } from "./Scroll";
import { format, OpensAlone, Stage, Table } from "./Stage";
import { Nested, SubqueryList, useRuns } from "./Subqueries";
import { usePaged } from "./usePaged";

/** `nested` marks the stages of a subquery. */
export function Stages({ result, nested }: { result: QueryResult; nested?: boolean }) {
  const { from, joins, where, group, having, select, distinct, order, limit } = result;
  // Stages are numbered in the order in which the query is carried out.
  const whereStep = 2 + joins.length;
  const groupStep = whereStep + (where ? 1 : 0);
  const havingStep = groupStep + (group ? 1 : 0);
  const selectStep = havingStep + (having ? 1 : 0);
  const distinctStep = selectStep + 1;
  const orderStep = distinctStep + (distinct ? 1 : 0);
  const limitStep = orderStep + (order ? 1 : 0);
  // Without these stages SELECT already shows the answer.
  const reshaped = Boolean(distinct || order || limit);
  const pipeline = [
    ...result.with.map((table) => `WITH ${table.name}: ${format(table.result.result.rows.length)}`),
    `FROM: ${from.tables.map((table) => format(table.rows.length)).join(", ")}`,
    ...joins.map((join) => `JOIN: ${format(join.total)}`),
    where && `WHERE: ${format(where.kept)}`,
    group && `GROUP BY: ${format(group.groups.length)}`,
    having && `HAVING: ${format(having.kept)}`,
    `SELECT: ${format(select.rows.length)}`,
    distinct && `DISTINCT: ${format(distinct.rows.length)}`,
    order && `ORDER BY: ${format(order.rows.length)}`,
    limit && `LIMIT: ${format(limit.kept)}`,
  ].filter((part) => typeof part === "string");
  const subqueries =
    result.with.length +
    from.tables.filter((table) => table.derived).length +
    [where, having, select].reduce((sum, stage) => sum + (stage?.subqueries.length ?? 0), 0);

  return (
    <OpensAlone value={!nested && subqueries === 1}>
      <p className="pipeline" data-testid={nested ? undefined : "pipeline"}>
        {pipeline.map((part, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder
          <Fragment key={index}>
            {index > 0 && <span className="arrow"> → </span>}
            <span className="pill">{part}</span>
          </Fragment>
        ))}
      </p>
      {result.with.map((table) => (
        <CommonTableView key={table.name} table={table} />
      ))}
      {result.with.length > 0 && <h2 className="main-query">Zapytanie główne</h2>}
      <FromView stage={from} closed={nested} />
      {joins.map((join, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder
        <JoinView key={index} stage={join} step={2 + index} />
      ))}
      {where && <FilterView stage={where} step={whereStep} />}
      {group && <GroupView stage={group} step={groupStep} />}
      {having && <FilterView stage={having} step={havingStep} by={group?.by ?? []} />}
      <SelectView stage={select} step={selectStep} last={!reshaped} />
      {distinct && <DistinctView stage={distinct} step={distinctStep} />}
      {order && <OrderView stage={order} step={orderStep} />}
      {limit && <LimitView stage={limit} step={limitStep} />}
      {reshaped && <ResultView result={result.result} />}
    </OpensAlone>
  );
}

/** A table defined by WITH: what it holds and, on request, how it was made. */
function CommonTableView({ table }: { table: QueryResult["with"][number] }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const alone = useContext(OpensAlone);
  const open = chosen ?? alone;
  const { name, columns, sql, result } = table;
  const { rows } = result.result;
  return (
    <Stage
      title={`WITH ${name}`}
      mark="W"
      summary={`tabela pomocnicza, wierszy: ${format(rows.length)}`}
    >
      <p className="note">Powstaje przed głównym zapytaniem, które używa jej jak zwykłej tabeli.</p>
      <p>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Prześwietl tabelę ${name}`}
          onClick={() => setChosen(!open)}
        >
          prześwietl
        </button>
      </p>
      {open && (
        <Nested title={`Etapy: ${name}`} sql={sql} result={result} asked={chosen === true} />
      )}
      <Table columns={columns} rows={rows} />
    </Stage>
  );
}

type FromTable = FromStage["tables"][number];

function describe({ name, alias, derived, fromWith }: FromTable) {
  if (derived) return `${name} (z podzapytania)`;
  const notes = [fromWith && "z WITH", alias && `alias ${alias}`].filter(Boolean);
  return notes.length > 0 ? `${name} (${notes.join(", ")})` : name;
}

/** A table made by a subquery can show how it was made. */
function Derived({ name, derived }: { name: string; derived: NonNullable<FromTable["derived"]> }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const alone = useContext(OpensAlone);
  const open = chosen ?? alone;
  return (
    <>
      <p>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Prześwietl podzapytanie ${name}`}
          onClick={() => setChosen(!open)}
        >
          prześwietl podzapytanie
        </button>
      </p>
      {open && <Nested title={`Etapy: ${name}`} {...derived} asked={chosen === true} />}
    </>
  );
}

function FromView({ stage, closed }: { stage: FromStage; closed: boolean | undefined }) {
  const [only, ...others] = stage.tables;
  if (only && others.length === 0) {
    return (
      <Stage
        title="1. FROM"
        summary={`tabela ${describe(only)}, wierszy: ${format(only.rows.length)}`}
        closed={closed ?? false}
      >
        {only.derived && <Derived name={only.name} derived={only.derived} />}
        <Table columns={only.columns} rows={only.rows} />
      </Stage>
    );
  }
  return (
    <Stage title="1. FROM" summary={`tabele: ${stage.tables.length}`} closed={closed ?? false}>
      {stage.tables.map((table) => (
        <div key={table.alias ?? table.name}>
          <h3>
            {describe(table)}, wierszy: {format(table.rows.length)}
          </h3>
          {table.derived && <Derived name={table.name} derived={table.derived} />}
          <Table columns={table.columns} rows={table.rows} />
        </div>
      ))}
    </Stage>
  );
}

function SelectView({ stage, step, last }: { stage: SelectStage; step: number; last: boolean }) {
  const count = `wierszy: ${format(stage.rows.length)}`;
  const { visible, first, pager } = usePaged(stage.rows);
  const runs = useRuns(stage.subqueries);
  const { runsAt } = stage;
  return (
    <Stage title={`${step}. SELECT`} summary={last ? `wynik, ${count}` : count}>
      <SubqueryList infos={stage.subqueries} />
      {runsAt ? (
        <>
          {pager}
          <Scroll>
            <table>
              <thead>
                <tr>
                  {runs.headers}
                  {stage.columns.map((column, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat
                    <th key={index}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row, rowIndex) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
                  <tr key={first + rowIndex}>
                    {runs.cells(first + rowIndex, runsAt(first + rowIndex), false)}
                    {row.map((value, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
                      <ValueCell key={index} value={value} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
          {runs.panel}
        </>
      ) : (
        <Table columns={stage.columns} rows={stage.rows} />
      )}
    </Stage>
  );
}
