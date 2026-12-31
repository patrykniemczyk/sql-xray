import type { Chain, Expression, Join, Query } from "./ast";
import { textKey } from "./collation";
import { type ColumnResolver, type Compiled, compile, type StaticType, toTruth } from "./compile";
import { conjunctsOf, findJoinPitfalls } from "./join-pitfalls";
import { type List, list } from "./list";
import { parse, quoteName } from "./parser";
import { findPitfalls, type Pitfall } from "./pitfalls";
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
import { type Database, type Span, SqlError, type Truth, type Value } from "./types";

export interface FromStage {
  kind: "from";
  tables: { name: string; alias: string | null; columns: string[]; rows: List<Value[]> }[];
}

export interface JoinSide {
  /** Names of the tables this side consists of. */
  label: string;
  columns: string[];
  total: number;
  /** Numbers of rows with no partner, one partner and several partners. */
  none: number;
  one: number;
  many: number;
  /** Whether rows without a partner stay in the result, filled with NULLs. */
  preserved: boolean;
  unmatched: List<Value[]>;
  multiplied: List<{ values: Value[]; partners: number }>;
}

export interface JoinStage {
  kind: "join";
  title: string;
  condition: string | null;
  columns: string[];
  total: number;
  /** All result rows, or only the first ones when `partial`. */
  rows: List<{ values: Value[]; extended: boolean }>;
  partial: boolean;
  left: JoinSide;
  right: JoinSide;
}

export interface WhereRow {
  values: Value[];
  verdict: Truth;
  atoms: Truth[];
}

export interface WhereStage {
  kind: "where";
  condition: string;
  /** Condition with explicit parentheses, present when AND and OR are mixed. */
  grouping: string | null;
  /** Parts of the condition that are not joined by AND, OR, XOR or NOT. */
  atoms: string[];
  /** The columns used by the condition come first. */
  columns: string[];
  total: number;
  kept: number;
  /** Not counted when there are too many rows to check all of them. */
  unknown: number | null;
  /** Every row in order; `null` when there are too many rows. */
  allRows: List<WhereRow> | null;
  keptRows: List<WhereRow>;
  /** All rejected rows, or only the first ones when there are too many. */
  rejectedRows: List<WhereRow>;
}

export interface SelectStage {
  kind: "select";
  columns: string[];
  rows: List<Value[]>;
}

