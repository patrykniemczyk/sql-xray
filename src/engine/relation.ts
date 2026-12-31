import type { QueryResult } from "./trace";
import type { Column, Value } from "./types";

export interface Source {
  name: string;
  /** The alias, or the table name when there is none. */
  qualifier: string;
  columns: Column[];
  rows: Value[][];
  /** Position of the first column of this table in a combined row. */
  offset: number;
  /** The subquery that produced the table. */
  fromWith?: boolean;
  derived?: { sql: string; result: QueryResult };
}

/**
 * Rows combined from the tables `first` to `end`, kept as row numbers so that millions of them
 * stay cheap. A row number of -1 stands for the NULLs filled in by an outer join.
 */
export interface Relation {
  first: number;
  end: number;
  tuples: Int32Array;
  length: number;
}

export interface Limits {
  /** Largest number of rows a join step may produce. */
  rows: number;
  /** Largest number of row pairs a join step may check. */
  pairs: number;
  /** Rows shown from a result that is too large to build. */
  sample: number;
}

export const LIMITS: Limits = { rows: 5_000_000, pairs: 50_000_000, sample: 1000 };

export interface Condition {
  test(row: Value[]): boolean;
  /** Columns that have to be equal, used to skip pairs that cannot match. */
  key: { left: number; right: number; of(value: Value): Value } | null;
}

export function baseRelation(index: number, source: Source): Relation {
  const tuples = Int32Array.from(source.rows, (_, row) => row);
  return { first: index, end: index + 1, tuples, length: source.rows.length };
}

/** The rows of a relation that pass a test. */
export function selectRows(
  sources: Source[],
  relation: Relation,
  test: (row: Value[]) => boolean,
): Relation {
  const width = relation.end - relation.first;
  const tuples = new Int32Array(relation.tuples.length);
  const row: Value[] = [];
  let length = 0;
  for (let index = 0; index < relation.length; index++) {
    if (!test(load(sources, relation, index, row))) continue;
    tuples.set(relation.tuples.subarray(index * width, (index + 1) * width), length * width);
    length++;
  }
  return { ...relation, tuples: tuples.slice(0, length * width), length };
}

/** Writes the values of one row of the relation into a combined row. */
export function load(sources: Source[], relation: Relation, index: number, row: Value[]): Value[] {
  const width = relation.end - relation.first;
  for (let part = 0; part < width; part++) {
    const source = sources[relation.first + part] as Source;
    const values = source.rows[relation.tuples[index * width + part] ?? -1];
    for (let column = 0; column < source.columns.length; column++) {
      row[source.offset + column] = values?.[column] ?? null;
    }
  }
  return row;
}

/** Whether an outer join filled any part of the row with NULLs. */
export function isExtended(relation: Relation, index: number): boolean {
  const width = relation.end - relation.first;
  return relation.tuples.subarray(index * width, (index + 1) * width).includes(-1);
}

class Builder {
  private data = new Int32Array(1024);
  length = 0;

  constructor(
    private readonly first: number,
    private readonly end: number,
  ) {}

  /** Appends a row made of a row of `left` followed by a row of `right`; -1 means NULLs. */
  push(left: Relation, l: number, right: Relation, r: number): void {
    const width = this.end - this.first;
    const offset = this.length * width;
    if (offset + width > this.data.length) {
      const grown = new Int32Array((offset + width) * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.copy(left, l, offset);
    this.copy(right, r, offset + left.end - left.first);
    this.length++;
  }

  private copy(from: Relation, index: number, offset: number): void {
    const width = from.end - from.first;
    for (let part = 0; part < width; part++) {
      this.data[offset + part] = index < 0 ? -1 : (from.tuples[index * width + part] as number);
    }
  }

  build(): Relation {
    const tuples = this.data.slice(0, this.length * (this.end - this.first));
    return { first: this.first, end: this.end, tuples, length: this.length };
  }
}

export interface Joined {
  relation: Relation;
  /** Number of partners of every input row. */
  leftPartners: Int32Array;
  rightPartners: Int32Array;
}

/** Joins two neighbouring relations; returns `null` when that would exceed the limits. */
export function join(
  sources: Source[],
  left: Relation,
  right: Relation,
  condition: Condition | null,
  keep: { left: boolean; right: boolean },
  limits: Limits,
): Joined | null {
  if (!condition && left.length * right.length > limits.rows) return null;

  const row: Value[] = [];
  const builder = new Builder(left.first, right.end);
  const leftPartners = new Int32Array(left.length);
  const rightPartners = new Int32Array(right.length);
  const key = condition?.key;

  let index: Map<Value, number[]> | undefined;
  if (key) {
    index = new Map();
    for (let r = 0; r < right.length; r++) {
      const value = load(sources, right, r, row)[key.right] ?? null;
      if (value === null) continue;
      const found = index.get(key.of(value));
      if (found) found.push(r);
      else index.set(key.of(value), [r]);
    }
  }

  let checked = 0;
  for (let l = 0; l < left.length; l++) {
    load(sources, left, l, row);
    let candidates: number[] | undefined;
    if (key) {
      const value = row[key.left] ?? null;
      candidates = (value === null ? undefined : index?.get(key.of(value))) ?? [];
    }
    const count = candidates ? candidates.length : right.length;
    checked += count;
    if (checked > limits.pairs) return null;

    for (let c = 0; c < count; c++) {
      const r = candidates ? (candidates[c] as number) : c;
      if (condition) {
        load(sources, right, r, row);
        if (!condition.test(row)) continue;
      }
      builder.push(left, l, right, r);
      leftPartners[l] = (leftPartners[l] as number) + 1;
      rightPartners[r] = (rightPartners[r] as number) + 1;
    }
    if (keep.left && leftPartners[l] === 0) builder.push(left, l, right, -1);
    if (builder.length > limits.rows) return null;
  }
  if (keep.right) {
    for (let r = 0; r < right.length; r++) {
      if (rightPartners[r] === 0) builder.push(left, -1, right, r);
    }
  }
  if (builder.length > limits.rows) return null;

  return { relation: builder.build(), leftPartners, rightPartners };
}

export const productSize = (factors: Relation[]) =>
  factors.reduce((size, factor) => size * factor.length, 1);

/** Returns rows of the product of neighbouring relations, chosen by their position in it. */
export function productRows(factors: Relation[], positions: Iterable<number>): Relation {
  const first = factors[0] as Relation;
  const last = factors[factors.length - 1] as Relation;
  const width = last.end - first.first;
  const data: number[] = [];
  let length = 0;
  for (const position of positions) {
    const row = new Array<number>(width);
    let rest = position;
    for (let f = factors.length - 1; f >= 0; f--) {
      const factor = factors[f] as Relation;
      const index = rest % factor.length;
      rest = Math.floor(rest / factor.length);
      const size = factor.end - factor.first;
      for (let part = 0; part < size; part++) {
        row[factor.first - first.first + part] = factor.tuples[index * size + part] as number;
      }
    }
    data.push(...row);
    length++;
  }
  return { first: first.first, end: last.end, tuples: Int32Array.from(data), length };
}
