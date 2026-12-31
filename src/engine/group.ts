/** Everything that happens after WHERE: GROUP BY, HAVING, SELECT and what follows it. */
import { aggregate, compareValues, valueKey } from "./aggregate";
import {
  type AggregateName,
  children,
  containsAggregate,
  type Expression,
  substitute,
} from "./ast";
import {
  type AggregateResolver,
  type ColumnResolver,
  type Compiled,
  compile,
  toTruth,
} from "./compile";
import { atomsOf, describeCondition } from "./condition";
import {
  countOfExtendedRows,
  type Difference,
  type GroupedColumn,
  groupedByName,
  nullGroupRanked,
  ungroupedColumns,
} from "./group-pitfalls";
import { conjunctsOf } from "./join-pitfalls";
import { type List, list } from "./list";
import { type Finished, finishQuery, type Output, planOrder } from "./order";
import type { Pitfall } from "./pitfalls";
import { load, type Relation } from "./relation";
import { headers, resolver, type Scope, sameName, textOf } from "./scope";
import type { Subqueries } from "./subquery";
import type { FilterRow, FilterStage, GroupStage, SelectStage } from "./trace";
import { type Span, SqlError, type Value } from "./types";

interface Slot {
  name: AggregateName;
  /** `null` for COUNT(*). */
  arg: Compiled | null;
  distinct: boolean;
  text: string;
  span: Span;
}

interface Group {
  /** Positions of its rows in the relation. */
  members: number[];
  keys: Value[];
  /** Values of the aggregates. */
  results: Value[];
}

export interface Selected extends Finished {
  group: GroupStage | null;
  having: FilterStage | null;
  select: SelectStage;
}

/** SELECT items with `*` replaced by the columns it stands for. */
function outputsOf(sql: string, { sources, query }: Scope, resolve: ColumnResolver): Output[] {
  const columns = sources.flatMap((source) => source.columns);
  return query.items.flatMap((item): Output[] => {
    if (item.kind === "star") {
      const tables = sources.filter(
        (table) => item.table === null || sameName(table.qualifier, item.table),
      );
      // Reports an unknown qualifier.
      if (tables.length === 0) resolve(item.table, "*", item.span);
      return tables.flatMap((table) =>
        table.columns.map(({ name }) => ({
          name,
          expression: { kind: "column", table: table.qualifier, name, span: item.span },
        })),
      );
    }
    const { expression, alias } = item;
    let name = alias;
    if (name === null && expression.kind === "column") {
      const { index } = resolve(expression.table, expression.name, expression.span);
      name = columns[index]?.name ?? null;
    }
    return [{ name: name ?? textOf(sql, expression), expression }];
  });
}

/** The largest parts of an expression that contain no aggregate. */
function freeParts(expression: Expression): Expression[] {
  if (!containsAggregate(expression)) return expression.kind === "literal" ? [] : [expression];
  if (expression.kind === "aggregate") return [];
  return children(expression).flatMap(freeParts);
}

/** Collects the aggregates of a query; their values follow the columns of a group row. */
function collectAggregates(sql: string, width: number, resolve: ColumnResolver) {
  const slots: Slot[] = [];
  const compileAggregate: AggregateResolver = (node) => {
    const text = textOf(sql, node);
    let index = slots.findIndex((slot) => slot.text === text);
    if (index < 0) {
      if (node.arg && containsAggregate(node.arg)) {
        throw new SqlError("Funkcji agregujących nie można zagnieżdżać.", node.span);
      }
      const arg = node.arg && compile(node.arg, resolve);
      if (arg?.type === "date" && (node.name === "SUM" || node.name === "AVG")) {
        throw new SqlError(`${node.name}() nie działa na datach.`, node.span);
      }
      const { name, distinct, span } = node;
      index = slots.push({ name, arg, distinct, text, span }) - 1;
    }
    const slot = slots[index] as Slot;
    const ordered = slot.name === "MIN" || slot.name === "MAX";
    const at = width + index;
    return {
      type: ordered ? (slot.arg?.type ?? "null") : "number",
      evaluate: (row) => row[at] ?? null,
    };
  };
  return { slots, compileAggregate };
}

type Traced = ReturnType<Subqueries["trace"]>;

interface Verdicts {
  stage: FilterStage;
  /** Indexes of the rows or groups that passed. */
  kept: number[];
}

