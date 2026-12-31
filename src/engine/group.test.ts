import { DatabaseSync } from "node:sqlite";
import { describe, expect, test } from "vitest";
import { runQuery } from "./execute";
import { toArray } from "./list";
import type { Database, Value } from "./types";
import { SqlError } from "./types";

const database: Database = [
  {
    name: "klienci",
    columns: [
      { name: "id", type: "int" },
      { name: "imie", type: "text" },
      { name: "nazwisko", type: "text" },
      { name: "plec", type: "text" },
    ],
    rows: [
      [1, "Jan", "Kot", "M"],
      [2, "Ola", "Lis", "K"],
      [3, "Ewa", "Kot", "K"],
      [4, "Adam", "Bąk", "M"],
    ],
  },
  {
    name: "zakupy",
    columns: [
      { name: "id", type: "int" },
      { name: "klient", type: "int" },
      { name: "sklep", type: "int" },
      { name: "kwota", type: "decimal" },
      { name: "dzien", type: "date" },
    ],
    rows: [
      [10, 1, 7, 0.1, "2024-03-02"],
      [11, 1, 7, 0.2, "2024-01-15"],
      [12, 2, 8, 5, null],
      [13, 3, null, 2.5, "2024-02-01"],
      [14, 3, 8, null, "2024-02-02"],
    ],
  },
];

const run = (sql: string) => {
  const result = runQuery(sql, database);
  return { ...result, rows: toArray(result.select.rows) };
};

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

const JOINED = "klienci AS k LEFT JOIN zakupy AS z ON k.id = z.klient";

describe("aggregates", () => {
  test("ignore NULL, except for COUNT(*)", () => {
    const { rows } = run(
      "SELECT COUNT(*), COUNT(kwota), COUNT(sklep), COUNT(DISTINCT sklep), SUM(sklep) FROM zakupy",
    );

    expect(rows).toEqual([[5, 4, 4, 2, 30]]);
  });

  test("over no rows give one row with zero or NULL", () => {
    const { rows } = run(
      "SELECT COUNT(*), SUM(kwota), AVG(kwota), MIN(id) FROM zakupy WHERE id > 99",
    );

    expect(rows).toEqual([[0, null, null, null]]);
  });

  test("give no groups when GROUP BY has no rows", () => {
    expect(run("SELECT sklep, COUNT(*) FROM zakupy WHERE id > 99 GROUP BY sklep").rows).toEqual([]);
  });

  test("add decimals without binary noise", () => {
    expect(run("SELECT SUM(kwota) FROM zakupy WHERE klient = 1").rows).toEqual([[0.3]]);
  });

  test("give AVG four more decimal places", () => {
    expect(run("SELECT AVG(id) FROM zakupy WHERE id IN (10, 11, 13)").rows).toEqual([[11.3333]]);
  });

  test("compare texts and dates in MIN and MAX", () => {
    const { rows } = run("SELECT MIN(dzien), MAX(dzien) FROM zakupy");

    expect(rows).toEqual([["2024-01-15", "2024-03-02"]]);
    expect(run("SELECT MIN(nazwisko), MAX(imie) FROM klienci").rows).toEqual([["Bąk", "Ola"]]);
  });

  test("can be parts of expressions", () => {
    const { rows, select } = run("SELECT ROUND(SUM(kwota) / COUNT(*), 2) FROM zakupy");

    expect(rows).toEqual([[1.56]]);
    expect(select.columns).toEqual(["ROUND(SUM(kwota) / COUNT(*), 2)"]);
  });
});

describe("GROUP BY", () => {
  test("shows the groups with their rows", () => {
    const { group, rows } = run("SELECT sklep, COUNT(*) AS ile FROM zakupy GROUP BY sklep");

    expect(rows).toEqual([
      [null, 1],
      [7, 2],
      [8, 2],
    ]);
    expect(group?.columns).toEqual(["sklep", "wierszy w grupie", "COUNT(*)"]);
    expect(group?.groups.at(1).values).toEqual([7, 2, 2]);
    expect(group?.memberColumns.slice(0, 2)).toEqual(["sklep", "id"]);
    expect(toArray(group?.groups.at(1).members ?? { length: 0, at: () => [] })).toEqual([
      [7, 10, 1, 0.1, "2024-03-02"],
      [7, 11, 1, 0.2, "2024-01-15"],
    ]);
  });

  test("accepts an alias, a position and an expression", () => {
    const expected = [
      [null, 1],
      [1, 1],
      [2, 2],
      [3, 1],
    ];

    for (const by of ["miesiac", "1", "MONTH(dzien)"]) {
      const sql = `SELECT MONTH(dzien) AS miesiac, COUNT(*) FROM zakupy GROUP BY ${by}`;
      expect(run(sql).rows, by).toEqual(expected);
      expect(codes(sql), by).toEqual([]);
    }
  });

  test("groups texts by collation", () => {
    const sql = "SELECT COUNT(*) FROM klienci GROUP BY IF(id = 1, 'kot', nazwisko)";

    expect(run(sql).rows).toEqual([[1], [2], [1]]);
  });

  test("counts joined rows per client, with zero for clients without any", () => {
    const { rows } = run(`SELECT k.id, COUNT(z.id) FROM ${JOINED} GROUP BY k.id`);

    expect(rows).toEqual([
      [1, 2],
      [2, 1],
      [3, 2],
      [4, 0],
    ]);
  });

  test("has no group stage without grouping", () => {
    expect(run("SELECT id FROM zakupy").group).toBeNull();
  });
});

