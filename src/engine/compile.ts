import type { ArithmeticOperator, ComparisonOperator, Expression } from "./ast";
import { clean, toNumber } from "./coerce";
import { compareText, likeMatcher } from "./collation";
import { normalizeDate } from "./dates";
import { buildCall } from "./functions";
import { type Span, SqlError, type Truth, type Value } from "./types";

export type StaticType = "number" | "text" | "date" | "null";

export interface Compiled {
  type: StaticType;
  evaluate(row: Value[]): Value;
}

export type ColumnResolver = (
  table: string | null,
  name: string,
  span: Span,
) => { index: number; type: StaticType };

/** Supplies the value of an aggregate where groups exist. */
export type AggregateResolver = (node: Extract<Expression, { kind: "aggregate" }>) => Compiled;

export function toTruth(value: Value): Truth {
  return value === null ? null : toNumber(value) !== 0;
}

const fromTruth = (truth: Truth): Value => (truth === null ? null : truth ? 1 : 0);

const not = (truth: Truth): Truth => (truth === null ? null : !truth);

const and = (a: Truth, b: Truth): Truth => {
  if (a === false || b === false) return false;
  return a === null || b === null ? null : true;
};

const or = (a: Truth, b: Truth): Truth => not(and(not(a), not(b)));

function parseDate(text: string, span: Span): string {
  const date = normalizeDate(text);
  if (date !== null) return date;
  throw new SqlError(`„${text}” to niepoprawna data. Użyj formatu 'RRRR-MM-DD'.`, span);
}

/** Returns a comparison of two values, `null` when either of them is NULL. */
function comparator(
  left: Expression,
  leftType: StaticType,
  right: Expression,
  rightType: StaticType,
): (a: Value, b: Value) => number | null {
  let compare: (a: number | string, b: number | string) => number;

  if (leftType === "date" || rightType === "date") {
    if (leftType === "number" || rightType === "number") {
      const span = { start: left.span.start, end: right.span.end };
      throw new SqlError("Datę porównuj z datą zapisaną jako tekst 'RRRR-MM-DD'.", span);
    }
    for (const side of [left, right]) {
      if (side.kind === "literal" && typeof side.value === "string") {
        parseDate(side.value, side.span);
      }
    }
    compare = (a, b) => {
      const x = parseDate(String(a), left.span);
      const y = parseDate(String(b), right.span);
      return x < y ? -1 : x > y ? 1 : 0;
    };
  } else if (leftType === "text" && rightType === "text") {
    compare = (a, b) => compareText(String(a), String(b));
  } else {
    compare = (a, b) => Math.sign(toNumber(a) - toNumber(b));
  }

  return (a, b) => (a === null || b === null ? null : compare(a, b));
}

const COMPARISON_RESULT: Record<Exclude<ComparisonOperator, "<=>">, (order: number) => boolean> = {
  "=": (order) => order === 0,
  "<>": (order) => order !== 0,
  "<": (order) => order < 0,
  "<=": (order) => order <= 0,
  ">": (order) => order > 0,
  ">=": (order) => order >= 0,
};

const ARITHMETIC: Record<ArithmeticOperator, (a: number, b: number) => number | null> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => (b === 0 ? null : a / b),
  DIV: (a, b) => (b === 0 ? null : Math.trunc(a / b)),
  MOD: (a, b) => (b === 0 ? null : a % b),
};

