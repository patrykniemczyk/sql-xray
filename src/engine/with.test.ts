import { describe, expect, it } from "vitest";
import { sampleDatabase } from "../data/sample";
import { runQuery } from "./execute";
import { toArray } from "./list";
import { SqlError } from "./types";

const run = (sql: string) => runQuery(sql, sampleDatabase);
const rows = (sql: string) => toArray(run(sql).result.rows);

function failure(sql: string): { message: string; at: string } {
  try {
    run(sql);
  } catch (error) {
    if (error instanceof SqlError) {
      return { message: error.message, at: sql.slice(error.span.start, error.span.end) };
    }
    throw error;
  }
  throw new Error("The query did not fail.");
}

const CLASSES = "WITH klasy AS (SELECT klasa, COUNT(*) AS ilu FROM uczniowie GROUP BY klasa)";

describe("WITH", () => {
  it("defines a table for the query that follows, with its own stages", () => {
    const result = run(`${CLASSES} SELECT klasa FROM klasy WHERE ilu = 4 ORDER BY klasa`);

    expect(toArray(result.result.rows)).toEqual([["4A"], ["4B"], ["4C"]]);
    expect(result.with.map((table) => [table.name, table.columns])).toEqual([
      ["klasy", ["klasa", "ilu"]],
    ]);
    expect(result.with[0]?.result.group?.groups.length).toBe(3);
    expect(result.from.tables[0]?.fromWith).toBe(true);
  });

  it("lets a table use the earlier ones and renames columns", () => {
    expect(
      rows(`${CLASSES}, najwieksze (nazwa) AS (SELECT klasa FROM klasy WHERE ilu >= 4)
        SELECT COUNT(nazwa) FROM najwieksze`),
    ).toEqual([[3]]);
  });

  it("is visible in subqueries, also correlated ones", () => {
    const loans =
      "WITH liczby AS (SELECT id_ucznia, COUNT(*) AS ile FROM wypozyczenia GROUP BY id_ucznia)";
    expect(
      rows(`${loans} SELECT id_ucznia FROM liczby
        WHERE ile = (SELECT MAX(ile) FROM liczby) ORDER BY id_ucznia`).length,
    ).toBeGreaterThan(0);
    expect(
      rows(`${loans} SELECT nazwisko FROM uczniowie u
        WHERE EXISTS (SELECT 1 FROM liczby l WHERE l.id_ucznia = u.id AND l.ile > 1)`).length,
    ).toBeGreaterThan(0);
  });

  it("hides a table of the same name, except inside its own definition", () => {
    expect(
      rows(
        "WITH uczniowie AS (SELECT * FROM uczniowie WHERE klasa = '4A') " +
          "SELECT COUNT(*) FROM uczniowie",
      ),
    ).toEqual([[4]]);
  });

  it("reports the pitfalls of a definition with the name of its table", () => {
    const sql = "WITH x AS (SELECT * FROM uczniowie WHERE miasto = NULL) SELECT COUNT(*) FROM x";
    const [pitfall] = run(sql).pitfalls;

    expect(pitfall?.message).toMatch(/^W tabeli „x”: /);
    expect(sql.slice(pitfall?.span.start, pitfall?.span.end)).toBe("miasto = NULL");
  });

  it("points at the mistake inside a definition", () => {
    expect(failure("WITH x AS (SELECT wiek FROM uczniowie) SELECT * FROM x")).toMatchObject({
      at: "wiek",
    });
  });

  it.each([
    ["WITH a AS (SELECT * FROM b), b AS (SELECT * FROM uczniowie) SELECT * FROM a", /wcześniej/],
    ["WITH a AS (SELECT * FROM a) SELECT * FROM a", /RECURSIVE/],
    ["WITH RECURSIVE a AS (SELECT * FROM uczniowie) SELECT * FROM a", /RECURSIVE/],
    [`${CLASSES}, klasy AS (SELECT * FROM uczniowie) SELECT * FROM klasy`, /dwa razy/],
    ["WITH a (x, y) AS (SELECT id FROM uczniowie) SELECT * FROM a", /różni się/],
    ["WITH a AS (SELECT id, id FROM uczniowie) SELECT * FROM a", /w tabeli „a” z WITH dwa razy/],
    [`${CLASSES}`, /Po tabelach z WITH oczekiwano „SELECT”/],
    [`${CLASSES}; SELECT * FROM klasy`, /oczekiwano „SELECT”/],
    ["SELECT * FROM (WITH a AS (SELECT 1 FROM uczniowie) SELECT * FROM a) t", /samym początku/],
    [
      "SELECT id FROM uczniowie WHERE id IN (WITH a AS (SELECT 1 FROM uczniowie) SELECT 1 FROM a)",
      /samym początku/,
    ],
  ])("explains why %s fails", (sql, message) => {
    expect(failure(sql).message).toMatch(message);
  });
});
