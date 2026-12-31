import type { Span, Value } from "./types";

export type LogicalOperator = "AND" | "OR" | "XOR";
export type ComparisonOperator = "=" | "<>" | "<" | "<=" | ">" | ">=" | "<=>";
export type ArithmeticOperator = "+" | "-" | "*" | "/" | "DIV" | "MOD";
export type BinaryOperator = LogicalOperator | ComparisonOperator | ArithmeticOperator;

export type Expression = { span: Span } & (
  | { kind: "literal"; value: Value }
  | { kind: "column"; table: string | null; name: string }
  | { kind: "call"; name: string; args: Expression[] }
  | { kind: "unary"; operator: "NOT" | "-"; operand: Expression }
  | { kind: "binary"; operator: BinaryOperator; left: Expression; right: Expression }
  | { kind: "isNull"; operand: Expression; negated: boolean }
  | { kind: "in"; operand: Expression; list: Expression[]; negated: boolean }
  | { kind: "between"; operand: Expression; low: Expression; high: Expression; negated: boolean }
  | { kind: "like"; operand: Expression; pattern: Expression; negated: boolean }
);

export type SelectItem =
  | { kind: "star"; table: string | null; span: Span }
  | { kind: "expression"; expression: Expression; alias: string | null };

export interface TableRef {
  table: string;
  alias: string | null;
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

export interface Query {
  items: SelectItem[];
  from: Chain[];
  where: Expression | null;
}

export function children(expression: Expression): Expression[] {
  switch (expression.kind) {
    case "literal":
    case "column":
      return [];
    case "call":
      return expression.args;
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