/** Judges rows or groups with the HAVING condition. */
function judge(
  sql: string,
  having: Expression,
  compileCondition: (part: Expression) => Compiled,
  count: number,
  rowAt: (index: number) => Value[],
  shown: { columns: string[]; row(index: number): Pick<FilterRow, "values" | "members"> },
  traced: Traced,
): Verdicts {
  const whole = compileCondition(having);
  const atoms = atomsOf(having).map(compileCondition);
  const kept: number[] = [];
  const rejected: number[] = [];
  let unknown = 0;
  for (let index = 0; index < count; index++) {
    const row = rowAt(index);
    const truth = toTruth(whole.evaluate(row));
    for (const atom of atoms) atom.evaluate(row);
    if (truth === true) kept.push(index);
    else rejected.push(index);
    if (truth === null) unknown++;
  }

  const rows = (indexes: number[] | null) =>
    list(indexes?.length ?? count, (position): FilterRow => {
      const index = indexes ? (indexes[position] as number) : position;
      const row = rowAt(index);
      return {
        ...shown.row(index),
        verdict: toTruth(whole.evaluate(row)),
        atoms: atoms.map((atom) => toTruth(atom.evaluate(row))),
        ...(traced.runsAt && { runs: traced.runsAt(row) }),
      };
    });

  return {
    kept,
    stage: {
      kind: "having",
      ...describeCondition(sql, having),
      columns: shown.columns,
      conditionColumns: 0,
      total: count,
      kept: kept.length,
      unknown,
      allRows: rows(null),
      keptRows: rows(kept),
      rejectedRows: rows(rejected),
      subqueries: traced.infos,
    },
  };
}

function selectStage(
  outputs: Output[],
  compiled: Compiled[],
  count: number,
  rowAt: (index: number) => Value[],
  traced: Traced,
): SelectStage {
  // Rows are built on demand, so evaluation errors have to be found now.
  for (let index = 0; index < count; index++) {
    const row = rowAt(index);
    for (const output of compiled) output.evaluate(row);
  }
  const { runsAt } = traced;
  return {
    kind: "select",
    columns: outputs.map((output) => output.name),
    types: compiled.map((output) => output.type),
    rows: list(count, (index) => {
      const row = rowAt(index);
      return compiled.map((output) => output.evaluate(row));
    }),
    subqueries: traced.infos,
    runsAt: runsAt && ((index) => runsAt(rowAt(index))),
  };
}

function partition(
  positions: number[],
  keys: Compiled[],
  rowAt: (position: number) => Value[],
): Group[] {
  // Without GROUP BY there is one group, even when there are no rows.
  if (keys.length === 0) return [{ members: positions, keys: [], results: [] }];

  const groups = new Map<string, Group>();
  for (const position of positions) {
    const row = rowAt(position);
    const values = keys.map((key) => key.evaluate(row));
    const id = JSON.stringify(values.map(valueKey));
    const group = groups.get(id);
    if (group) group.members.push(position);
    else groups.set(id, { members: [position], keys: values, results: [] });
  }
  // MariaDB returns groups sorted by their keys.
  return [...groups.values()].sort((a, b) => {
    for (const [index, key] of a.keys.entries()) {
      const order = compareValues(key, b.keys[index] ?? null);
      if (order !== 0) return order;
    }
    return 0;
  });
}

