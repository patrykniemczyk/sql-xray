import { describe, expect, test } from "vitest";
import { runQuery } from "./execute";
import { toArray } from "./list";
import type { Limits } from "./relation";
import { type Database, SqlError } from "./types";

const database: Database = [
  {
    name: "klienci",
    columns: [
      { name: "id", type: "int" },
      { name: "nazwisko", type: "text" },
      { name: "miasto", type: "text" },
    ],
    rows: [
      [1, "Kot", "Łódź"],
      [2, "Lis", "Gdańsk"],
      [3, "Bąk", "Łódź"],
      [4, "Żuk", null],
    ],
  },
  {
    name: "zakupy",
    columns: [
      { name: "nr", type: "int" },
      { name: "klient", type: "int" },
      { name: "kwota", type: "decimal" },
      { name: "dzien", type: "date" },
    ],
    rows: [
      [10, 1, 5, "2024-01-05"],
      [11, 1, 7.5, "2024-02-10"],
      [12, 2, 20, "2024-02-10"],
      [13, null, 2, "2024-03-01"],
    ],
  },
];

const run = (sql: string, limits?: Limits) => {
  const result = runQuery(sql, database, limits);
  return { ...result, rows: toArray(result.result.rows) };
};

const codes = (sql: string) => run(sql).pitfalls.map((pitfall) => pitfall.code);

const errorFor = (sql: string, limits?: Limits): SqlError => {
  try {
    run(sql, limits);
  } catch (error) {
    if (error instanceof SqlError) return error;
    throw error;
  }
  throw new Error(`Expected an error for: ${sql}`);
};

const names = (where: string) =>
  run(`SELECT nazwisko FROM klienci k WHERE ${where}`).rows.map(([name]) => name);

describe("subqueries in conditions", () => {
  test.each([
    ["id IN (SELECT klient FROM zakupy)", ["Kot", "Lis"]],
    ["id NOT IN (SELECT klient FROM zakupy WHERE klient IS NOT NULL)", ["Bąk", "Żuk"]],
    ["id NOT IN (SELECT klient FROM zakupy)", []],
    ["NOT id IN (SELECT klient FROM zakupy)", []],
    ["id IN (SELECT klient FROM zakupy WHERE kwota > 100)", []],
    // Nothing is in an empty set, not even NULL.
    ["miasto NOT IN (SELECT miasto FROM klienci WHERE id > 9)", ["Kot", "Lis", "Bąk", "Żuk"]],
    ["miasto IN (SELECT miasto FROM klienci WHERE id = 1)", ["Kot", "Bąk"]],
    ["EXISTS (SELECT * FROM zakupy z WHERE z.klient = k.id)", ["Kot", "Lis"]],
    ["NOT EXISTS (SELECT 1 FROM zakupy WHERE klient = k.id)", ["Bąk", "Żuk"]],
    ["(SELECT COUNT(*) FROM zakupy WHERE klient = k.id) = 2", ["Kot"]],
    ["(SELECT SUM(kwota) FROM zakupy WHERE klient = k.id) > 10", ["Kot", "Lis"]],
    ["id = (SELECT klient FROM zakupy ORDER BY kwota DESC LIMIT 1)", ["Lis"]],
    ["id = (SELECT klient FROM zakupy WHERE kwota > 100)", []],
    [
      "miasto IN (SELECT miasto FROM klienci WHERE id IN (SELECT klient FROM zakupy " +
        "WHERE kwota > (SELECT AVG(kwota) FROM zakupy)))",
      ["Lis"],
    ],
    // The innermost query refers to the outermost one.
    [
      "EXISTS (SELECT 1 FROM zakupy z WHERE EXISTS " +
        "(SELECT 1 FROM zakupy y WHERE y.klient = k.id AND y.nr > z.nr))",
      ["Kot", "Lis"],
    ],
  ])("%s", (where, expected) => {
    expect(names(where)).toEqual(expected);
  });

  test("compares dates returned by a subquery", () => {
    const result = run("SELECT nr FROM zakupy WHERE dzien = (SELECT MAX(dzien) FROM zakupy)");

    expect(result.rows).toEqual([[13]]);
  });

  test("works in SELECT, HAVING, ORDER BY and ON", () => {
    expect(
      run(
        "SELECT nazwisko, (SELECT SUM(kwota) FROM zakupy WHERE klient = k.id) AS razem " +
          "FROM klienci k ORDER BY razem DESC, nazwisko",
      ).rows,
    ).toEqual([
      ["Lis", 20],
      ["Kot", 12.5],
      ["Bąk", null],
      ["Żuk", null],
    ]);
    expect(
      run(
        "SELECT klient, SUM(kwota) FROM zakupy GROUP BY klient " +
          "HAVING SUM(kwota) > (SELECT AVG(kwota) FROM zakupy)",
      ).rows,
    ).toEqual([
      [1, 12.5],
      [2, 20],
    ]);
    expect(
      run(
        "SELECT nr FROM zakupy z JOIN klienci k " +
          "ON k.id = z.klient AND z.kwota > (SELECT MIN(kwota) FROM zakupy)",
      ).rows,
    ).toEqual([[10], [11], [12]]);
    expect(
      run(
        "SELECT miasto, (SELECT COUNT(*) FROM zakupy) FROM klienci GROUP BY miasto " +
          "ORDER BY miasto",
      ).rows,
    ).toEqual([
      [null, 4],
      ["Gdańsk", 4],
      ["Łódź", 4],
    ]);
  });
});

