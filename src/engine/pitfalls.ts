import { children, type Expression, type Query } from "./ast";
import { sameName, textOf } from "./scope";
import type { Span } from "./types";

export interface Pitfall {
  code:
    | "null-comparison"
    | "not-in-null"
    | "outer-column-selected"
    | "same-column"
    | "length-bytes"
    | "missing-join-condition"
    | "left-join-where"
    | "having-row-condition"
    | "ungrouped-column"
    | "count-star-outer-join"
    | "grouped-by-name"
    | "null-group-ranked"
    | "distinct-order"
    | "limit-tie"
    | "limit-without-order";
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
    if (
      expression.kind === "in" &&
      expression.negated &&
      expression.list.some((item) => item.kind === "literal" && item.value === null)
    ) {
      found.push({
        code: "not-in-null",
        message:
          "Na liście po NOT IN jest NULL, więc warunek nigdy nie jest TRUE: gdy wartości nie " +
          "ma na liście, wynik to UNKNOWN. Usuń NULL z listy.",
        span: expression.span,
      });
    }
    if (expression.kind === "call" && expression.name === "LENGTH") {
      found.push({
        code: "length-bytes",
        message:
          "LENGTH liczy bajty, nie litery: polska litera, np. ż, zajmuje 2 bajty. " +
          "Do liczenia znaków użyj CHAR_LENGTH.",
        span: expression.span,
      });
    }
    children(expression).forEach(visit);
  };

  for (const item of query.items) {
    if (item.kind === "expression") visit(item.expression);
  }
  for (const chain of query.from) {
    for (const step of chain.joins) if (step.on) visit(step.on);
  }
  if (query.where) visit(query.where);
  query.groupBy.forEach(visit);
  if (query.having) visit(query.having);
  for (const { expression } of query.orderBy) visit(expression);
  return found;
}

/** Comparisons of a column with itself, typically meant to reach the outer query. */
export function selfComparisons(
  sql: string,
  query: Query,
  references: Map<Span, number>,
): Pitfall[] {
  const found: Pitfall[] = [];
  const visit = (expression: Expression) => {
    if (expression.kind === "binary" && expression.operator === "=") {
      const { left, right } = expression;
      if (
        left.kind === "column" &&
        right.kind === "column" &&
        sameName(left.name, right.name) &&
        references.get(left.span) === references.get(right.span)
      ) {
        found.push({
          code: "same-column",
          message:
            `Warunek „${textOf(sql, expression)}” porównuje kolumnę z nią samą, więc jest TRUE ` +
            "dla każdego wiersza bez NULL. W podzapytaniu nazwa bez aliasu oznacza kolumnę " +
            "tabeli z podzapytania; aby porównać z wierszem zapytania zewnętrznego, nadaj " +
            "tabelom różne aliasy i pisz je przed kolumnami.",
          span: expression.span,
        });
      }
    }
    children(expression).forEach(visit);
  };
  const conditions = query.from.flatMap((chain) => chain.joins.map((step) => step.on));
  for (const condition of [...conditions, query.where, query.having]) {
    if (condition) visit(condition);
  }
  return found;
}
