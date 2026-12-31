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

export interface Query {
  items: SelectItem[];
  from: { table: string; alias: string | null; span: Span };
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