describe("HAVING", () => {
  test("judges every group", () => {
    const { having, rows } = run(
      "SELECT sklep, COUNT(*) AS ile FROM zakupy GROUP BY sklep HAVING ile > 1 AND SUM(kwota) > 1",
    );

    expect(rows).toEqual([[8, 2]]);
    expect(having?.atoms).toEqual(["ile > 1", "SUM(kwota) > 1"]);
    expect(having).toMatchObject({ total: 3, kept: 1, unknown: 0 });
    expect(having?.columns).toEqual(["sklep", "wierszy w grupie", "COUNT(*)", "SUM(kwota)"]);
    expect(having?.rejectedRows.at(0)).toMatchObject({
      values: [null, 1, 1, 2.5],
      atoms: [false, true],
      verdict: false,
    });
    expect(having?.rejectedRows.at(0).members?.length).toBe(1);
  });

  test("works without GROUP BY", () => {
    expect(run("SELECT COUNT(*) FROM zakupy HAVING COUNT(*) > 9").rows).toEqual([]);
    expect(run("SELECT imie FROM klienci HAVING imie = 'Ola'").rows).toEqual([["Ola"]]);
  });
});

describe("errors", () => {
  test.each([
    ["SELECT klient FROM zakupy WHERE COUNT(*) > 1 GROUP BY klient", "wpisz w HAVING"],
    ["SELECT COUNT(*) AS n FROM zakupy WHERE n > 1", "wpisz w HAVING"],
    ["SELECT * FROM klienci JOIN zakupy ON SUM(kwota) > 1", "w tym miejscu"],
    ["SELECT SUM(COUNT(*)) FROM zakupy", "zagnieżdżać"],
    ["SELECT COUNT(*) AS n FROM zakupy GROUP BY n", "Nie można grupować"],
    ["SELECT klient FROM zakupy GROUP BY 2", "nie ma kolumny numer 2"],
    ["SELECT SUM(dzien) FROM zakupy", "nie działa na datach"],
    ["SELECT klient FROM zakupy GROUP BY klient HAVING kwota > 1", "nie ma jej w GROUP BY"],
    ["SELECT klient FROM zakupy HAVING kwota > 1", "nie ma jej w GROUP BY"],
    ["SELECT klient FROM zakupy GROUP BY klient WHERE kwota > 1", "WHERE stoi w złym miejscu"],
    ["SELECT COUNT(id, klient) FROM zakupy", "jeden argument"],
    ["SELECT GROUP_CONCAT(id) FROM zakupy", "nie jest obsługiwane"],
  ])("%s", (sql, message) => {
    expect(errorFor(sql).message).toContain(message);
  });
});

describe("pitfall: row condition in HAVING", () => {
  test("is reported for a condition without an aggregate", () => {
    const sql = "SELECT sklep, COUNT(*) FROM zakupy GROUP BY sklep HAVING sklep = 7";

    expect(codes(sql)).toEqual(["having-row-condition"]);
  });

  test("is not reported for conditions on aggregates, also through an alias", () => {
    expect(codes("SELECT sklep, COUNT(*) AS n FROM zakupy GROUP BY sklep HAVING n > 1")).toEqual(
      [],
    );
    expect(codes("SELECT sklep FROM zakupy GROUP BY sklep HAVING SUM(kwota) > 1")).toEqual([]);
  });
});

