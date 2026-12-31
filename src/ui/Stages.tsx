import type { FromStage, QueryResult, SelectStage } from "../engine/execute";
import { JoinView } from "./JoinView";
import { format, Stage, Table } from "./Stage";
import { WhereView } from "./WhereView";

export function Stages({ result }: { result: QueryResult }) {
  const { from, joins, where, select } = result;
  const afterJoins = 2 + joins.length;
  return (
    <>
      <p className="pipeline" data-testid="pipeline">
        FROM: {from.tables.map((table) => format(table.rows.length)).join(", ")} →{" "}
        {joins.map((join, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder
          <span key={index}>JOIN: {format(join.total)} → </span>
        ))}
        {where && <>WHERE: {format(where.kept)} → </>}
        SELECT: {format(select.rows.length)}
      </p>
      <FromView stage={from} />
      {joins.map((join, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder
        <JoinView key={index} stage={join} step={2 + index} />
      ))}
      {where && <WhereView stage={where} step={afterJoins} />}
      <SelectView stage={select} step={where ? afterJoins + 1 : afterJoins} />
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

function SelectView({ stage, step }: { stage: SelectStage; step: number }) {
  return (
    <Stage title={`${step}. SELECT`} summary={`wynik, wierszy: ${format(stage.rows.length)}`}>
      <Table columns={stage.columns} rows={stage.rows} />
    </Stage>
  );
}