export function compile(
  expression: Expression,
  resolve: ColumnResolver,
  aggregate?: AggregateResolver,
): Compiled {
  const sub = (child: Expression) => compile(child, resolve, aggregate);
  const boolean = (evaluate: (row: Value[]) => Truth): Compiled => ({
    type: "number",
    evaluate: (row) => fromTruth(evaluate(row)),
  });

  const numeric = (child: Expression): Compiled => {
    const compiled = sub(child);
    if (compiled.type === "date") {
      throw new SqlError("Działania arytmetyczne na datach nie są obsługiwane.", child.span);
    }
    return compiled;
  };

  switch (expression.kind) {
    case "call": {
      const { name, args, span } = expression;
      return buildCall(name, args.map(sub), args, span);
    }

    case "aggregate": {
      if (aggregate) return aggregate(expression);
      throw new SqlError(
        `Funkcji ${expression.name}() nie można użyć w tym miejscu: WHERE i ON sprawdzają ` +
          "pojedyncze wiersze, zanim powstaną grupy. Warunek dotyczący grupy wpisz w HAVING.",
        expression.span,
      );
    }

    case "literal": {
      const { value } = expression;
      const type = value === null ? "null" : typeof value === "number" ? "number" : "text";
      return { type, evaluate: () => value };
    }

    case "column": {
      const { index, type } = resolve(expression.table, expression.name, expression.span);
      return { type, evaluate: (row) => row[index] ?? null };
    }

    case "unary": {
      if (expression.operator === "NOT") {
        const operand = sub(expression.operand);
        return boolean((row) => not(toTruth(operand.evaluate(row))));
      }
      const operand = numeric(expression.operand);
      return {
        type: "number",
        evaluate: (row) => {
          const value = operand.evaluate(row);
          return value === null ? null : 0 - toNumber(value);
        },
      };
    }

    case "binary": {
      const { operator, left, right } = expression;
      switch (operator) {
        case "AND":
        case "OR":
        case "XOR": {
          const a = sub(left);
          const b = sub(right);
          return boolean((row) => {
            const x = toTruth(a.evaluate(row));
            const y = toTruth(b.evaluate(row));
            if (operator === "AND") return and(x, y);
            if (operator === "OR") return or(x, y);
            return x === null || y === null ? null : x !== y;
          });
        }
        case "+":
        case "-":
        case "*":
        case "/":
        case "DIV":
        case "MOD": {
          const a = numeric(left);
          const b = numeric(right);
          const apply = ARITHMETIC[operator];
          return {
            type: "number",
            evaluate: (row) => {
              const x = a.evaluate(row);
              const y = b.evaluate(row);
              if (x === null || y === null) return null;
              const result = apply(toNumber(x), toNumber(y));
              return result === null ? null : clean(result);
            },
          };
        }
        default: {
          const a = sub(left);
          const b = sub(right);
          const compare = comparator(left, a.type, right, b.type);
          return boolean((row) => {
            const x = a.evaluate(row);
            const y = b.evaluate(row);
            if (operator === "<=>") {
              return x === null || y === null ? x === y : compare(x, y) === 0;
            }
            const order = compare(x, y);
            return order === null ? null : COMPARISON_RESULT[operator](order);
          });
        }
      }
    }

    case "isNull": {
      const operand = sub(expression.operand);
      return boolean((row) => (operand.evaluate(row) === null) !== expression.negated);
    }

    case "in": {
      const operand = sub(expression.operand);
      const items = expression.list.map((item) => {
        const compiled = sub(item);
        const compare = comparator(expression.operand, operand.type, item, compiled.type);
        return { compiled, compare };
      });
      return boolean((row) => {
        const value = operand.evaluate(row);
        let found: Truth = false;
        for (const { compiled, compare } of items) {
          const order = compare(value, compiled.evaluate(row));
          found = or(found, order === null ? null : order === 0);
        }
        return expression.negated ? not(found) : found;
      });
    }

    case "between": {
      const operand = sub(expression.operand);
      const low = sub(expression.low);
      const high = sub(expression.high);
      const toLow = comparator(expression.operand, operand.type, expression.low, low.type);
      const toHigh = comparator(expression.operand, operand.type, expression.high, high.type);
      return boolean((row) => {
        const value = operand.evaluate(row);
        const above = toLow(value, low.evaluate(row));
        const below = toHigh(value, high.evaluate(row));
        const inside = and(above === null ? null : above >= 0, below === null ? null : below <= 0);
        return expression.negated ? not(inside) : inside;
      });
    }

    case "like": {
      const operand = sub(expression.operand);
      const pattern = sub(expression.pattern);
      let cached: { pattern: string; matches: (text: string) => boolean } | undefined;
      return boolean((row) => {
        const value = operand.evaluate(row);
        const source = pattern.evaluate(row);
        if (value === null || source === null) return null;
        if (cached?.pattern !== String(source)) {
          cached = { pattern: String(source), matches: likeMatcher(String(source)) };
        }
        return cached.matches(String(value)) !== expression.negated;
      });
    }
  }
}
