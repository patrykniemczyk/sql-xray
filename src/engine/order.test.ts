import { DatabaseSync } from "node:sqlite";
import { describe, expect, test } from "vitest";
import { runQuery } from "./execute";
import { toArray } from "./list";
import type { Database, Value } from "./types";
import { SqlError } from "./types";

const database: Database = [
  {
    name: "uczniowie",
    columns: [
      { name: "id", type: "int" },
      { name: "imie", type: "text" },
      { name: "miasto", type: "text" },
      { name: "punkty", type: "int" },
    ],
    rows: [
      [1, "Ola", "Kraków", 50],
      [2, "Jan", "Gdynia", 90],
      [3, "Ewa", "kraków", 90],
      [4, "Adam", null, null],
      [5, "Żaneta", "Łódź", 70],
      [6, "Zenon", "Gdynia", 90],
    ],
  },
];

const run = (sql: string) => {
  const result = runQuery(sql, database);
  return { ...result, rows: toArray(result.result.rows) };
};

const column = (sql: string) => run(sql).rows.map((row) => row[0]);

const codes = (sql: string) => run(sql).pitfalls.map((pitfall) => pitfall.code);

const errorFor = (sql: string): SqlError => {
  try {
    run(sql);
  } catch (error) {
    if (error instanceof SqlError) return error;
    throw error;
  }
  throw new Error(`Expected an error for: ${sql}`);
};

describe("DISTINCT", () => {
  test("removes rows equal by collation and remembers them", () => {
    const { distinct, rows } = run("SELECT DISTINCT miasto FROM uczniowie");

    expect(rows).toEqual([["Kraków"], ["Gdynia"], [null], ["Łódź"]]);
    expect(distinct?.total).toBe(6);
    expect(distinct?.rows.at(0).members.length).toBe(2);
    expect(distinct?.memberColumns).toEqual(["id", "imie", "miasto", "punkty"]);
    expect(distinct?.rows.at(0).members.at(1)).toEqual([3, "Ewa", "kraków", 90]);
  });

  test("compares whole rows", () => {
    expect(run("SELECT DISTINCT miasto, punkty FROM uczniowie").rows).toHaveLength(5);
  });

  test("works on the rows of groups", () => {
    const { distinct, rows } = run("SELECT DISTINCT COUNT(*) FROM uczniowie GROUP BY miasto");

    expect(rows).toEqual([[1], [2]]);
    expect(distinct?.total).toBe(4);
    expect(distinct?.memberColumns).toEqual(["COUNT(*)"]);
  });
});

describe("ORDER BY", () => {
  test("sorts ascending with NULL first and descending with NULL last", () => {
    expect(column("SELECT id FROM uczniowie ORDER BY punkty, id")).toEqual([4, 1, 5, 2, 3, 6]);
    expect(column("SELECT id FROM uczniowie ORDER BY punkty DESC, id DESC")).toEqual([
      6, 3, 2, 5, 1, 4,
    ]);
  });

  test("sorts texts by collation", () => {
    expect(column("SELECT imie FROM uczniowie ORDER BY imie")).toEqual([
      "Adam",
      "Ewa",
      "Jan",
      "Ola",
      "Żaneta",
      "Zenon",
    ]);
  });

  test("adds the keys SELECT does not show to its own table only", () => {
    const { order, rows } = run("SELECT imie FROM uczniowie ORDER BY punkty DESC, imie");

    expect(order?.columns).toEqual(["imie", "punkty"]);
    expect(order?.width).toBe(1);
    expect(order?.keys).toEqual([
      { column: 1, descending: true, text: "punkty" },
      { column: 0, descending: false, text: "imie" },
    ]);
    expect(order?.rows.at(0)).toEqual(["Ewa", 90]);
    expect(rows[0]).toEqual(["Ewa"]);
  });

  test("accepts an alias, a position and an expression", () => {
    for (const by of ["p", "2", "punkty", "uczniowie.punkty"]) {
      const { order, rows } = run(`SELECT id, punkty AS p FROM uczniowie ORDER BY ${by}, 1`);
      expect(
        rows.map((row) => row[0]),
        by,
      ).toEqual([4, 1, 5, 2, 3, 6]);
      expect(order?.columns, by).toEqual(["id", "p"]);
    }
    expect(column("SELECT id, punkty AS p FROM uczniowie ORDER BY -p, id")[0]).toBe(4);
  });

  test("prefers the alias for a bare name and the column inside an expression", () => {
    const sql = "SELECT id, 10 - id AS punkty FROM uczniowie ORDER BY";

    expect(column(`${sql} punkty`)[0]).toBe(6);
    expect(column(`${sql} punkty + 0, id`)[0]).toBe(4);
  });

  test("sorts groups by an aggregate", () => {
    const sql =
      "SELECT miasto, COUNT(*) AS ile FROM uczniowie GROUP BY miasto ORDER BY COUNT(*) DESC, miasto";

    expect(run(sql).rows).toEqual([
      ["Gdynia", 2],
      ["Kraków", 2],
      [null, 1],
      ["Łódź", 1],
    ]);
    expect(run(sql).order?.columns).toEqual(["miasto", "ile"]);
  });

  test("can use an aggregate that SELECT does not show", () => {
    const { group, rows } = run(
      "SELECT miasto FROM uczniowie GROUP BY miasto ORDER BY SUM(punkty) DESC",
    );

    expect(rows.map((row) => row[0])).toEqual(["Gdynia", "Kraków", "Łódź", null]);
    expect(group?.columns).toEqual(["miasto", "wierszy w grupie", "SUM(punkty)"]);
  });

  test("warns about a key that GROUP BY does not determine", () => {
    expect(codes("SELECT miasto FROM uczniowie GROUP BY miasto ORDER BY imie")).toEqual([
      "ungrouped-column",
    ]);
  });

  test("comes after DISTINCT", () => {
    expect(column("SELECT DISTINCT punkty FROM uczniowie ORDER BY punkty DESC")).toEqual([
      90,
      70,
      50,
      null,
    ]);
  });
});

