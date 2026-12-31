import type { Expression } from "./ast";
import { textOf } from "./scope";

const LOGICAL = ["AND", "OR", "XOR"];

export function atomsOf(expression: Expression): Expression[] {
  if (expression.kind === "unary" && expression.operator === "NOT") {
    return atomsOf(expression.operand);
  }
  if (expression.kind === "binary" && LOGICAL.includes(expression.operator)) {
    return [...atomsOf(expression.left), ...atomsOf(expression.right)];
  }
  return [expression];
}

function logicalOperators(expression: Expression): string[] {
  if (expression.kind === "unary" && expression.operator === "NOT") {
    return logicalOperators(expression.operand);
  }
  if (expression.kind !== "binary" || !LOGICAL.includes(expression.operator)) return [];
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
  if (expression.kind !== "binary" || !LOGICAL.includes(expression.operator)) {
    const text = textOf(sql, expression);
    return text.startsWith("(") && text.endsWith(")") ? text.slice(1, -1) : text;
  }
  const { left, right, operator } = expression;
  const part = (child: Expression) =>
    // A chain of the same operator needs no inner parentheses.
    parenthesize(sql, child, !(child.kind === "binary" && child.operator === operator));
  const joined = `${part(left)} ${operator} ${part(right)}`;
  return nested ? `(${joined})` : joined;
}

/** How a condition is shown: its text, its grouping and the texts of its parts. */
export function describeCondition(sql: string, expression: Expression) {
  return {
    condition: textOf(sql, expression),
    grouping: new Set(logicalOperators(expression)).size > 1 ? parenthesize(sql, expression) : null,
    atoms: atomsOf(expression).map((atom) => textOf(sql, atom)),
  };
}
