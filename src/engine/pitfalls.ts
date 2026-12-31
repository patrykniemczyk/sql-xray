import { children, type Expression, type Query } from "./ast";
import type { Span } from "./types";

export interface Pitfall {
  code: "null-comparison";
  message: string;
  span: Span;
}

const NULL_UNSAFE = new Set(["=", "<>", "<", "<=", ">", ">="]);

export function findPitfalls(query: Query): Pitfall[] {
  const found: Pitfall[] = [];

  const visit = (expression: Expression) => {
    if (expression.kind === "binary" && NULL_UNSAFE.has(expression.operator)) {
      const { left, right, operator } = expression;
      if ([left, right].some((side) => side.kind === "literal" && side.value === null)) {
        const advice =
          operator === "="
            ? "Aby znaleźć brakujące wartości, użyj IS NULL."
            : operator === "<>"
              ? "Aby znaleźć uzupełnione wartości, użyj IS NOT NULL."
              : "Do sprawdzania braku wartości służą IS NULL i IS NOT NULL.";
        found.push({
          code: "null-comparison",
          message: `Porównanie z NULL operatorem ${operator} zawsze daje UNKNOWN, nigdy TRUE. ${advice}`,
          span: expression.span,
        });
      }
    }
    children(expression).forEach(visit);
  };

  for (const item of query.items) {
    if (item.kind === "expression") visit(item.expression);
  }
  if (query.where) visit(query.where);
  return found;
}
