import type { FromStage, QueryResult, SelectStage } from "../engine/execute";
import { FilterView } from "./FilterView";
import { GroupView } from "./GroupView";
import { JoinView } from "./JoinView";
import { format, Stage, Table } from "./Stage";

export function Stages({ result }: { result: QueryResult }) {
  const { from, joins, where, group, having, select } = result;
  // Stages are numbered in the order in which the query is carried out.
  const whereStep = 2 + joins.length;
  const groupStep = whereStep + (where ? 1 : 0);
  const havingStep = groupStep + (group ? 1 : 0);
  const selectStep = havingStep + (having ? 1 : 0);
  return (
    <>
      <p className="pipeline" data-testid="pipeline">
        FROM: {from.tables.map((table) => format(table.rows.length)).join(", ")} →{" "}
        {joins.map((join, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder
          <span key={index}>JOIN: {format(join.total)} → </span>
        ))}
        {where && <>WHERE: {format(where.kept)} → </>}
        {group && <>GROUP BY: {format(group.groups.length)} → </>}
        {having && <>HAVING: {format(having.kept)} → </>}
        SELECT: {format(select.rows.length)}
      </p>
      <FromView stage={from} />
      {joins.map((join, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder
        <JoinView key={index} stage={join} step={2 + index} />
      ))}
      {where && <FilterView stage={where} step={whereStep} />}
      {group && <GroupView stage={group} step={groupStep} />}
      {having && <FilterView stage={having} step={havingStep} by={group?.by ?? []} />}
      <SelectView stage={select} step={selectStep} />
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
