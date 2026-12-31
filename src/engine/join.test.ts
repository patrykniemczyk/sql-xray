import { DatabaseSync } from "node:sqlite";
import { describe, expect, test } from "vitest";
import { runQuery } from "./execute";
import { toArray } from "./list";
import type { Limits } from "./relation";
import type { FilterStage, JoinStage } from "./trace";
import { type Database, SqlError, type Value } from "./types";

const database: Database = [
  {
    name: "klienci",
    columns: [
      { name: "id", type: "int" },
      { name: "nazwisko", type: "text" },
    ],
    rows: [
      [1, "Kot"],
      [2, "Lis"],
      [3, "Bąk"],
    ],
  },
  {
    name: "zakupy",
    columns: [
      { name: "id", type: "int" },
      { name: "klient", type: "int" },
      { name: "kwota", type: "decimal" },
    ],
    rows: [
      [10, 1, 5],
      [11, 1, 7.5],
      [12, 2, 1],
      [13, null, 2],
    ],
  },
  {
    name: "miasta",
    columns: [{ name: "nazwa", type: "text" }],
    rows: [["Łódź"], ["lodz"]],
  },
];

const run = (sql: string, limits?: Limits) => {
  const result = runQuery(sql, database, limits);
  return { ...result, rows: toArray(result.select.rows) };
};

const codes = (sql: string) => run(sql).pitfalls.map((pitfall) => pitfall.code);

const errorFor = (sql: string, limits?: Limits): string => {
  try {
    run(sql, limits);
  } catch (error) {
    if (error instanceof SqlError) return error.message;
    throw error;
  }
  throw new Error(`Expected an error for: ${sql}`);
};

const ON = "klienci.id = zakupy.klient";

describe("join stages", () => {
  test("counts unmatched and multiplied rows on both sides", () => {
    const result = run(`SELECT nazwisko, kwota FROM klienci JOIN zakupy ON ${ON}`);
    const [stage] = result.joins;

    expect(result.rows).toEqual([
      ["Kot", 5],
      ["Kot", 7.5],
      ["Lis", 1],
    ]);
    expect(stage?.left).toMatchObject({ total: 3, none: 1, one: 1, many: 1, preserved: false });
    expect(stage?.right).toMatchObject({ total: 4, none: 1, one: 3, many: 0 });
    expect(toArray(stage?.left.unmatched ?? { length: 0, at: () => [] })).toEqual([[3, "Bąk"]]);
    expect(stage?.left.multiplied.at(0)).toEqual({ values: [1, "Kot"], partners: 2 });
    expect(stage?.right.unmatched.at(0)).toEqual([13, null, 2]);
    expect(stage?.columns).toEqual([
      "klienci.id",
      "klienci.nazwisko",
      "zakupy.id",
      "zakupy.klient",
      "zakupy.kwota",
    ]);
  });

  test("fills NULLs for LEFT JOIN", () => {
    const result = run(`SELECT nazwisko, kwota FROM klienci k LEFT JOIN zakupy z ON k.id = klient`);

    expect(result.rows).toContainEqual(["Bąk", null]);
    expect(result.rows).toHaveLength(4);
    expect(result.joins[0]?.left.preserved).toBe(true);
    expect(toArray((result.joins[0] as JoinStage).rows).filter((row) => row.extended)).toHaveLength(
      1,
    );
  });

  test("fills NULLs for RIGHT JOIN", () => {
    const result = run(`SELECT nazwisko, kwota FROM klienci RIGHT OUTER JOIN zakupy ON ${ON}`);

    expect(result.rows).toContainEqual([null, 2]);
    expect(result.joins[0]?.right.preserved).toBe(true);
  });

  test("treats the old comma syntax as a product filtered by WHERE", () => {
    const result = run(`SELECT nazwisko FROM klienci, zakupy WHERE ${ON}`);

    expect(result.joins[0]).toMatchObject({ total: 12, partial: false, condition: null });
    expect(result.where).toMatchObject({ total: 12, kept: 3, unknown: 3 });
    expect(result.rows).toHaveLength(3);
  });

  test("supports self joins and table stars", () => {
    const result = run(
      "SELECT a.*, b.nazwisko FROM klienci AS a JOIN klienci AS b ON a.id < b.id WHERE a.id = 2",
    );

    expect(result.rows).toEqual([[2, "Lis", "Bąk"]]);
    expect(result.select.columns).toEqual(["id", "nazwisko", "nazwisko"]);
  });

  test("joins texts like the collation compares them", () => {
    const result = run("SELECT a.nazwa, b.nazwa FROM miasta a JOIN miasta b ON a.nazwa = b.nazwa");

    // ł differs from l, ó does not differ from o.
    expect(result.rows).toEqual([
      ["Łódź", "Łódź"],
      ["lodz", "lodz"],
    ]);
  });
});

