import type { Span, Value } from "./types";

export type LogicalOperator = "AND" | "OR" | "XOR";
export type ComparisonOperator = "=" | "<>" | "<" | "<=" | ">" | ">=" | "<=>";
export type ArithmeticOperator = "+" | "-" | "*" | "/" | "DIV" | "MOD";
export type BinaryOperator = LogicalOperator | ComparisonOperator | ArithmeticOperator;

export type AggregateName = "COUNT" | "SUM" | "AVG" | "MIN" | "MAX";

export type Expression = { span: Span } & (
  | { kind: "literal"; value: Value }
  | { kind: "column"; table: string | null; name: string }
  | { kind: "call"; name: string; args: Expression[] }
  /** `arg` is null for COUNT(*). */
  | { kind: "aggregate"; name: AggregateName; arg: Expression | null; distinct: boolean }
  | { kind: "unary"; operator: "NOT" | "-"; operand: Expression }
  | { kind: "binary"; operator: BinaryOperator; left: Expression; right: Expression }
  | { kind: "isNull"; operand: Expression; negated: boolean }
  | { kind: "in"; operand: Expression; list: Expression[]; negated: boolean }
  | { kind: "between"; operand: Expression; low: Expression; high: Expression; negated: boolean }
  | { kind: "like"; operand: Expression; pattern: Expression; negated: boolean }
  /** A subquery used as a single value. */
  | { kind: "subquery"; query: Query }
  | { kind: "exists"; query: Query }
  | { kind: "inQuery"; operand: Expression; query: Query; negated: boolean }
);

export type SubqueryNode = Extract<Expression, { query: Query }>;

export type SelectItem =
  | { kind: "star"; table: string | null; span: Span }
  | { kind: "expression"; expression: Expression; alias: string | null };

export interface TableRef {
  /** The alias, when the table is a subquery. */
  table: string;
  alias: string | null;
  query: Query | null;
  span: Span;
}

export interface Join {
  type: "inner" | "left" | "right";
  /** The words used in the query, e.g. "CROSS JOIN". */
  keyword: string;
  table: TableRef;
  on: Expression | null;
  span: Span;
}

/** Tables joined with JOIN; chains separated by commas are combined afterwards. */
export interface Chain {
  first: TableRef;
  joins: Join[];
}

export interface OrderItem {
  expression: Expression;
  descending: boolean;
}

export interface Limit {
  offset: number;
  count: number;
  span: Span;
}

export interface Query {
  distinct: boolean;
  items: SelectItem[];
  from: Chain[];
  where: Expression | null;
  groupBy: Expression[];
  having: Expression | null;
  orderBy: OrderItem[];
  limit: Limit | null;
  span: Span;
}

/** A table defined by WITH, for the query that follows. */
export interface CommonTable {
  name: string;
  /** The names given in parentheses after the name of the table. */
  columns: string[] | null;
  query: Query;
  span: Span;
}

/** A whole statement: the query and the tables that WITH defines for it. */
export interface Statement extends Query {
  with: CommonTable[];
}

export function children(expression: Expression): Expression[] {
  switch (expression.kind) {
    case "literal":
    case "column":
    case "subquery":
    case "exists":
      // What is inside a subquery belongs to that query.
      return [];
    case "inQuery":
      return [expression.operand];
    case "call":
      return expression.args;
    case "aggregate":
      return expression.arg ? [expression.arg] : [];
    case "unary":
    case "isNull":
      return [expression.operand];
    case "binary":
      return [expression.left, expression.right];
    case "in":
      return [expression.operand, ...expression.list];
    case "between":
      return [expression.operand, expression.low, expression.high];
    case "like":
      return [expression.operand, expression.pattern];
  }
}

export function containsAggregate(expression: Expression): boolean {
  return expression.kind === "aggregate" || children(expression).some(containsAggregate);
}

export const isSubquery = (expression: Expression): expression is SubqueryNode =>
  "query" in expression;

/** The subqueries of an expression, without those nested in other subqueries. */
export function subqueriesIn(expression: Expression): SubqueryNode[] {
  const nested = children(expression).flatMap(subqueriesIn);
  return isSubquery(expression) ? [...nested, expression] : nested;
}

/** Replaces the names defined with AS by their expressions, except inside aggregates. */
export function substitute(expression: Expression, aliases: Map<string, Expression>): Expression {
  if (expression.kind === "column" && expression.table === null) {
    return aliases.get(expression.name.toLowerCase()) ?? expression;
  }
  if (expression.kind === "aggregate") return expression;
  return mapChildren(expression, (child) => substitute(child, aliases));
}

/** The same node with every direct child replaced. */
export function mapChildren(
  expression: Expression,
  map: (child: Expression) => Expression,
): Expression {
  switch (expression.kind) {
    case "literal":
    case "column":
    case "subquery":
    case "exists":
      return expression;
    case "inQuery":
      return { ...expression, operand: map(expression.operand) };
    case "call":
      return { ...expression, args: expression.args.map(map) };
    case "aggregate":
      return { ...expression, arg: expression.arg && map(expression.arg) };
    case "unary":
    case "isNull":
      return { ...expression, operand: map(expression.operand) };
    case "binary":
      return { ...expression, left: map(expression.left), right: map(expression.right) };
    case "in":
      return { ...expression, operand: map(expression.operand), list: expression.list.map(map) };
    case "between":
      return {
        ...expression,
        operand: map(expression.operand),
        low: map(expression.low),
        high: map(expression.high),
      };
    case "like":
      return { ...expression, operand: map(expression.operand), pattern: map(expression.pattern) };
  }
}
