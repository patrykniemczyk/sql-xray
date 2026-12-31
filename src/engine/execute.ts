import type { Expression, Query } from "./ast";
import { type ColumnResolver, compile, toTruth } from "./compile";
import { parse } from "./parser";
import { findPitfalls, type Pitfall } from "./pitfalls";
import { type Column, type Database, SqlError, type Table, type Truth, type Value } from "./types";

export interface FromStage {
  kind: "from";
  table: string;
  alias: string | null;
  columns: Column[];
  rows: Value[][];
}

export interface WhereStage {
  kind: "where";
  condition: string;
  /** Condition with explicit parentheses, present when AND and OR are mixed. */
  grouping: string | null;
  /** Parts of the condition that are not joined by AND, OR, XOR or NOT. */
  atoms: string[];
  /** One entry per row of the FROM stage. */
  rows: { verdict: Truth; atoms: Truth[] }[];
}

export interface SelectStage {
  kind: "select";
  columns: string[];
  rows: Value[][];
  /** Index in the FROM stage of each result row. */
  sourceRows: number[];
}

export interface QueryResult {
  from: FromStage;
  where: WhereStage | null;
  select: SelectStage;
  pitfalls: Pitfall[];
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function runQuery(sql: string, database: Database): QueryResult {
  const query = parse(sql);

  const table = database.find((candidate) => sameName(candidate.name, query.from.table));
  if (!table) {
    const available = database.map((candidate) => candidate.name).join(", ");
    throw new SqlError(
      `Nie ma tabeli „${query.from.table}”. Dostępne tabele: ${available}.`,
      query.from.span,
    );
  }

  const from: FromStage = {
    kind: "from",
    table: table.name,
    alias: query.from.alias,
    columns: table.columns,
    rows: table.rows,
  };

  const where = query.where ? filter(sql, query, table, query.where) : null;
  const sourceRows = table.rows
    .map((_, index) => index)
    .filter((index) => !where || where.rows[index]?.verdict === true);

  return {
    from,
    where,
    select: project(sql, query, table, sourceRows),
    pitfalls: findPitfalls(query),
  };
}

function resolver(query: Query, table: Table, clause: "SELECT" | "WHERE"): ColumnResolver {
  const qualifier = query.from.alias ?? table.name;
  return (requested, name, span) => {
    if (requested !== null && !sameName(requested, qualifier)) {
      throw new SqlError(
        `Nieznana tabela lub alias „${requested}”. W tym zapytaniu użyj „${qualifier}”.`,
        span,
      );
    }
    const index = table.columns.findIndex((column) => sameName(column.name, name));
    const column = table.columns[index];
    if (column) {
      const type = column.type === "int" || column.type === "decimal" ? "number" : column.type;
      return { index, type };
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
    const available = table.columns.map((candidate) => candidate.name).join(", ");
    throw new SqlError(
      `Nie ma kolumny „${name}” w tabeli „${table.name}”. Dostępne kolumny: ${available}.`,
      span,
    );
  };
}

const source = (sql: string, expression: Expression) =>
  sql.slice(expression.span.start, expression.span.end);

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

function filter(sql: string, query: Query, table: Table, condition: Expression): WhereStage {
  const resolve = resolver(query, table, "WHERE");
  const whole = compile(condition, resolve);
  const atoms = atomsOf(condition);
  const compiled = atoms.map((atom) => compile(atom, resolve));

  return {
    kind: "where",
    condition: source(sql, condition),
    grouping: new Set(logicalOperators(condition)).size > 1 ? parenthesize(sql, condition) : null,
    atoms: atoms.map((atom) => source(sql, atom)),
    rows: table.rows.map((row) => ({
      verdict: toTruth(whole.evaluate(row)),
      atoms: compiled.map((atom) => toTruth(atom.evaluate(row))),
    })),
  };
}

function project(sql: string, query: Query, table: Table, sourceRows: number[]): SelectStage {
  const resolve = resolver(query, table, "SELECT");
  const outputs = query.items.flatMap((item) => {
    if (item.kind === "star") {
      return table.columns.map((column) => {
        const { index } = resolve(item.table, column.name, item.span);
        return { name: column.name, value: (row: Value[]) => row[index] ?? null };
      });
    }
    const { expression, alias } = item;
    const compiled = compile(expression, resolve);
    const column =
      expression.kind === "column"
        ? table.columns.find((candidate) => sameName(candidate.name, expression.name))
        : undefined;
    const name = alias ?? column?.name ?? source(sql, expression);
    return [{ name, value: (row: Value[]) => compiled.evaluate(row) }];
  });

  return {
    kind: "select",
    columns: outputs.map((output) => output.name),
    rows: sourceRows.map((index) => outputs.map((output) => output.value(table.rows[index] ?? []))),
    sourceRows,
  };
}