export function runSelect(
  sql: string,
  scope: Scope,
  relation: Relation,
  kept: number[] | null,
): Selected {
  const { sources, query } = scope;
  const resolve = resolver(scope, "SELECT");
  const outputs = outputsOf(sql, scope, resolve);
  const aliases = new Map<string, Expression>();
  for (const item of query.items) {
    if (item.kind === "expression" && item.alias) {
      aliases.set(item.alias.toLowerCase(), item.expression);
    }
  }

  const { having } = query;
  const condition = having && substitute(having, aliases);
  const columnNames = sources.flatMap((source) => source.columns.map((column) => column.name));
  const plan = planOrder(sql, query, outputs, aliases, columnNames, resolve);
  const grouped =
    query.groupBy.length > 0 ||
    outputs.some((output) => containsAggregate(output.expression)) ||
    (condition !== null && containsAggregate(condition)) ||
    plan.extra.some((key) => containsAggregate(key.expression));

  const positions = kept ?? Array.from({ length: relation.length }, (_, index) => index);
  const rowAt = (position: number) => load(sources, relation, position, []);
  const names = headers(sources);

  const keys = query.groupBy.map((item) => {
    let expression = item;
    let text = textOf(sql, item);
    if (item.kind === "literal" && Number.isInteger(item.value)) {
      const output = outputs[Number(item.value) - 1];
      if (!output) {
        throw new SqlError(`W SELECT nie ma kolumny numer ${item.value}.`, item.span);
      }
      ({ expression, name: text } = output);
    } else if (item.kind === "column" && item.table === null) {
      // A column of a table comes before an alias of the same name.
      const isColumn = sources.some((source) =>
        source.columns.some((column) => sameName(column.name, item.name)),
      );
      if (!isColumn) expression = aliases.get(item.name.toLowerCase()) ?? item;
    }
    if (containsAggregate(expression)) {
      throw new SqlError(
        "Nie można grupować po funkcji agregującej: grupy powstają, zanim cokolwiek " +
          "zostanie policzone.",
        item.span,
      );
    }
    return { expression, text, span: item.span, compiled: compile(expression, resolve) };
  });

  if (having) checkHavingColumns(having, aliases, outputs, keys, resolve);
  const pitfalls = having ? rowConditions(sql, having, aliases) : [];
  const tracedSelect = () =>
    scope.subqueries.trace(
      outputs.map((output) => output.expression),
      resolve,
    );
  const tracedHaving = () => scope.subqueries.trace(condition ? [condition] : [], resolve);

  if (!grouped) {
    const compiled = outputs.map((output) => compile(output.expression, resolve));
    const extra = plan.extra.map((key) => compile(key.expression, resolve));
    const filtered = having
      ? judge(
          sql,
          having,
          (part) => compile(substitute(part, aliases), resolve),
          positions.length,
          (index) => rowAt(positions[index] as number),
          { columns: names, row: (index) => ({ values: rowAt(positions[index] as number) }) },
          tracedHaving(),
        )
      : null;
    const passed = filtered?.kept;
    const inputAt = (index: number) =>
      rowAt(positions[passed ? (passed[index] as number) : index] as number);
    const count = passed?.length ?? positions.length;
    const select = selectStage(outputs, compiled, count, inputAt, tracedSelect());
    const finished = finishQuery({
      query,
      select,
      plan,
      extraAt: (index) => {
        const row = inputAt(index);
        return extra.map((key) => key.evaluate(row));
      },
      sources: { columns: names, at: inputAt },
    });
    return {
      group: null,
      having: filtered?.stage ?? null,
      select,
      ...finished,
      pitfalls: [...pitfalls, ...finished.pitfalls],
    };
  }

  const width = names.length;
  const { slots, compileAggregate } = collectAggregates(sql, width, resolve);
  const compileGrouped = (expression: Expression) => compile(expression, resolve, compileAggregate);
  const compiled = outputs.map((output) => compileGrouped(output.expression));
  // Registers the aggregates used only by HAVING or ORDER BY.
  if (condition) compileGrouped(condition);
  const extra = plan.extra.map((key) => compileGrouped(key.expression));

  const free = new Map<string, { span: Span; compiled: Compiled; difference?: Difference }>();
  const expressions = [
    ...outputs.map((output) => output.expression),
    ...(condition ? [condition] : []),
    ...plan.extra.map((key) => key.expression),
  ];
  for (const part of expressions.flatMap(freeParts)) {
    const text =
      part.kind === "column"
        ? (names[resolve(part.table, part.name, part.span).index] as string)
        : textOf(sql, part);
    if (!free.has(text)) free.set(text, { span: part.span, compiled: compile(part, resolve) });
  }

  const groups = partition(
    positions,
    keys.map((key) => key.compiled),
    rowAt,
  );

  const row: Value[] = [];
  for (const group of groups) {
    const inputs = slots.map((): (number | string)[] => []);
    const first = new Map<string, Value>();
    for (const position of group.members) {
      load(sources, relation, position, row);
      slots.forEach(({ arg }, slot) => {
        const value = arg ? arg.evaluate(row) : 1;
        if (value !== null) inputs[slot]?.push(value);
      });
      for (const [text, part] of free) {
        if (part.difference) continue;
        const value = part.compiled.evaluate(row);
        const seen = first.get(text);
        if (seen === undefined) first.set(text, value);
        else if (valueKey(seen) !== valueKey(value)) {
          const values: [Value, Value] = [seen, value];
          part.difference = { text, span: part.span, values, keys: group.keys };
        }
      }
    }
    group.results = slots.map(({ name, distinct }, slot) => {
      const values = inputs[slot] ?? [];
      const unique = () => [...new Map(values.map((value) => [valueKey(value), value])).values()];
      return aggregate(name, distinct ? unique() : values);
    });
  }

  /** The first row of a group, followed by the values of the aggregates. */
  const groupRow = (index: number): Value[] => {
    const { members, results } = groups[index] as Group;
    const [position] = members;
    const values = position === undefined ? new Array<Value>(width).fill(null) : rowAt(position);
    return [...values, ...results];
  };

  // The columns named in GROUP BY come first in the tables of group members.
  const groupedColumns = keys.flatMap((key): (GroupedColumn & { index: number })[] => {
    const { expression, text, span } = key;
    if (expression.kind !== "column") return [];
    const { index } = resolve(expression.table, expression.name, expression.span);
    const table = sources.findLastIndex((source) => source.offset <= index);
    const column = index - (sources[table]?.offset ?? 0);
    return [{ index, table, column, text, span }];
  });
  const order = [...new Set([...groupedColumns.map((column) => column.index), ...names.keys()])];
  const memberColumns = order.map((column) => names[column] as string);
  const membersOf = ({ members }: Group): List<Value[]> =>
    list(members.length, (index) => {
      const values = rowAt(members[index] as number);
      return order.map((column) => values[column] ?? null);
    });

  const by = keys.map((key) => key.text);
  const columns = [...by, "wierszy w grupie", ...slots.map((slot) => slot.text)];
  const shown = (index: number) => {
    const group = groups[index] as Group;
    return {
      values: [...group.keys, group.members.length, ...group.results],
      members: membersOf(group),
    };
  };

  const filtered = having
    ? judge(
        sql,
        having,
        (part) => compileGrouped(substitute(part, aliases)),
        groups.length,
        groupRow,
        { columns, row: shown },
        tracedHaving(),
      )
    : null;
  if (filtered) {
    filtered.stage.memberColumns = memberColumns;
    filtered.stage.conditionColumns = query.groupBy.length;
  }

  const passed = filtered?.kept ?? [...groups.keys()];
  const inputAt = (index: number) => groupRow(passed[index] as number);
  const select = selectStage(outputs, compiled, passed.length, inputAt, tracedSelect());
  const finished = finishQuery({
    query,
    select,
    plan,
    extraAt: (index) => {
      const values = inputAt(index);
      return extra.map((key) => key.evaluate(values));
    },
    sources: { columns: select.columns, at: (index) => select.rows.at(index) },
  });

  const differences = [...free.values()].flatMap((part) => part.difference ?? []);
  const countStar = slots.find((slot) => slot.arg === null);
  // Only a ranking: sorted groups of which LIMIT keeps some.
  const ranked =
    query.orderBy.length > 0 && finished.limit && finished.limit.kept < finished.limit.total
      ? Array.from(
          { length: finished.chosen.length },
          (_, index) => groups[passed[finished.chosen.at(index)] as number] as Group,
        )
      : [];
  return {
    group: {
      kind: "group",
      by,
      columns,
      memberColumns,
      groups: list(groups.length, shown),
    },
    having: filtered?.stage ?? null,
    select,
    ...finished,
    pitfalls: [
      ...pitfalls,
      ...ungroupedColumns(differences, by),
      ...(countStar ? countOfExtendedRows(sources, relation, positions, countStar.span) : []),
      ...groupedByName(sources, relation, groups, groupedColumns),
      ...nullGroupRanked(sql, ranked, keys),
      ...finished.pitfalls,
    ],
  };
}

