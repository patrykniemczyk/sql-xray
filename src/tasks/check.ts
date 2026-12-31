/** Compares the result of the student's query with the result of the model solution. */
import { type List, toArray } from "../engine/list";
import type { Value } from "../engine/types";

export interface Result {
  columns: string[];
  rows: List<Value[]>;
}

export type Verdict =
  | { kind: "correct"; columnsMoved: boolean }
  | { kind: "columns"; given: number; expected: number }
  /** The right rows in a wrong order. */
  | { kind: "order" }
  /** Rows of the model result that are missing, and rows that should not be there. */
  | { kind: "rows"; missing: Value[][]; extra: Value[][] };

/** Larger results are not compared with their columns rearranged. */
const PERMUTABLE = 5;

// Letter case follows the collation; unlike it, accents are told apart, as Żak is not Zak.
const keyOf = (row: Value[]) =>
  JSON.stringify(
    row.map((value) =>
      typeof value === "number"
        ? Math.round(value * 1e6) / 1e6
        : (value?.toLocaleLowerCase("pl") ?? null),
    ),
  );

/** The rows of `from` that `other` does not have, counting repetitions. */
function without(from: Value[][], other: Value[][]): Value[][] {
  const left = new Map<string, number>();
  for (const row of other) left.set(keyOf(row), (left.get(keyOf(row)) ?? 0) + 1);
  return from.filter((row) => {
    const count = left.get(keyOf(row)) ?? 0;
    left.set(keyOf(row), count - 1);
    return count <= 0;
  });
}

function permutations(items: number[]): number[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item) =>
    permutations(items.filter((other) => other !== item)).map((rest) => [item, ...rest]),
  );
}

export function check(given: Result, expected: Result, ordered: boolean): Verdict {
  const width = expected.columns.length;
  if (given.columns.length !== width) {
    return { kind: "columns", given: given.columns.length, expected: width };
  }

  const wanted = toArray(expected.rows);
  const rows = toArray(given.rows);
  const inOrder = wanted.map(keyOf);
  const identity = expected.columns.map((_, index) => index);
  // The identity comes first, so it wins when several arrangements match.
  const arrangements = width <= PERMUTABLE ? permutations(identity) : [identity];
  let wrongOrder = false;
  for (const order of arrangements) {
    const moved = rows.map((row) => order.map((column) => row[column] ?? null));
    if (moved.length !== wanted.length || without(wanted, moved).length > 0) continue;
    if (!ordered || moved.every((row, index) => keyOf(row) === inOrder[index])) {
      return { kind: "correct", columnsMoved: order.some((column, index) => column !== index) };
    }
    wrongOrder = true;
  }
  if (wrongOrder) return { kind: "order" };
  return { kind: "rows", missing: without(wanted, rows), extra: without(rows, wanted) };
}