describe("results too large to build", () => {
  const limits: Limits = { rows: 8, pairs: 1000, sample: 5 };
  const sql = `SELECT nazwisko, kwota FROM klienci, zakupy WHERE ${ON} AND kwota > 1`;

  test("still give the whole result and exact counts", () => {
    const result = run(sql, limits);

    expect(result.rows).toEqual(run(sql).rows);
    expect(result.joins[0]).toMatchObject({ total: 12, partial: true });
    expect(result.joins[0]?.rows).toHaveLength(5);
    expect(result.where).toMatchObject({ total: 12, kept: 2, unknown: null, allRows: null });
    expect(result.where?.keptRows).toHaveLength(2);
    expect(result.where?.rejectedRows).toHaveLength(5);
    expect(
      toArray((result.where as FilterStage).rejectedRows).every((row) => row.verdict !== true),
    ).toBe(true);
  });

  test("work for three tables", () => {
    const query = `SELECT nazwisko, nazwa FROM klienci, zakupy, miasta WHERE ${ON}`;

    expect(run(query, limits).rows).toEqual(run(query).rows);
    expect(run(query, limits).where).toMatchObject({ total: 24, kept: 6 });
  });

  test("shrink each side first with the conditions about it", () => {
    const query = "SELECT nazwisko, kwota, nazwa FROM klienci, zakupy, miasta WHERE kwota > 5";

    expect(run(query, limits).rows).toEqual(run(query).rows);
    expect(run(query, limits).where).toMatchObject({ total: 24, kept: 6 });
  });

  test("are refused without a condition that could shrink them", () => {
    expect(errorFor("SELECT * FROM klienci, zakupy", limits)).toContain("za dużo danych");
    expect(
      errorFor("SELECT * FROM klienci, zakupy WHERE 1 = 1", { ...limits, pairs: 5 }),
    ).toContain("za dużo danych");
  });
});

describe("join errors", () => {
  test.each([
    ["SELECT id FROM klienci, zakupy", "jest w kilku tabelach"],
    ["SELECT * FROM klienci JOIN klienci ON 1", "dwa razy"],
    ["SELECT * FROM klienci k WHERE klienci.id = 1", "ma alias „k”"],
    ["SELECT * FROM klienci LEFT JOIN zakupy", "wymaga warunku po ON"],
    ["SELECT * FROM klienci FULL JOIN zakupy ON 1", "nie ma FULL JOIN"],
    ["SELECT * FROM klienci NATURAL JOIN zakupy", "NATURAL JOIN nie jest"],
    ["SELECT * FROM klienci JOIN zakupy USING (id)", "USING nie jest"],
    ["SELECT * FROM klienci, zakupy JOIN miasta ON klienci.id = 1", "nie jest widoczna w tym"],
    ["SELECT * FROM (SELECT * FROM klienci)", "musi mieć alias"],
    ["SELECT x.* FROM klienci", "Nieznana tabela lub alias"],
    ["SELECT wiek FROM klienci, zakupy", "w tabelach „klienci”, „zakupy”"],
  ])("%s", (sql, message) => {
    expect(errorFor(sql)).toContain(message);
  });
});