/** Like MySQL, HAVING sees aggregates, aliases and the columns of GROUP BY and SELECT. */
function checkHavingColumns(
  having: Expression,
  aliases: Map<string, Expression>,
  outputs: Output[],
  keys: { expression: Expression }[],
  resolve: ColumnResolver,
): void {
  const allowed = new Set<number>();
  const allow = (expression: Expression) => {
    if (expression.kind === "column") {
      allowed.add(resolve(expression.table, expression.name, expression.span).index);
    }
    children(expression).forEach(allow);
  };
  for (const { expression } of keys) allow(expression);
  for (const { expression } of outputs) if (expression.kind === "column") allow(expression);

  const check = (expression: Expression) => {
    if (expression.kind === "aggregate") return;
    if (expression.kind === "column") {
      if (expression.table === null && aliases.has(expression.name.toLowerCase())) return;
      const { index } = resolve(expression.table, expression.name, expression.span);
      if (!allowed.has(index)) {
        throw new SqlError(
          `W HAVING nie można użyć kolumny „${expression.name}”: nie ma jej w GROUP BY ani ` +
            "w SELECT. Warunek na pojedynczych wierszach wpisz w WHERE.",
          expression.span,
        );
      }
    }
    children(expression).forEach(check);
  };
  check(having);
}

/** Parts of HAVING that say nothing about groups belong in WHERE. */
function rowConditions(
  sql: string,
  having: Expression,
  aliases: Map<string, Expression>,
): Pitfall[] {
  return conjunctsOf(having)
    .filter((part) => !containsAggregate(substitute(part, aliases)))
    .map((part) => ({
      code: "having-row-condition",
      message:
        `Warunek „${textOf(sql, part)}” w HAVING nie używa funkcji agregującej. HAVING służy ` +
        "do warunków na grupach; warunek na pojedynczych wierszach wpisz w WHERE, który " +
        "odrzuci je jeszcze przed grupowaniem.",
      span: part.span,
    }));
}
