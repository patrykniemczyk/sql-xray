import { compareValues, valueKey } from "./aggregate";
import type { Pitfall } from "./pitfalls";
import type { Span, Value } from "./types";

const show = (value: Value) => (value === null ? "NULL" : `„${value}”`);

/** A sort key, not shown by SELECT DISTINCT, on which merged rows do not agree. */
export interface Merged {
  text: string;
  values: [Value, Value];
  span: Span;
}

export function orderOfMerged(found: Merged[]): Pitfall[] {
  const [first] = found;
  if (!first) return [];
  const [a, b] = first.values;
  return [
    {
      code: "distinct-order",
      message:
        `ORDER BY sortuje po „${first.text}”, czego nie ma w SELECT DISTINCT. Wiersze scalone ` +
        `w jeden mają tu różne wartości, np. ${show(a)} i ${show(b)}, a MySQL/MariaDB bierze ` +
        "jedną z nich, więc kolejność wyniku jest przypadkowa.",
      span: first.span,
    },
  ];
}

export function limitWithoutOrder(cut: number, span: Span): Pitfall[] {
  if (cut === 0) return [];
  return [
    {
      code: "limit-without-order",
      message:
        "LIMIT bez ORDER BY wybiera przypadkowe wiersze, bo baza nie gwarantuje ich " +
        "kolejności. Dodaj ORDER BY.",
      span,
    },
  ];
}

export interface Sorted {
  length: number;
  keys: { text: string }[];
  sortValues(index: number): Value[];
  output(index: number): Value[];
}

/** Rows equal in ORDER BY, only some of which LIMIT lets through. */
export function tiesAtLimit(
  sorted: Sorted,
  first: number,
  count: number,
  span: Span,
): { pitfalls: Pitfall[]; tied(index: number): boolean } {
  const none = { pitfalls: [], tied: () => false };
  if (sorted.keys.length === 0 || count === 0) return none;

  const end = first + count;
  const equal = (a: number, b: number) => {
    const other = sorted.sortValues(b);
    return sorted.sortValues(a).every((value, i) => compareValues(value, other[i] ?? null) === 0);
  };
  const ranges: { from: number; to: number }[] = [];
  let message = "";
  for (const boundary of [first, end]) {
    if (boundary <= 0 || boundary >= sorted.length || !equal(boundary - 1, boundary)) continue;
    let from = boundary - 1;
    let to = boundary + 1;
    while (from > 0 && equal(from - 1, boundary)) from--;
    while (to < sorted.length && equal(to, boundary)) to++;

    // When the tied rows look the same, it does not matter which of them are taken.
    const output = (index: number) => JSON.stringify(sorted.output(index).map(valueKey));
    const sample = output(from);
    let differ = false;
    for (let index = from + 1; index < to && !differ; index++) differ = output(index) !== sample;
    if (!differ) continue;

    ranges.push({ from, to });
    if (message) continue;
    const values = sorted.sortValues(boundary);
    const keys = sorted.keys.map((key, i) => `${key.text} = ${show(values[i] ?? null)}`).join(", ");
    const taken = Math.min(to, end) - Math.max(from, first);
    message =
      `LIMIT przecina remis w ORDER BY: wierszy, w których ${keys}, jest ${to - from}, a do ` +
      `wyniku trafia z nich ${taken}. Które, nie jest określone. Sprawdź w poleceniu, czy chodzi ` +
      "o wszystkie takie wiersze; jeśli nie, dodaj w ORDER BY kolejne kryterium.";
  }
  if (!message) return none;
  return {
    pitfalls: [{ code: "limit-tie", message, span }],
    tied: (index) => ranges.some(({ from, to }) => index >= from && index < to),
  };
}
