import type { Chain, Expression, Join, Query } from "./ast";
import { textKey } from "./collation";
import { type ColumnResolver, type Compiled, compile, toTruth } from "./compile";
import { atomsOf, describeCondition } from "./condition";
import { runSelect } from "./group";
import { conjunctsOf, findJoinPitfalls } from "./join-pitfalls";
import { list } from "./list";
import { parse, quoteName } from "./parser";
import { findPitfalls, type Pitfall, selfComparisons } from "./pitfalls";
import {
  baseRelation,
  type Condition,
  isExtended,
  type Joined,
  join,
  LIMITS,
  type Limits,
  load,
  productRows,
  productSize,
  type Relation,
  type Source,
  selectRows,
} from "./relation";
import { headers, resolver, type Scope, sameName, textOf } from "./scope";
import { type AvailableTable, asTable, Subqueries } from "./subquery";
import type {
  CommonTableStage,
  FilterRow,
  FilterStage,
  JoinSide,
  JoinStage,
  QueryResult,
} from "./trace";
import { type Database, type Span, SqlError, type Value } from "./types";

export type * from "./trace";

const format = (value: number) => value.toLocaleString("pl-PL");

/** A compiled condition together with the column equalities that can speed up a join. */
function joinCondition(
  parts: { expression: Expression; compiled: Compiled }[],
  resolve: ColumnResolver,
  split: number,
): Condition {
  let key: Condition["key"] = null;
  for (const { expression } of parts) {
    if (key || expression.kind !== "binary" || expression.operator !== "=") continue;
    const { left, right } = expression;
    if (left.kind !== "column" || right.kind !== "column") continue;
    const a = resolve(left.table, left.name, left.span);
    const b = resolve(right.table, right.name, right.span);
    if (a.type !== b.type || a.index < split === b.index < split) continue;
    const of =
      a.type === "text" ? (value: Value) => textKey(String(value)) : (value: Value) => value;
    key = { left: Math.min(a.index, b.index), right: Math.max(a.index, b.index), of };
  }
  return {
    key,
    test: (row) => parts.every(({ compiled }) => toTruth(compiled.evaluate(row)) === true),
  };
}

interface Partial {
  relation: Relation;
  /**
   * The logical result is the product of these. There are several only when it was too large to
   * build, and then `relation` holds just the rows that can pass WHERE.
   */
  factors: Relation[];
}

interface Step {
  type: Join["type"];
  title: string;
  on: Expression | null;
  span: Span;
  /** First table visible to ON. */
  chainStart: number;
}

function tooLarge(left: number, right: number, span: Span): SqlError {
  return new SqlError(
    `To złączenie dałoby za dużo danych do przetworzenia (${format(left)} × ${format(right)} ` +
      "możliwych par). Sprawdź, czy wszystkie tabele są połączone warunkiem (ON lub WHERE).",
    span,
  );
}

function joinSide(
  scope: Scope,
  side: Partial,
  partners: Int32Array | null,
  otherTotal: number,
  preserved: boolean,
): JoinSide {
  const { sources } = scope;
  const { relation } = side;
  const total = productSize(side.factors);
  const values = (index: number) =>
    load(sources, relation, index, []).slice(
      sources[relation.first]?.offset,
      sources[relation.end]?.offset,
    );

  const unmatched: number[] = [];
  const multiplied: number[] = [];
  // A product too large to build pairs every row with every row of the other side.
  partners?.forEach((count, index) => {
    if (count === 0) unmatched.push(index);
    else if (count > 1) multiplied.push(index);
  });
  const none = partners ? unmatched.length : otherTotal === 0 ? total : 0;
  const many = partners ? multiplied.length : otherTotal > 1 ? total : 0;

  return {
    label: sources
      .slice(relation.first, relation.end)
      .map((table) => table.qualifier)
      .join(", "),
    columns: headers(sources, relation.first, relation.end),
    total,
    none,
    one: total - none - many,
    many,
    preserved,
    unmatched: list(unmatched.length, (index) => values(unmatched[index] as number)),
    multiplied: list(multiplied.length, (index) => {
      const row = multiplied[index] as number;
      return { values: values(row), partners: partners?.[row] ?? 0 };
    }),
  };
}

