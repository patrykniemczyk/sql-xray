import type { Expression } from "./ast";
import { clean, toNumber } from "./coerce";
import type { Compiled, StaticType } from "./compile";
import { normalizeDate } from "./dates";
import { type Span, SqlError, type Value } from "./types";

type NotNull = number | string;

interface SqlFunction {
  min: number;
  max: number;
  build(args: Compiled[], nodes: Expression[]): Compiled;
}

/** A function that returns NULL whenever one of its arguments is NULL. */
const strict = (
  type: StaticType,
  args: Compiled[],
  apply: (values: NotNull[]) => Value,
): Compiled => ({
  type,
  evaluate: (row) => {
    const values = args.map((arg) => arg.evaluate(row));
    return values.includes(null) ? null : apply(values as NotNull[]);
  },
});

function rejectDates(args: Compiled[], nodes: Expression[]): void {
  const index = args.findIndex((arg) => arg.type === "date");
  const node = nodes[index];
  if (node) throw new SqlError("Ta funkcja oczekuje liczby, a dostała datę.", node.span);
}

function requireDates(args: Compiled[], nodes: Expression[]): void {
  const index = args.findIndex((arg) => arg.type === "number");
  const node = nodes[index];
  if (node) {
    throw new SqlError("Ta funkcja oczekuje daty, np. kolumny z datą lub 'RRRR-MM-DD'.", node.span);
  }
}

function datePart(apply: (date: Date) => Value, type: StaticType = "number"): SqlFunction {
  return {
    min: 1,
    max: 1,
    build(args, nodes) {
      requireDates(args, nodes);
      return strict(type, args, ([value]) => {
        const date = normalizeDate(String(value));
        return date === null ? null : apply(new Date(date));
      });
    },
  };
}

function text(
  min: number,
  max: number,
  apply: (values: NotNull[]) => Value,
  type: StaticType = "text",
): SqlFunction {
  return { min, max, build: (args) => strict(type, args, apply) };
}

function numeric(min: number, max: number, apply: (values: number[]) => number): SqlFunction {
  return {
    min,
    max,
    build(args, nodes) {
      rejectDates(args, nodes);
      return strict("number", args, (values) => clean(apply(values.map(toNumber))));
    },
  };
}

function unify(args: Compiled[]): StaticType {
  const types = new Set(args.map((arg) => arg.type).filter((type) => type !== "null"));
  if (types.size === 0) return "null";
  const [first] = types;
  return types.size === 1 && first ? first : "text";
}

const firstNotNull: SqlFunction["build"] = (args) => ({
  type: unify(args),
  evaluate: (row) => {
    for (const arg of args) {
      const value = arg.evaluate(row);
      if (value !== null) return value;
    }
    return null;
  },
});

const characters = (value: NotNull | undefined) => [...String(value)];

function substring([value, start, length]: NotNull[]): string {
  const source = characters(value);
  const position = Math.round(toNumber(start ?? 0));
  const from = position < 0 ? source.length + position : position - 1;
  const count = length === undefined ? source.length : Math.round(toNumber(length));
  if (position === 0 || from < 0 || count <= 0) return "";
  return source.slice(from, from + count).join("");
}

function utf8Length([value]: NotNull[]): number {
  return characters(value).reduce((total, character) => {
    const code = character.codePointAt(0) ?? 0;
    return total + (code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4);
  }, 0);
}

/** Rounds half away from zero, as MySQL does for DECIMAL. */
export function round([value = 0, digits = 0]: number[]): number {
  const factor = 10 ** Math.round(digits);
  return (Math.sign(value) * Math.round(clean(Math.abs(value) * factor))) / factor;
}

const DAY = 24 * 60 * 60 * 1000;

const year = datePart((date) => date.getUTCFullYear());
const month = datePart((date) => date.getUTCMonth() + 1);
const day = datePart((date) => date.getUTCDate());
const substr = text(2, 3, substring);
const upper = text(1, 1, ([value]) => String(value).toUpperCase());
const lower = text(1, 1, ([value]) => String(value).toLowerCase());
const ceil = numeric(1, 1, ([value = 0]) => Math.ceil(value));

export const FUNCTIONS: Record<string, SqlFunction> = {
  YEAR: year,
  MONTH: month,
  DAY: day,
  DAYOFMONTH: day,
  // 1 is Sunday.
  DAYOFWEEK: datePart((date) => date.getUTCDay() + 1),
  // 0 is Monday.
  WEEKDAY: datePart((date) => (date.getUTCDay() + 6) % 7),
  DATEDIFF: {
    min: 2,
    max: 2,
    build(args, nodes) {
      requireDates(args, nodes);
      return strict("number", args, (values) => {
        const [end, start] = values.map((value) => normalizeDate(String(value)));
        return end && start ? (Date.parse(end) - Date.parse(start)) / DAY : null;
      });
    },
  },

  LEFT: text(2, 2, ([value, count]) =>
    characters(value)
      .slice(0, Math.max(0, Math.round(toNumber(count ?? 0))))
      .join(""),
  ),
  RIGHT: text(2, 2, ([value, count]) => {
    const source = characters(value);
    const wanted = Math.round(toNumber(count ?? 0));
    return wanted > 0 ? source.slice(-wanted).join("") : "";
  }),
  SUBSTRING: substr,
  SUBSTR: substr,
  MID: substr,
  LENGTH: text(1, 1, utf8Length, "number"),
  CHAR_LENGTH: text(1, 1, ([value]) => characters(value).length, "number"),
  CONCAT: text(1, Number.POSITIVE_INFINITY, (values) => values.join("")),
  UPPER: upper,
  UCASE: upper,
  LOWER: lower,
  LCASE: lower,
  TRIM: text(1, 1, ([value]) => String(value).replace(/^ +| +$/g, "")),
  REPLACE: text(3, 3, ([value, from, to]) =>
    String(from) === "" ? String(value) : String(value).replaceAll(String(from), () => String(to)),
  ),

  ROUND: numeric(1, 2, round),
  FLOOR: numeric(1, 1, ([value = 0]) => Math.floor(value)),
  CEIL: ceil,
  CEILING: ceil,
  ABS: numeric(1, 1, ([value = 0]) => Math.abs(value)),

  IF: {
    min: 3,
    max: 3,
    build([condition, yes, no]) {
      const [test, then, otherwise] = [condition, yes, no] as [Compiled, Compiled, Compiled];
      return {
        type: unify([then, otherwise]),
        evaluate: (row) => {
          const value = test.evaluate(row);
          const holds = value !== null && toNumber(value) !== 0;
          return (holds ? then : otherwise).evaluate(row);
        },
      };
    },
  },
  IFNULL: { min: 2, max: 2, build: firstNotNull },
  COALESCE: { min: 1, max: Number.POSITIVE_INFINITY, build: firstNotNull },
};

export function buildCall(name: string, args: Compiled[], nodes: Expression[], span: Span) {
  const definition = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined;
  if (!definition) throw new SqlError(`Nieznana funkcja ${name}().`, span);
  const { min, max } = definition;
  if (args.length < min || args.length > max) {
    const expected =
      min === max ? `${min}` : max === Number.POSITIVE_INFINITY ? `min. ${min}` : `${min}–${max}`;
    throw new SqlError(
      `Funkcja ${name}() przyjmuje inną liczbę argumentów (${expected}), a podano ${args.length}.`,
      span,
    );
  }
  return definition.build(args, nodes);
}