export interface QueryResult {
  from: FromStage;
  joins: JoinStage[];
  where: WhereStage | null;
  select: SelectStage;
  pitfalls: Pitfall[];
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const format = (value: number) => value.toLocaleString("pl-PL");

function findSources(query: Query, database: Database): Source[] {
  const sources: Source[] = [];
  let offset = 0;
  for (const chain of query.from) {
    for (const ref of [chain.first, ...chain.joins.map((step) => step.table)]) {
      const table = database.find((candidate) => sameName(candidate.name, ref.table));
      if (!table) {
        const available = database.map((candidate) => candidate.name).join(", ");
        throw new SqlError(
          `Nie ma tabeli „${ref.table}”. Dostępne tabele: ${available}.`,
          ref.span,
        );
      }
      const qualifier = ref.alias ?? table.name;
      if (sources.some((source) => sameName(source.qualifier, qualifier))) {
        throw new SqlError(
          `Nazwa „${qualifier}” występuje w FROM dwa razy. Nadaj tabelom różne aliasy.`,
          ref.span,
        );
      }
      const { columns, rows } = table;
      sources.push({ name: table.name, qualifier, columns, rows, offset });
      offset += columns.length;
    }
  }
  return sources;
}

/** Column names as shown in stage tables: qualified when there are several tables. */
function headers(sources: Source[], first = 0, end = sources.length): string[] {
  return sources
    .slice(first, end)
    .flatMap((source) =>
      source.columns.map((column) =>
        sources.length > 1 ? `${source.qualifier}.${column.name}` : column.name,
      ),
    );
}

interface Scope {
  sources: Source[];
  query: Query;
  /** Table of every resolved column reference. */
  references: Map<Span, number>;
}

/** Resolves columns among the tables `first` to `end`. */
function resolver(
  { sources, query, references }: Scope,
  clause: "SELECT" | "WHERE" | "ON",
  first = 0,
  end = sources.length,
  used?: Set<number>,
): ColumnResolver {
  const visible = sources.slice(first, end);
  const hasColumn = (source: Source, name: string) =>
    source.columns.some((column) => sameName(column.name, name));

  return (requested, name, span) => {
    let candidates = visible;
    if (requested !== null) {
      candidates = visible.filter((source) => sameName(source.qualifier, requested));
      if (candidates.length === 0) {
        if (sources.some((source) => sameName(source.qualifier, requested))) {
          throw new SqlError(
            `Tabela „${requested}” nie jest widoczna w tym warunku ON, bo dołączana jest ` +
              "w innym miejscu FROM.",
            span,
          );
        }
        const aliased = sources.find((source) => sameName(source.name, requested));
        const names = visible.map((source) => `„${source.qualifier}”`).join(", ");
        throw new SqlError(
          aliased
            ? `Tabela „${aliased.name}” ma alias „${aliased.qualifier}” i trzeba go używać.`
            : `Nieznana tabela lub alias „${requested}”. W tym zapytaniu użyj ${names}.`,
          span,
        );
      }
    }

    const matches = candidates.filter((source) => hasColumn(source, name));
    const source = matches[0];
    if (matches.length > 1) {
      const options = matches.map((match) => `${match.qualifier}.${name}`).join(" lub ");
      throw new SqlError(`Kolumna „${name}” jest w kilku tabelach. Napisz ${options}.`, span);
    }
    if (source) {
      const column = source.columns.findIndex((candidate) => sameName(candidate.name, name));
      const declared = source.columns[column]?.type;
      const type: StaticType =
        declared === "int" || declared === "decimal" ? "number" : (declared ?? "null");
      references.set(span, sources.indexOf(source));
      used?.add(source.offset + column);
      return { index: source.offset + column, type };
    }

    const isAlias = query.items.some(
      (item) => item.kind === "expression" && item.alias && sameName(item.alias, name),
    );
    if (clause === "WHERE" && isAlias) {
      throw new SqlError(
        `Alias „${name}” z SELECT nie jest widoczny w WHERE, bo WHERE wykonuje się wcześniej. ` +
          "Powtórz w WHERE całe wyrażenie.",
        span,
      );
    }
    const where =
      candidates.length === 1
        ? `w tabeli „${candidates[0]?.name}”`
        : `w tabelach ${candidates.map((candidate) => `„${candidate.name}”`).join(", ")}`;
    const available = candidates
      .flatMap((candidate) => candidate.columns.map((column) => column.name))
      .join(", ");
    throw new SqlError(`Nie ma kolumny „${name}” ${where}. Dostępne kolumny: ${available}.`, span);
  };
}

const source = (sql: string, expression: Expression) =>
  sql.slice(expression.span.start, expression.span.end);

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
      condition: step.on ? source(sql, step.on) : null,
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

function atomsOf(expression: Expression): Expression[] {
  if (expression.kind === "unary" && expression.operator === "NOT") {
    return atomsOf(expression.operand);
  }
  if (expression.kind === "binary" && ["AND", "OR", "XOR"].includes(expression.operator)) {
    return [...atomsOf(expression.left), ...atomsOf(expression.right)];
  }
  return [expression];
}

function logicalOperators(expression: Expression): string[] {
  if (expression.kind === "unary" && expression.operator === "NOT") {
    return logicalOperators(expression.operand);
  }
  if (expression.kind !== "binary" || !["AND", "OR", "XOR"].includes(expression.operator)) {
    return [];
  }
  return [
    expression.operator,
    ...logicalOperators(expression.left),
    ...logicalOperators(expression.right),
  ];
}

function parenthesize(sql: string, expression: Expression, nested = false): string {
  if (expression.kind === "unary" && expression.operator === "NOT") {
    return `NOT ${parenthesize(sql, expression.operand, true)}`;
  }
  if (expression.kind !== "binary" || !["AND", "OR", "XOR"].includes(expression.operator)) {
    const text = source(sql, expression);
    return text.startsWith("(") && text.endsWith(")") ? text.slice(1, -1) : text;
  }
  const { left, right, operator } = expression;
  const part = (child: Expression) =>
    // A chain of the same operator needs no inner parentheses.
    parenthesize(sql, child, !(child.kind === "binary" && child.operator === operator));
  const joined = `${part(left)} ${operator} ${part(right)}`;
  return nested ? `(${joined})` : joined;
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
): { stage: WhereStage; kept: number[] } {
  const { sources } = scope;
  const used = new Set<number>();
  const resolve = resolver(scope, "WHERE", 0, sources.length, used);
  const whole = compile(expression, resolve);
  const atoms = atomsOf(expression);
  const compiled = atoms.map((atom) => compile(atom, resolve));

  const names = headers(sources);
  const order = [...used, ...names.map((_, index) => index).filter((index) => !used.has(index))];

  const rowsOf = (relation: Relation, positions: number[] | null) =>
    list(positions?.length ?? relation.length, (index): WhereRow => {
      const row = load(sources, relation, positions ? (positions[index] as number) : index, []);
      return {
        values: order.map((column) => row[column] ?? null),
        verdict: toTruth(whole.evaluate(row)),
        atoms: compiled.map((atom) => toTruth(atom.evaluate(row))),
      };
    });

  const { relation, factors } = input;
  const partial = factors.length > 1;
  const { kept, rejected, unknown } = judge(sources, relation, whole);

  return {
    kept,
    stage: {
      kind: "where",
      condition: source(sql, expression),
      grouping:
        new Set(logicalOperators(expression)).size > 1 ? parenthesize(sql, expression) : null,
      atoms: atoms.map((atom) => source(sql, atom)),
      columns: order.map((column) => names[column] as string),
      total: productSize(factors),
      kept: kept.length,
      unknown: partial ? null : unknown,
      allRows: partial ? null : rowsOf(relation, null),
      keptRows: rowsOf(relation, kept),
      rejectedRows: partial
        ? rowsOf(sampleRejected(sources, factors, whole, limits), null)
        : rowsOf(relation, rejected),
    },
  };
}

function project(
  sql: string,
  scope: Scope,
  relation: Relation,
  kept: number[] | null,
): SelectStage {
  const { sources, query } = scope;
  const resolve = resolver(scope, "SELECT");
  const computed: Compiled[] = [];

  const outputs = query.items.flatMap((item) => {
    if (item.kind === "star") {
      const tables = sources.filter(
        (table) => item.table === null || sameName(table.qualifier, item.table),
      );
      // Reports an unknown qualifier.
      if (tables.length === 0) resolve(item.table, "*", item.span);
      return tables.flatMap((table) =>
        table.columns.map((column, index) => ({
          name: column.name,
          value: (row: Value[]) => row[table.offset + index] ?? null,
        })),
      );
    }
    const { expression, alias } = item;
    const compiled = compile(expression, resolve);
    computed.push(compiled);
    let name = alias;
    if (name === null && expression.kind === "column") {
      const table = sources[scope.references.get(expression.span) ?? -1];
      const column = table?.columns.find((candidate) => sameName(candidate.name, expression.name));
      name = column?.name ?? null;
    }
    return [{ name: name ?? source(sql, expression), value: compiled.evaluate }];
  });

  const length = kept?.length ?? relation.length;
  const rowAt = (index: number) =>
    load(sources, relation, kept ? (kept[index] as number) : index, []);
  // Rows are built on demand, so evaluation errors have to be found now.
  const row: Value[] = [];
  for (let index = 0; index < length; index++) {
    load(sources, relation, kept ? (kept[index] as number) : index, row);
    for (const expression of computed) expression.evaluate(row);
  }

  return {
    kind: "select",
    columns: outputs.map((output) => output.name),
    rows: list(length, (index) => {
      const values = rowAt(index);
      return outputs.map((output) => output.value(values));
    }),
  };
}

export function runQuery(sql: string, database: Database, limits: Limits = LIMITS): QueryResult {
  const query = parse(sql);
  const sources = findSources(query, database);
  const scope: Scope = { sources, query, references: new Map() };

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
  const select = project(sql, scope, result.relation, filtered?.kept ?? null);

  return {
    from: {
      kind: "from",
      tables: sources.map(({ name, qualifier, columns, rows }) => ({
        name,
        alias: qualifier === name ? null : qualifier,
        columns: columns.map((column) => column.name),
        rows: list(rows.length, (index) => rows[index] as Value[]),
      })),
    },
    joins: stages,
    where: filtered?.stage ?? null,
    select,
    pitfalls: [...findPitfalls(query), ...findJoinPitfalls(sql, query, sources, scope.references)],
  };
}