describe("pitfall: column outside GROUP BY", () => {
  test("is reported with an example when values differ within a group", () => {
    const { pitfalls, rows } = run("SELECT plec, imie, COUNT(*) FROM klienci GROUP BY plec");

    expect(rows).toEqual([
      ["K", "Ola", 2],
      ["M", "Jan", 2],
    ]);
    expect(pitfalls.map((pitfall) => pitfall.code)).toEqual(["ungrouped-column"]);
    expect(pitfalls[0]?.message).toContain("plec = „K”");
    expect(pitfalls[0]?.message).toContain("„Ola” i „Ewa”");
  });

  test("is reported for an aggregate without GROUP BY", () => {
    expect(codes("SELECT imie, COUNT(*) FROM klienci")).toEqual(["ungrouped-column"]);
  });

  test("is not reported when the grouped key determines the column", () => {
    expect(codes("SELECT imie, nazwisko, COUNT(*) FROM klienci GROUP BY id")).toEqual([]);
  });
});

describe("pitfall: COUNT(*) after an outer join", () => {
  test("is reported when rows without a match are counted among others", () => {
    const { pitfalls } = run(`SELECT k.id, COUNT(*) FROM ${JOINED} GROUP BY k.id`);

    expect(pitfalls.map((pitfall) => pitfall.code)).toEqual(["count-star-outer-join"]);
    expect(pitfalls[0]?.message).toContain("COUNT(z.id)");
  });

  test("is not reported when a column is counted", () => {
    expect(codes(`SELECT k.id, COUNT(z.id) FROM ${JOINED} GROUP BY k.id`)).toEqual([]);
  });

  test("is not reported when only rows without a match are counted", () => {
    expect(codes(`SELECT plec, COUNT(*) FROM ${JOINED} WHERE z.id IS NULL GROUP BY plec`)).toEqual(
      [],
    );
  });
});

describe("pitfall: grouping by a name", () => {
  test("is reported when different records share the name", () => {
    const { pitfalls } = run(`SELECT nazwisko, SUM(kwota) FROM ${JOINED} GROUP BY nazwisko`);

    expect(pitfalls.map((pitfall) => pitfall.code)).toEqual(["grouped-by-name"]);
    expect(pitfalls[0]?.message).toContain("id = 1 i id = 3");
  });

  test("is not reported when the key is grouped too", () => {
    expect(codes(`SELECT nazwisko, SUM(kwota) FROM ${JOINED} GROUP BY k.id, nazwisko`)).toEqual([]);
  });

  test("is not reported when the names in the result are unique", () => {
    expect(codes(`SELECT imie, SUM(kwota) FROM ${JOINED} GROUP BY imie`)).toEqual([]);
  });

  test("is not reported when one table is counted", () => {
    expect(codes("SELECT nazwisko, COUNT(*) FROM klienci GROUP BY nazwisko")).toEqual([]);
  });
});

describe("agreement with SQLite", () => {
  let state = 4;
  const next = (limit: number) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
  const pick = <T>(items: T[]): T => items[next(items.length)] as T;
  const maybeNull = <T extends Value>(value: T) => (next(5) === 0 ? null : value);
  const rows = Array.from({ length: 60 }, (_, index) => [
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

  test("on random grouped queries", () => {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec("CREATE TABLE t (id INTEGER, a INTEGER, b INTEGER, s TEXT)");
    const insert = sqlite.prepare("INSERT INTO t VALUES (?, ?, ?, ?)");
    for (const row of rows) insert.run(...row);

    const aggregate = () =>
      pick([
        "COUNT(*)",
        "COUNT(b)",
        "COUNT(DISTINCT b)",
        "SUM(b)",
        "SUM(DISTINCT b)",
        "ROUND(AVG(b), 4)",
        "MIN(b)",
        "MAX(s)",
        "MIN(id) + MAX(id)",
      ]);

    for (let i = 0; i < 500; i++) {
      const by = pick(["a", "s", "a, s", ""]);
      const items = [...(by ? by.split(", ") : []), aggregate(), aggregate()]
        // Distinct names keep equal columns apart in the objects SQLite returns.
        .map((item, column) => `${item} AS c${column}`)
        .join(", ");
      const where = pick(["", " WHERE b > 0", " WHERE b IS NULL", " WHERE id > 100"]);
      const having = pick([
        "",
        ` HAVING ${pick(["SUM(b)", "COUNT(b)", "MIN(b)"])} > 1`,
        " HAVING COUNT(*) > 3",
      ]);
      const group = by ? ` GROUP BY ${by}` : "";
      const sql = `SELECT ${items} FROM t${where}${group}${having}`;
      // SQLite wants GROUP BY or an aggregate in SELECT, which every query here has.
      const expected = sqlite.prepare(by ? `${sql} ORDER BY ${by}` : sql).all();

      const actual = toArray(runQuery(sql, table).select.rows);

      expect(actual, sql).toEqual(expected.map((row) => Object.values(row)));
    }
  });
});