describe("subqueries in FROM", () => {
  test("become tables", () => {
    const result = run(
      "SELECT nazwisko, ile FROM klienci JOIN " +
        "(SELECT klient, COUNT(*) AS ile FROM zakupy GROUP BY klient) AS t ON t.klient = klienci.id",
    );

    expect(result.rows).toEqual([
      ["Kot", 2],
      ["Lis", 1],
    ]);
    expect(result.from.tables[1]?.name).toBe("t");
    expect(result.from.tables[1]?.derived?.result.group?.by).toEqual(["klient"]);
  });

  test("can be nested and aggregated", () => {
    const result = run(
      "SELECT MAX(suma) FROM (SELECT SUM(kwota) AS suma FROM zakupy GROUP BY klient) s",
    );

    expect(result.rows).toEqual([[20]]);
  });
});

describe("subquery traces", () => {
  test("show a subquery that runs once", () => {
    const sql = "SELECT nr FROM zakupy WHERE kwota > (SELECT AVG(kwota) FROM zakupy)";
    const [info] = run(sql).where?.subqueries ?? [];

    expect(info).toMatchObject({
      text: "(SELECT AVG(kwota) FROM zakupy)",
      kind: "value",
      uses: [],
    });
    expect(toArray(info?.once?.values ?? { length: 0, at: () => null })).toEqual([8.625]);
    expect(run(sql).where?.allRows?.at(0).runs).toBeUndefined();
  });

  test("show what a correlated subquery returned for every row", () => {
    const stage = run(
      "SELECT nazwisko FROM klienci k WHERE " +
        "(SELECT COUNT(*) FROM zakupy z WHERE z.klient = k.id) > 1",
    ).where;

    expect(stage?.subqueries).toMatchObject([{ uses: ["k.id"], once: null }]);
    const second = stage?.allRows?.at(1).runs?.[0];
    expect(second?.bindings).toEqual([2]);
    expect(second?.values.at(0)).toBe(1);
    expect(second?.open().sql).toBe("SELECT COUNT(*) FROM zakupy z WHERE z.klient = 2");
    expect(second?.open().result.where?.kept).toBe(1);
  });

  test("write the values of the outer row as SQL literals", () => {
    const stage = run(
      "SELECT id FROM klienci k WHERE EXISTS " +
        "(SELECT 1 FROM klienci i WHERE i.miasto = k.miasto AND i.id <> k.id)",
    ).where;

    expect(stage?.allRows?.at(0).runs?.[0]?.open().sql).toBe(
      "SELECT 1 FROM klienci i WHERE i.miasto = 'Łódź' AND i.id <> 1",
    );
    expect(stage?.allRows?.at(3).runs?.[0]?.open().sql).toContain("i.miasto = NULL");
  });

  test("cover HAVING and SELECT", () => {
    const result = run(
      "SELECT klient, (SELECT nazwisko FROM klienci WHERE id = z.klient) FROM zakupy z " +
        "GROUP BY klient HAVING EXISTS (SELECT 1 FROM klienci WHERE id = z.klient)",
    );

    expect(result.having?.subqueries).toMatchObject([{ kind: "exists", uses: ["z.klient"] }]);
    // The group keys come before the columns of the subqueries.
    expect(result.having?.conditionColumns).toBe(1);
    expect(result.having?.allRows?.at(1).runs?.[0]?.count).toBe(1);
    expect(result.select.subqueries).toMatchObject([{ kind: "value", uses: ["z.klient"] }]);
    expect(result.select.runsAt?.(1)[0]?.values.at(0)).toBe("Lis");
  });
});

