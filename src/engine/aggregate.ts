import type { AggregateName } from "./ast";
import { clean, toNumber } from "./coerce";
import { compareText, textKey } from "./collation";
import { round } from "./functions";
import type { Value } from "./types";

/** Values that MySQL treats as equal in GROUP BY and DISTINCT have equal keys. */
export function valueKey(value: Value): string {
  if (value === null) return "N";
  return typeof value === "number" ? `n${value}` : `s${textKey(value)}`;
}

/** Sort order of values: NULL first, texts by collation. */
export function compareValues(a: Value, b: Value): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? -1 : 1;
  if (typeof a === "string" && typeof b === "string") return compareText(a, b);
  return Math.sign(toNumber(a) - toNumber(b));
}

function decimalPlaces(value: number): number {
  const [digits = "", exponent = "0"] = String(value).split("e");
  return Math.max(0, (digits.split(".")[1]?.length ?? 0) - Number(exponent));
}

/** Longer fractions do not come from data, so they are added as ordinary floating point. */
const EXACT_PLACES = 10;

/** Adds up like DECIMAL does: without the binary noise that would pile up over many rows. */
function sum(values: number[]): { total: number; places: number } {
  const places = values.reduce((most, value) => Math.max(most, decimalPlaces(value)), 0);
  const factor = places > EXACT_PLACES ? 1 : 10 ** places;
  const scaled = values.reduce(
    (total, value) => total + (factor === 1 ? value : Math.round(value * factor)),
    0,
  );
  return { total: clean(scaled / factor), places };
}

/** Computes an aggregate from the values of a group; NULLs have to be left out. */
export function aggregate(name: AggregateName, values: (number | string)[]): Value {
  if (name === "COUNT") return values.length;
  const [first, ...rest] = values;
  if (first === undefined) return null;

  if (name === "MIN" || name === "MAX") {
    const sign = name === "MIN" ? -1 : 1;
    return rest.reduce(
      (best, value) => (compareValues(value, best) === sign ? value : best),
      first,
    );
  }

  const { total, places } = sum(values.map(toNumber));
  if (name === "SUM") return total;
  const average = total / values.length;
  // MySQL gives AVG four more decimal places than its argument has.
  return places > EXACT_PLACES ? clean(average) : round([average, places + 4]);
}
