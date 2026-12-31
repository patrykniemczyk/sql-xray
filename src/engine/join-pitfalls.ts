import { children, type Expression, type Query } from "./ast";
import type { Pitfall } from "./pitfalls";
import type { Source } from "./relation";
import type { Span } from "./types";

/** Parts of a condition joined by AND at the top level. */
export function conjunctsOf(expression: Expression): Expression[] {
  if (expression.kind === "binary" && expression.operator === "AND") {
    return [...conjunctsOf(expression.left), ...conjunctsOf(expression.right)];
  }
  return [expression];
}

type References = Map<Span, number>;

function tablesOf(expression: Expression, references: References): number[] {
  if (expression.kind === "column") {
    const table = references.get(expression.span);
    return table === undefined ? [] : [table];
  }
  return children(expression).flatMap((child) => tablesOf(child, references));
}

const COMPARISONS = new Set(["=", "<>", "<", "<=", ">", ">=", "<=>"]);

/** Pairs of tables whose rows the condition relates to each other. */
function links(expression: Expression, references: References): [number, number][] {
  if (expression.kind === "binary") {
    const { operator, left, right } = expression;
    if (operator === "AND") return [...links(left, references), ...links(right, references)];
    if (operator === "OR") {
      const other = new Set(links(right, references).map((pair) => pair.join()));
      return links(left, references).filter((pair) => other.has(pair.join()));
    }
    if (!COMPARISONS.has(operator)) return [];
  } else if (!["in", "between", "like"].includes(expression.kind)) {
    return [];
  }
  const [first, ...rest] = children(expression).map((child) => tablesOf(child, references));
  const others = rest.flat();
  return (first ?? []).flatMap((a) =>
    others.filter((b) => a !== b).map((b): [number, number] => [Math.min(a, b), Math.max(a, b)]),
  );
}

function missingCondition(query: Query, sources: Source[], references: References): Pitfall | null {
  const group = sources.map((_, index) => index);
  const find = (index: number): number => {
    const parent = group[index] as number;
    return parent === index ? index : find(parent);
  };
  const conditions = query.from.flatMap((chain) => chain.joins.map((step) => step.on));
  conditions.push(query.where);
  for (const condition of conditions) {
    if (!condition) continue;
    for (const [a, b] of links(condition, references)) group[find(b)] = find(a);
  }

  const separate = sources.findIndex((_, index) => find(index) !== find(0));
  if (separate < 0) return null;

  const refs = query.from.flatMap((chain) => [chain.first, ...chain.joins.map((j) => j.table)]);
  const names = (connected: boolean) =>
    sources
      .filter((_, index) => (find(index) === find(0)) === connected)
      .map((source) => `„${source.qualifier}”`)
      .join(", ");
  return {
    code: "missing-join-condition",
    message:
      `Brakuje warunku łączącego ${names(true)} z ${names(false)}: każdy wiersz jednej strony ` +
      "jest zestawiany z każdym wierszem drugiej. Dodaj w ON lub WHERE porównanie kolumn " +
      "z obu tabel, np. klucza z kluczem obcym.",
    span: refs[separate]?.span ?? { start: 0, end: 0 },
  };
}

/** Whether the value is NULL when every column of the given tables is NULL. */
function isNull(expression: Expression, nullable: Set<number>, references: References): boolean {
  const sub = (child: Expression) => isNull(child, nullable, references);
  switch (expression.kind) {
    case "column":
      return nullable.has(references.get(expression.span) ?? -1);
    case "literal":
      return expression.value === null;
    case "call":
      if (expression.name === "IFNULL" || expression.name === "COALESCE") {
        return expression.args.every(sub);
      }
      if (expression.name === "IF") return expression.args.slice(1).every(sub);
      return expression.args.some(sub);
    case "aggregate":
      // Cannot appear in a condition about rows.
      return false;
    case "unary":
      return sub(expression.operand);
    case "binary": {
      const { operator, left, right } = expression;
      if (operator === "<=>") return false;
      if (operator === "AND" || operator === "OR") return sub(left) && sub(right);
      return sub(left) || sub(right);
    }
    case "isNull":
      return false;
    case "in":
    case "between":
      return sub(expression.operand);
    case "like":
      return sub(expression.operand) || sub(expression.pattern);
    case "inQuery":
      return sub(expression.operand);
    case "subquery":
    case "exists":
      return false;
  }
}

/** Whether the condition cannot be TRUE for a row filled with NULLs by an outer join. */
function rejectsNulls(
  expression: Expression,
  nullable: Set<number>,
  references: References,
): boolean {
  const sub = (child: Expression) => rejectsNulls(child, nullable, references);
  if (expression.kind === "isNull") {
    return expression.negated && isNull(expression.operand, nullable, references);
  }
  if (expression.kind === "binary") {
    if (expression.operator === "AND") return sub(expression.left) || sub(expression.right);
    if (expression.operator === "OR") return sub(expression.left) && sub(expression.right);
  }
  if (expression.kind === "unary" && expression.operator === "NOT") {
    const { operand } = expression;
    if (operand.kind === "isNull") {
      return !operand.negated && isNull(operand.operand, nullable, references);
    }
    return isNull(operand, nullable, references);
  }
  return isNull(expression, nullable, references);
}

function outerJoinUndone(sql: string, query: Query, references: References): Pitfall[] {
  if (!query.where) return [];
  const conjuncts = conjunctsOf(query.where);
  const found: Pitfall[] = [];
  let next = 0;
  for (const chain of query.from) {
    const start = next++;
    for (const step of chain.joins) {
      const added = next++;
      if (step.type === "inner") continue;
      const nullable = new Set(
        step.type === "left"
          ? [added]
          : Array.from({ length: added - start }, (_, index) => start + index),
      );
      for (const conjunct of conjuncts) {
        const concerns = tablesOf(conjunct, references).some((table) => nullable.has(table));
        if (!concerns || !rejectsNulls(conjunct, nullable, references)) continue;
        const text = sql.slice(conjunct.span.start, conjunct.span.end);
        found.push({
          code: "left-join-where",
          message:
            `Warunek „${text}” w WHERE odrzuca wiersze uzupełnione NULL, więc ${step.keyword} ` +
            "działa tu jak zwykłe JOIN. Jeśli wiersze bez pary mają zostać, przenieś ten " +
            "warunek do ON.",
          span: conjunct.span,
        });
      }
    }
  }
  return found;
}

export function findJoinPitfalls(
  sql: string,
  query: Query,
  sources: Source[],
  references: References,
): Pitfall[] {
  const missing = missingCondition(query, sources, references);
  return [...(missing ? [missing] : []), ...outerJoinUndone(sql, query, references)];
}