interface Where {
  expression: Expression;
  /** Parts of the condition joined by AND at the top level. */
  conjuncts: { expression: Expression; compiled: Compiled; tables: number[] }[];
  resolve: ColumnResolver;
}

function joinStep(
  sql: string,
  scope: Scope,
  where: Where | null,
  left: Partial,
  right: Partial,
  step: Step,
  limits: Limits,
): { result: Partial; stage: JoinStage } {
  const { sources } = scope;
  const first = left.relation.first;
  const end = right.relation.end;
  const leftTotal = productSize(left.factors);
  const rightTotal = productSize(right.factors);
  const split = sources[right.relation.first]?.offset ?? 0;
  const fail = () => tooLarge(leftTotal, rightTotal, step.span);
  const alreadyPartial = left.factors.length > 1 || right.factors.length > 1;

  let condition: Condition | null = null;
  let partial = false;
  let inputs = { left: left.relation, right: right.relation };
  if (step.on) {
    if (alreadyPartial) throw fail();
    const resolve = resolver(scope, "ON", step.chainStart, end);
    compile(step.on, resolve);
    const parts = conjunctsOf(step.on).map((expression) => ({
      expression,
      compiled: compile(expression, resolve),
    }));
    condition = joinCondition(parts, resolve, split);
  } else if (alreadyPartial || leftTotal * rightTotal > limits.rows) {
    // WHERE is applied early to the rows that could pass it; it is checked again later.
    const applicable =
      where?.conjuncts.filter(({ tables }) => tables.every((t) => t >= first && t < end)) ?? [];
    if (!where || applicable.length === 0) throw fail();
    const passes = (parts: typeof applicable) => joinCondition(parts, where.resolve, split).test;
    const before = applicable.filter(({ tables }) => tables.every((t) => t < right.relation.first));
    const after = applicable.filter(
      (part) => !before.includes(part) && part.tables.every((t) => t >= right.relation.first),
    );
    const across = applicable.filter((part) => !before.includes(part) && !after.includes(part));
    // Conditions about one side shrink it before any pair is made.
    inputs = {
      left: selectRows(sources, left.relation, passes(before)),
      right: selectRows(sources, right.relation, passes(after)),
    };
    if (across.length > 0) condition = joinCondition(across, where.resolve, split);
    partial = true;
  }

  const keep = { left: step.type === "left", right: step.type === "right" };
  const joined: Joined | null = join(sources, inputs.left, inputs.right, condition, keep, limits);
  if (!joined) throw fail();

  const factors = partial ? [...left.factors, ...right.factors] : [joined.relation];
  const total = productSize(factors);
  const shown = partial
    ? productRows(
        factors,
        Array.from({ length: Math.min(limits.sample, total) }, (_, i) => i),
      )
    : joined.relation;
  const offset = sources[first]?.offset;
  const stop = sources[end]?.offset;

  return {
    result: { relation: joined.relation, factors },
    stage: {
      kind: "join",
      title: step.title,
      condition: step.on ? textOf(sql, step.on) : null,
      columns: headers(sources, first, end),
      total,
      rows: list(shown.length, (index) => ({
        values: load(sources, shown, index, []).slice(offset, stop),
        extended: isExtended(shown, index),
      })),
      partial,
      left: joinSide(scope, left, partial ? null : joined.leftPartners, rightTotal, keep.left),
      right: joinSide(scope, right, partial ? null : joined.rightPartners, leftTotal, keep.right),
    },
  };
}