describe("pitfall: missing join condition", () => {
  test.each([
    "SELECT * FROM klienci, zakupy",
    "SELECT * FROM klienci JOIN zakupy",
    "SELECT * FROM klienci JOIN zakupy ON zakupy.id = zakupy.id",
    `SELECT * FROM klienci, zakupy WHERE ${ON} OR kwota > 1`,
    `SELECT * FROM klienci, zakupy, miasta WHERE ${ON}`,
  ])("is reported for %s", (sql) => {
    expect(codes(sql)).toContain("missing-join-condition");
  });

  test.each([
    `SELECT * FROM klienci JOIN zakupy ON ${ON}`,
    `SELECT * FROM klienci, zakupy WHERE ${ON} AND kwota > 1`,
    `SELECT * FROM klienci, zakupy WHERE (${ON} AND kwota > 1) OR (${ON} AND kwota < 1)`,
    "SELECT * FROM klienci",
  ])("is not reported for %s", (sql) => {
    expect(codes(sql)).not.toContain("missing-join-condition");
  });
});

describe("pitfall: WHERE undoes an outer join", () => {
  const left = `SELECT * FROM klienci LEFT JOIN zakupy ON ${ON} WHERE`;

  test.each([
    `${left} kwota > 1`,
    `${left} zakupy.id IS NOT NULL`,
    `${left} kwota IN (1, 2) AND nazwisko = 'Kot'`,
    `${left} NOT kwota = 1`,
    `${left} kwota = 1 OR kwota = 2`,
    `SELECT * FROM klienci RIGHT JOIN zakupy ON ${ON} WHERE nazwisko = 'Kot'`,
  ])("is reported for %s", (sql) => {
    expect(codes(sql)).toContain("left-join-where");
  });

  test.each([
    `${left} zakupy.id IS NULL`,
    `${left} nazwisko = 'Kot'`,
    `${left} kwota > 1 OR kwota IS NULL`,
    `${left} IFNULL(kwota, 0) < 2`,
    `SELECT * FROM klienci LEFT JOIN zakupy ON ${ON} AND kwota > 1`,
    `SELECT * FROM klienci JOIN zakupy ON ${ON} WHERE kwota > 1`,
  ])("is not reported for %s", (sql) => {
    expect(codes(sql)).not.toContain("left-join-where");
  });
});

describe("compared with SQLite", () => {
  let state = 3;
  const next = (limit: number) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
  const value = () => (next(5) === 0 ? null : next(4));
  const table = (name: string, size: number) => ({
    name,
    columns: [
      { name: "x", type: "int" as const },
      { name: "y", type: "int" as const },
    ],
    rows: Array.from({ length: size }, () => [value(), value()] as Value[]),
  });
  const random: Database = [table("a", 9), table("b", 7), table("c", 5)];

  test("agrees on joins, also when the product is too large", () => {
    const sqlite = new DatabaseSync(":memory:");
    for (const { name, rows } of random) {
      sqlite.exec(`CREATE TABLE ${name} (x INTEGER, y INTEGER)`);
      const insert = sqlite.prepare(`INSERT INTO ${name} VALUES (?, ?)`);
      for (const row of rows) insert.run(...row);
    }
    const conditions = [
      "a.x = b.x",
      "a.x = b.x AND a.y < b.y",
      "a.x < b.y",
      "a.x = b.x OR a.y = 1",
    ];
    const queries = conditions.flatMap((on) => [
      `a JOIN b ON ${on}`,
      `a LEFT JOIN b ON ${on}`,
      `a RIGHT JOIN b ON ${on}`,
      `a LEFT JOIN b ON ${on} LEFT JOIN c ON b.y = c.y`,
      `a, b, c WHERE ${on} AND b.y = c.y`,
      `a, b LEFT JOIN c ON b.y = c.y WHERE ${on}`,
    ]);
    const sorted = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).sort();

    for (const from of queries) {
      const sql = `SELECT a.x, a.y, b.x, b.y FROM ${from}`;
      const statement = sqlite.prepare(sql);
      statement.setReturnArrays(true);
      const expected = sorted(statement.all());
      expect(sorted(toArray(runQuery(sql, random).select.rows)), sql).toEqual(expected);
      if (from.includes("WHERE") && !from.includes("LEFT")) {
        const limited = runQuery(sql, random, { rows: 100, pairs: 100_000, sample: 10 });
        expect(sorted(toArray(limited.select.rows)), sql).toEqual(expected);
      }
    }
  });
});
