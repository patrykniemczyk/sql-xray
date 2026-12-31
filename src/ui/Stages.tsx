import { Fragment } from "react";
import type { FromStage, QueryResult, SelectStage } from "../engine/execute";
import { FilterView } from "./FilterView";
import { GroupView } from "./GroupView";
import { JoinView } from "./JoinView";
import { DistinctView, LimitView, OrderView, ResultView } from "./OrderViews";
import { format, Stage, Table } from "./Stage";

export function Stages({ result }: { result: QueryResult }) {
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

  return (
    <>
      <p className="pipeline" data-testid="pipeline">
        {pipeline.map((part, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder
          <Fragment key={index}>
            {index > 0 && <span className="arrow"> → </span>}
            <span className="pill">{part}</span>
          </Fragment>
        ))}
      </p>
      <FromView stage={from} />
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
    </>
  );
}

const describe = ({ name, alias }: FromStage["tables"][number]) =>
  alias ? `${name} (alias ${alias})` : name;

function FromView({ stage }: { stage: FromStage }) {
  const [only, ...others] = stage.tables;
  if (only && others.length === 0) {
    return (
      <Stage
        title="1. FROM"
        summary={`tabela ${describe(only)}, wierszy: ${format(only.rows.length)}`}
      >
        <Table columns={only.columns} rows={only.rows} />
      </Stage>
    );
  }
  return (
    <Stage title="1. FROM" summary={`tabele: ${stage.tables.length}`}>
      {stage.tables.map((table) => (
        <div key={table.alias ?? table.name}>
          <h3>
            {describe(table)}, wierszy: {format(table.rows.length)}
          </h3>
          <Table columns={table.columns} rows={table.rows} />
        </div>
      ))}
    </Stage>
  );
}

function SelectView({ stage, step, last }: { stage: SelectStage; step: number; last: boolean }) {
  const count = `wierszy: ${format(stage.rows.length)}`;
  return (
    <Stage title={`${step}. SELECT`} summary={last ? `wynik, ${count}` : count}>
      <Table columns={stage.columns} rows={stage.rows} />
    </Stage>
  );
}