describe("LIMIT", () => {
  test.each([
    ["LIMIT 2", [1, 2]],
    ["LIMIT 1, 2", [2, 3]],
    ["LIMIT 2 OFFSET 4", [5, 6]],
    ["LIMIT 0", []],
    ["LIMIT 10, 5", []],
  ])("%s", (limit, expected) => {
    expect(column(`SELECT id FROM uczniowie ORDER BY id ${limit}`)).toEqual(expected);
  });

  test("keeps the rows it cuts off", () => {
    const { limit } = run("SELECT id FROM uczniowie ORDER BY id LIMIT 1, 2");

    expect(limit).toMatchObject({ offset: 1, count: 2, total: 6, kept: 2 });
    expect(limit?.rows.at(0)).toEqual({ values: [1], kept: false, tied: false });
    expect(limit?.rows.at(1)).toEqual({ values: [2], kept: true, tied: false });
  });
});

describe("errors", () => {
  test.each([
    ["SELECT id FROM uczniowie ORDER BY 2", "nie ma kolumny numer 2"],
    ["SELECT id FROM uczniowie ORDER BY wiek", "Nie ma kolumny „wiek”"],
    ["SELECT id AS x, imie AS x FROM uczniowie ORDER BY x", "do kilku kolumn"],
    ["SELECT id FROM uczniowie LIMIT 1 ORDER BY id", "ORDER BY stoi w złym miejscu"],
    ["SELECT id FROM uczniowie LIMIT -1", "liczby całkowitej"],
    ["SELECT id FROM uczniowie LIMIT 1.5", "liczby całkowitej"],
    ["SELECT TOP 3 id FROM uczniowie", "użyj LIMIT"],
  ])("%s", (sql, message) => {
    expect(errorFor(sql).message).toContain(message);
  });
});

describe("pitfall: LIMIT cuts a tie", () => {
  test("is reported and marks the tied rows", () => {
    const { limit, pitfalls } = run("SELECT imie FROM uczniowie ORDER BY punkty DESC LIMIT 1");

    expect(pitfalls.map((pitfall) => pitfall.code)).toEqual(["limit-tie"]);
    expect(pitfalls[0]?.message).toContain("punkty = „90”, jest 3, a do wyniku trafia z nich 1");
    expect(
      toArray(limit?.rows ?? { length: 0, at: () => undefined }).map((row) => row?.tied),
    ).toEqual([true, true, true, false, false, false]);
  });

  test("is reported when OFFSET starts inside a tie", () => {
    expect(codes("SELECT imie FROM uczniowie ORDER BY punkty DESC LIMIT 2, 10")).toEqual([
      "limit-tie",
    ]);
  });

  test("is not reported when the whole tie is taken", () => {
    expect(codes("SELECT imie FROM uczniowie ORDER BY punkty DESC LIMIT 3")).toEqual([]);
  });

  test("is not reported when the tied rows look the same", () => {
    expect(codes("SELECT punkty FROM uczniowie ORDER BY punkty DESC LIMIT 1")).toEqual([]);
  });

  test("is not reported when another key breaks the tie", () => {
    expect(codes("SELECT imie FROM uczniowie ORDER BY punkty DESC, imie LIMIT 1")).toEqual([]);
  });
});