describe("subquery errors", () => {
  test.each([
    ["SELECT * FROM klienci WHERE id = (SELECT klient FROM zakupy)", "zwróciło 4 wierszy"],
    ["SELECT * FROM klienci WHERE id IN (SELECT nr, klient FROM zakupy)", "jedną kolumnę"],
    ["SELECT * FROM klienci WHERE id = (SELECT * FROM zakupy)", "jedną kolumnę"],
    ["SELECT * FROM klienci WHERE id IN (SELECT wiek FROM zakupy)", "Nie ma kolumny „wiek”"],
    ["SELECT * FROM klienci WHERE EXISTS (SELECT 1 FROM brak)", "Nie ma tabeli „brak”"],
    ["SELECT * FROM klienci WHERE id > ALL (SELECT klient FROM zakupy)", "ANY, SOME i ALL"],
    ["SELECT * FROM klienci WHERE EXISTS (1)", "„SELECT”"],
    ["SELECT * FROM (klienci)", "tylko podzapytanie"],
    ["SELECT * FROM (SELECT nr, nr FROM zakupy) t", "dwa razy"],
    ["SELECT * FROM klienci k, (SELECT * FROM zakupy WHERE klient = k.id) t", "alias „k”"],
  ])("%s", (sql, message) => {
    expect(errorFor(sql).message).toContain(message);
  });

  test("points into the subquery even after values were written into it", () => {
    const sql =
      "SELECT * FROM klienci k WHERE EXISTS " +
      "(SELECT 1 FROM zakupy WHERE klient = k.id AND brak = 1)";
    const { span } = errorFor(sql);

    expect(sql.slice(span.start, span.end)).toBe("brak");
  });

  test("limits the work of a correlated subquery", () => {
    const limits = { rows: 100, pairs: 10, sample: 10 };
    const sql = "SELECT * FROM klienci k WHERE EXISTS (SELECT 1 FROM zakupy WHERE klient = k.id)";

    expect(errorFor(sql, limits).message).toContain("zbyt dużo wierszy");
  });
});

describe("pitfall: NOT IN with NULL", () => {
  test.each([
    "id NOT IN (SELECT klient FROM zakupy)",
    "NOT id IN (SELECT klient FROM zakupy)",
    "id NOT IN (1, NULL)",
  ])("is reported for %s", (where) => {
    expect(codes(`SELECT * FROM klienci WHERE ${where}`)).toEqual(["not-in-null"]);
  });

  test.each([
    "id NOT IN (SELECT klient FROM zakupy WHERE klient IS NOT NULL)",
    "id IN (SELECT klient FROM zakupy)",
    "id NOT IN (1, 2)",
    "id IN (1, NULL)",
  ])("is not reported for %s", (where) => {
    expect(codes(`SELECT * FROM klienci WHERE ${where}`)).toEqual([]);
  });
});

describe("pitfall: column of the outer query selected by a subquery", () => {
  test("is reported when the inner table has no such column", () => {
    const result = run("SELECT * FROM klienci WHERE id IN (SELECT id FROM zakupy)");

    expect(result.rows).toHaveLength(4);
    expect(result.pitfalls.map((pitfall) => pitfall.code)).toEqual(["outer-column-selected"]);
  });

  test("is not reported for a column of the inner table", () => {
    expect(codes("SELECT * FROM klienci WHERE id IN (SELECT klient FROM zakupy)")).toEqual([]);
  });
});

describe("pitfall: column compared with itself", () => {
  test.each([
    "SELECT * FROM klienci WHERE miasto = miasto",
    "SELECT * FROM klienci k WHERE EXISTS " +
      "(SELECT 1 FROM klienci WHERE miasto = klienci.miasto AND id <> k.id)",
  ])("is reported for %s", (sql) => {
    expect(codes(sql)).toContain("same-column");
  });

  test.each([
    "SELECT * FROM klienci k WHERE EXISTS " +
      "(SELECT 1 FROM klienci i WHERE i.miasto = k.miasto AND i.id <> k.id)",
    "SELECT * FROM klienci a JOIN klienci b ON a.miasto = b.miasto",
  ])("is not reported for %s", (sql) => {
    expect(codes(sql)).not.toContain("same-column");
  });
});

describe("pitfalls inside subqueries", () => {
  test("are reported with their place in the whole query", () => {
    const sql =
      "SELECT * FROM klienci WHERE id = " +
      "(SELECT klient FROM zakupy ORDER BY dzien = '2024-02-10' DESC LIMIT 1)";
    const [pitfall] = run(sql).pitfalls;

    expect(pitfall?.code).toBe("limit-tie");
    expect(pitfall?.message).toMatch(/^W podzapytaniu: LIMIT przecina remis/);
    expect(sql.slice(pitfall?.span.start, pitfall?.span.end)).toBe("LIMIT 1");
  });

  test("leave out comparisons with NULL that the outer row brought", () => {
    const sql =
      "SELECT * FROM klienci k WHERE EXISTS " +
      "(SELECT 1 FROM klienci i WHERE i.miasto = k.miasto AND i.id <> k.id)";

    expect(codes(sql)).toEqual([]);
  });

  test("keep comparisons with NULL written by the user", () => {
    const sql =
      "SELECT * FROM klienci k WHERE EXISTS " +
      "(SELECT 1 FROM zakupy WHERE klient = k.id AND kwota = NULL)";

    expect(codes(sql)).toEqual(["null-comparison"]);
  });
});
