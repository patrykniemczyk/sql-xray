import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { runQuery } from "./execute";
import { toArray } from "./list";
import type { Database, Value } from "./types";

// Only constructs on which SQLite and MySQL agree belong here.

function random(seed: number) {
  let state = seed;
  return (limit: number) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
}

const next = random(2026);
const pick = <T>(items: T[]): T => items[next(items.length)] as T;

const maybeNull = <T extends Value>(value: T) => (next(5) === 0 ? null : value);

const rows = Array.from({ length: 40 }, (_, index) => [
  index + 1,
  maybeNull(next(7) - 3),
  maybeNull(next(7) - 3),
  maybeNull(pick(["ala", "ola", "ela", "alicja", "a"])),
]);

const database: Database = [
  {
    name: "t",
    columns: [
      { name: "id", type: "int" },
      { name: "a", type: "int" },
      { name: "b", type: "int" },
      { name: "s", type: "text" },
    ],
    rows,
  },
];

const number = (): string =>
  pick(["a", "b", "0", "2", "-1", "NULL", "(a + b)", "(a - 2)", "(a * b)", "-a"]);

const text = (): string => pick(["s", "'ala'", "'ola'", "NULL"]);

const comparison = () => pick(["=", "<>", "<", "<=", ">", ">="]);

function condition(depth: number): string {
  if (depth > 0 && next(2) === 0) {
    const left = condition(depth - 1);
    if (next(4) === 0) return `NOT (${left})`;
    // Without parentheses the precedence of AND over OR is compared too.
    const joined = `${left} ${pick(["AND", "OR"])} ${condition(depth - 1)}`;
    return next(2) === 0 ? `(${joined})` : joined;
  }
  const not = pick(["", "NOT "]);
  return pick([
    () => `${number()} ${comparison()} ${number()}`,
    () => `${text()} ${comparison()} ${text()}`,
    () => `${number()} IS ${not}NULL`,
    () => `${number()} ${not}IN (${number()}, ${number()})`,
    () => `${number()} ${not}BETWEEN ${number()} AND ${number()}`,
    () => `s ${not}LIKE ${pick(["'a%'", "'%la'", "'_la'", "'%l%'"])}`,
  ])();
}

function open() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE t (id INTEGER, a INTEGER, b INTEGER, s TEXT)");
  const insert = sqlite.prepare("INSERT INTO t VALUES (?, ?, ?, ?)");
  for (const row of rows) insert.run(...row);
  return sqlite;
}

const column = () => pick(["a", "b", "s"]);

/** A condition of the inner query; `o` is the row of the outer one. */
const inner = () =>
  pick([
    "id > 100",
    "id < 10",
    "a IS NOT NULL",
    "a = o.a",
    "b > o.a",
    "s = o.s AND id <> o.id",
    "a = o.b AND b IS NOT NULL",
  ]);

function subquery(): string {
  const value = column();
  const not = pick(["", "NOT "]);
  return pick([
    () => `o.${value} ${not}IN (SELECT ${value} FROM t WHERE ${inner()})`,
    () => `${not}EXISTS (SELECT 1 FROM t WHERE ${inner()})`,
    () => {
      const name = pick(["COUNT", "SUM", "MIN", "MAX"]);
      return `o.a ${comparison()} (SELECT ${name}(b) FROM t WHERE ${inner()})`;
    },
    () => `o.id IN (SELECT id FROM t WHERE ${not}a IN (SELECT b FROM t WHERE ${inner()}))`,
  ])();
}

test("agrees with SQLite on random tables defined by WITH", () => {
  const sqlite = open();

  for (let i = 0; i < 200; i++) {
    const definitions =
      `WITH x AS (SELECT id, a, b, s FROM t WHERE ${condition(2)}), ` +
      "y (k, v) AS (SELECT a, COUNT(*) FROM x GROUP BY a)";
    const sql = pick([
      () => `${definitions} SELECT k, v FROM y`,
      () => `${definitions} SELECT x.id, y.v FROM x JOIN y ON x.a = y.k`,
      () => `${definitions} SELECT id FROM t WHERE a IN (SELECT k FROM y WHERE v > ${next(4)})`,
      () => `${definitions} SELECT id FROM t o WHERE EXISTS (SELECT 1 FROM x WHERE x.a = o.b)`,
    ])();
    const actual = toArray(runQuery(sql, database).result.rows).map((row) => JSON.stringify(row));
    const expected = sqlite
      .prepare(sql)
      .all()
      .map((row) => JSON.stringify(Object.values(row)));
    expect(actual.sort(), sql).toEqual(expected.sort());
  }
});

test("agrees with SQLite on random subqueries", () => {
  const sqlite = open();

  for (let i = 0; i < 300; i++) {
    const sql = `SELECT id FROM t o WHERE ${subquery()}`;
    const expected = sqlite.prepare(`${sql} ORDER BY id`).all();
    const actual = toArray(runQuery(sql, database).select.rows);
    expect(actual, sql).toEqual(expected.map((row) => [row.id]));
  }
});

test("agrees with SQLite on random conditions", () => {
  const sqlite = open();

  for (let i = 0; i < 2000; i++) {
    const where = condition(3);

    const truth = `SELECT id, ${where} AS v FROM t`;
    const expected = sqlite.prepare(`${truth} ORDER BY id`).all();
    const actual = toArray(runQuery(truth, database).select.rows);
    expect(actual, truth).toEqual(expected.map((row) => [row.id, row.v]));

    const filtered = `SELECT id FROM t WHERE ${where}`;
    const kept = sqlite.prepare(`${filtered} ORDER BY id`).all();
    const passed = toArray(runQuery(filtered, database).select.rows);
    expect(passed, filtered).toEqual(kept.map((row) => [row.id]));
  }
});