describe("pitfall: LIMIT without ORDER BY", () => {
  test("is reported when rows are cut", () => {
    expect(codes("SELECT imie FROM uczniowie LIMIT 1")).toEqual(["limit-without-order"]);
  });

  test("is not reported when nothing is cut", () => {
    expect(codes("SELECT COUNT(*) FROM uczniowie LIMIT 1")).toEqual([]);
  });
});

describe("pitfall: ORDER BY a column that DISTINCT merges", () => {
  test("is reported when the merged rows differ in it", () => {
    const sql = "SELECT DISTINCT punkty FROM uczniowie ORDER BY imie";

    expect(codes(sql)).toEqual(["distinct-order"]);
  });

  test("is not reported when the merged rows agree", () => {
    expect(codes("SELECT DISTINCT id FROM uczniowie ORDER BY imie")).toEqual([]);
  });
});

describe("pitfall: the NULL group wins a ranking", () => {
  const ranking = (where: string, order: string, limit: number) =>
    `SELECT miasto, COUNT(*) AS ile FROM uczniowie ${where} GROUP BY miasto ` +
    `ORDER BY ${order} LIMIT ${limit}`;

  test("is reported when the group reaches a cut result", () => {
    const { pitfalls } = run(ranking("", "miasto", 1));

    expect(pitfalls.map((pitfall) => pitfall.code)).toEqual(["null-group-ranked"]);
    expect(pitfalls[0]?.message).toContain("WHERE miasto IS NOT NULL");
  });

  test.each([
    ["the rows without a value are rejected", ranking("WHERE miasto IS NOT NULL", "miasto", 1)],
    ["LIMIT cuts the group off", ranking("", "miasto DESC", 3)],
    ["LIMIT cuts nothing", ranking("", "miasto", 10)],
  ])("is not reported when %s", (_, sql) => {
    expect(codes(sql)).toEqual([]);
  });
});

describe("agreement with SQLite", () => {
  let state = 5;
  const next = (limit: number) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
  const pick = <T>(items: T[]): T => items[next(items.length)] as T;
  const maybeNull = <T extends Value>(value: T) => (next(5) === 0 ? null : value);
  const rows = Array.from({ length: 40 }, (_, index) => [
    index + 1,
    maybeNull(next(4)),
    maybeNull(next(9) - 4),
    maybeNull(pick(["ala", "ola", "ela"])),
  ]);
  const table: Database = [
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

  test("on random sorted and limited queries", () => {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec("CREATE TABLE t (id INTEGER, a INTEGER, b INTEGER, s TEXT)");
    const insert = sqlite.prepare("INSERT INTO t VALUES (?, ?, ?, ?)");
    for (const row of rows) insert.run(...row);

    const direction = () => pick(["", " ASC", " DESC"]);
    for (let i = 0; i < 500; i++) {
      const distinct = next(2) === 0;
      const items = pick([["a"], ["s", "a"], ["b", "s"], ["a", "b"]]);
      // Sorting by everything shown leaves no room for different orders of ties.
      const selected = distinct ? items : ["id", ...items];
      const order = distinct
        ? items.map((item) => `${item}${direction()}`)
        : [...items.map((item) => `${item}${direction()}`), `id${direction()}`];
      const limit = pick(["", " LIMIT 3", " LIMIT 2, 5", " LIMIT 4 OFFSET 30"]);
      const sql =
        `SELECT ${distinct ? "DISTINCT " : ""}${selected.join(", ")} FROM t ` +
        `ORDER BY ${order.join(", ")}${limit}`;

      const expected = sqlite.prepare(sql).all();
      const actual = toArray(runQuery(sql, table).result.rows);

      expect(actual, sql).toEqual(expected.map((row) => Object.values(row)));
    }
  });
});