function runJoins(
  sql: string,
  scope: Scope,
  where: Where | null,
  limits: Limits,
): { result: Partial; stages: JoinStage[] } {
  const { sources, query } = scope;
  const stages: JoinStage[] = [];
  let next = 0;

  const table = (): Partial => {
    const relation = baseRelation(next, sources[next] as Source);
    next++;
    return { relation, factors: [relation] };
  };

  const step = (left: Partial, right: Partial, options: Step) => {
    const { result, stage } = joinStep(sql, scope, where, left, right, options, limits);
    stages.push(stage);
    return result;
  };

  const chain = ({ joins }: Chain) => {
    const chainStart = next;
    let result = table();
    for (const { type, keyword, on, span, table: ref } of joins) {
      const alias = ref.alias ? ` AS ${ref.alias}` : "";
      const title = `${keyword} ${quoteName(sources[next]?.name ?? ref.table)}${alias}`;
      result = step(result, table(), { type, title, on, span, chainStart });
    }
    return result;
  };

  let result: Partial | undefined;
  for (const item of query.from) {
    const added = chain(item);
    if (!result) {
      result = added;
      continue;
    }
    const names = sources
      .slice(added.relation.first, added.relation.end)
      .map((source) => source.qualifier)
      .join(", ");
    result = step(result, added, {
      type: "inner",
      title: `Przecinek: ${names}`,
      on: null,
      span: item.first.span,
      chainStart: 0,
    });
  }
  return { result: result as Partial, stages };
}

/** Positions of the rows of a relation that pass and do not pass a condition. */
function judge(sources: Source[], relation: Relation, condition: Compiled) {
  const row: Value[] = [];
  const kept: number[] = [];
  const rejected: number[] = [];
  let unknown = 0;
  for (let index = 0; index < relation.length; index++) {
    const truth = toTruth(condition.evaluate(load(sources, relation, index, row)));
    if (truth === true) kept.push(index);
    else rejected.push(index);
    if (truth === null) unknown++;
  }
  return { kept, rejected, unknown };
}

/** The first rows of a product that the condition rejects. */
function sampleRejected(
  sources: Source[],
  factors: Relation[],
  condition: Compiled,
  limits: Limits,
): Relation {
  const total = productSize(factors);
  const row: Value[] = [];
  const found: number[] = [];
  // Bounded in case nearly every row passes.
  const examined = Math.min(total, limits.sample * 200);
  for (let position = 0; position < examined && found.length < limits.sample; position++) {
    const single = productRows(factors, [position]);
    if (toTruth(condition.evaluate(load(sources, single, 0, row))) !== true) found.push(position);
  }
  return productRows(factors, found);
}

function filter(
  sql: string,
  scope: Scope,
  input: Partial,
  expression: Expression,
  limits: Limits,
): { stage: FilterStage; kept: number[] } {
  const { sources } = scope;
  const used = new Set<number>();
  const resolve = resolver(scope, "WHERE", 0, sources.length, used);
  const whole = compile(expression, resolve);
  const atoms = atomsOf(expression);
  const compiled = atoms.map((atom) => compile(atom, resolve));
  const traced = scope.subqueries.trace([expression], resolve);

  const names = headers(sources);
  const order = [...used, ...names.map((_, index) => index).filter((index) => !used.has(index))];

  const rowsOf = (relation: Relation, positions: number[] | null) =>
    list(positions?.length ?? relation.length, (index): FilterRow => {
      const row = load(sources, relation, positions ? (positions[index] as number) : index, []);
      return {
        values: order.map((column) => row[column] ?? null),
        verdict: toTruth(whole.evaluate(row)),
        atoms: compiled.map((atom) => toTruth(atom.evaluate(row))),
        ...(traced.runsAt && { runs: traced.runsAt(row) }),
      };
    });

  const { relation, factors } = input;
  const partial = factors.length > 1;
  const { kept, rejected, unknown } = judge(sources, relation, whole);

  return {
    kept,
    stage: {
      kind: "where",
      ...describeCondition(sql, expression),
      columns: order.map((column) => names[column] as string),
      conditionColumns: used.size,
      total: productSize(factors),
      kept: kept.length,
      unknown: partial ? null : unknown,
      allRows: partial ? null : rowsOf(relation, null),
      keptRows: rowsOf(relation, kept),
      rejectedRows: partial
        ? rowsOf(sampleRejected(sources, factors, whole, limits), null)
        : rowsOf(relation, rejected),
      subqueries: traced.infos,
    },
  };
}

/** Runs one query of a statement; `pending` are the WITH tables it cannot see yet. */
function runSelectQuery(
  sql: string,
  query: Query,
  database: AvailableTable[],
  limits: Limits,
  pending: string[],
): QueryResult {
  const inner = (text: string) => runSelectQuery(text, parse(text), database, limits, pending);
  const subqueries = new Subqueries(sql, database, inner, limits.pairs, pending);
  const sources = subqueries.sources(query);
  const scope: Scope = { sources, query, references: new Map(), subqueries };

  let where: Where | null = null;
  if (query.where) {
    const resolve = resolver(scope, "WHERE");
    compile(query.where, resolve);
    const conjuncts = conjunctsOf(query.where).map((expression) => {
      const used = new Set<number>();
      const tracking = resolver(scope, "WHERE", 0, sources.length, used);
      const compiled = compile(expression, tracking);
      const tables = [...used].map((column) =>
        sources.findLastIndex((table) => table.offset <= column),
      );
      return { expression, compiled, tables };
    });
    where = { expression: query.where, conjuncts, resolve };
  }

  const { result, stages } = runJoins(sql, scope, where, limits);
  const filtered = query.where ? filter(sql, scope, result, query.where, limits) : null;
  const selected = runSelect(sql, scope, result.relation, filtered?.kept ?? null);

  return {
    with: [],
    from: {
      kind: "from",
      tables: sources.map(({ name, qualifier, columns, rows, derived, fromWith }) => ({
        name,
        alias: qualifier === name ? null : qualifier,
        columns: columns.map((column) => column.name),
        rows: list(rows.length, (index) => rows[index] as Value[]),
        derived: derived ?? null,
        fromWith: fromWith ?? false,
      })),
    },
    joins: stages,
    where: filtered?.stage ?? null,
    group: selected.group,
    having: selected.having,
    select: selected.select,
    distinct: selected.distinct,
    order: selected.order,
    limit: selected.limit,
    result: selected.result,
    pitfalls: [
      ...findPitfalls(query),
      ...findJoinPitfalls(sql, query, sources, scope.references),
      ...selfComparisons(sql, query, scope.references),
      ...selected.pitfalls,
      ...subqueries.pitfalls,
    ],
  };
}

export function runQuery(sql: string, database: Database, limits: Limits = LIMITS): QueryResult {
  const { with: definitions, ...query } = parse(sql);
  let tables: AvailableTable[] = database;
  const stages: CommonTableStage[] = [];
  const pitfalls: Pitfall[] = [];

  definitions.forEach((definition, index) => {
    const { name, span } = definition;
    if (stages.some((stage) => sameName(stage.name, name))) {
      throw new SqlError(`Nazwa „${name}” występuje w WITH dwa razy.`, span);
    }
    const pending = definitions.slice(index).map((later) => later.name);
    const result = runSelectQuery(sql, definition.query, tables, limits, pending);
    const table = asTable(name, definition.columns, result, span, `w tabeli „${name}” z WITH`);
    // Like MySQL, a name from WITH hides a table of the same name.
    tables = [
      ...tables.filter((other) => !sameName(other.name, name)),
      { ...table, fromWith: true },
    ];
    stages.push({
      name,
      columns: table.columns.map((column) => column.name),
      sql: sql.slice(definition.query.span.start, definition.query.span.end),
      result,
    });
    pitfalls.push(
      ...result.pitfalls.map((pitfall) => ({
        ...pitfall,
        message: `W tabeli „${name}”: ${pitfall.message}`,
      })),
    );
  });

  const result = runSelectQuery(sql, query, tables, limits, []);
  return { ...result, with: stages, pitfalls: [...pitfalls, ...result.pitfalls] };
}
