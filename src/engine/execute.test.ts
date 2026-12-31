import { describe, expect, test } from "vitest";
import { sampleDatabase } from "../data/sample";
import { runQuery } from "./execute";
import { toArray } from "./list";
import { SqlError } from "./types";

const run = (sql: string) => {
  const result = runQuery(sql, sampleDatabase);
  return { ...result, select: { ...result.select, rows: toArray(result.select.rows) } };
};

const ids = (condition: string) =>
  run(`SELECT id FROM uczniowie WHERE ${condition}`).select.rows.map((row) => row[0]);

const value = (expression: string) =>
  run(`SELECT ${expression} FROM uczniowie WHERE id = 1`).select.rows[0]?.[0];

const errorFor = (sql: string): SqlError => {
  try {
    run(sql);
  } catch (error) {
    if (error instanceof SqlError) return error;
    throw error;
  }
  throw new Error(`Expected an error for: ${sql}`);
};

describe("stages", () => {
  test("keeps the source rows and explains every one of them", () => {
    const result = run("SELECT nazwisko FROM uczniowie WHERE srednia > 4 AND miasto = 'Kraków'");

    expect(result.from.tables[0]?.rows).toHaveLength(12);
    expect(result.where?.allRows).toHaveLength(12);
    expect(result.where?.atoms).toEqual(["srednia > 4", "miasto = 'Kraków'"]);
    expect(result.select.rows).toEqual([["Kowalska"], ["Żak"], ["Lis"], ["Zielińska"]]);
  });

  test("puts the columns used by the condition first", () => {
    const where = run("SELECT id FROM uczniowie WHERE srednia > 4 AND miasto = 'Kraków'").where;

    expect(where?.columns.slice(0, 4)).toEqual(["srednia", "miasto", "id", "imie"]);
    expect(where?.allRows?.at(0).values.slice(0, 4)).toEqual([4.75, "Kraków", 1, "Anna"]);
  });

  test("distinguishes FALSE from UNKNOWN", () => {
    const where = run("SELECT * FROM uczniowie WHERE srednia > 4").where;

    expect(where?.allRows?.at(1).verdict).toBe(false);
    expect(where?.allRows?.at(3).verdict).toBeNull();
    expect(where).toMatchObject({ total: 12, kept: 5, unknown: 2 });
  });

  test("shows how AND and OR are grouped", () => {
    const where = run("SELECT id FROM uczniowie WHERE id = 1 OR id = 2 AND klasa = '4A'").where;

    expect(where?.grouping).toBe("id = 1 OR (id = 2 AND klasa = '4A')");
  });

  test("does not add a grouping when only one operator is used", () => {
    expect(run("SELECT id FROM uczniowie WHERE id = 1 OR id = 2").where?.grouping).toBeNull();
  });

  test("has no WHERE stage without a condition", () => {
    const result = run("SELECT * FROM uczniowie;");

    expect(result.where).toBeNull();
    expect(result.select.rows).toHaveLength(12);
    expect(result.select.columns).toEqual(result.from.tables[0]?.columns);
  });

  test("names result columns", () => {
    const result = run("SELECT u.IMIE, srednia + 1, id AS numer FROM uczniowie AS u");

    expect(result.select.columns).toEqual(["imie", "srednia + 1", "numer"]);
  });
});

describe("MySQL semantics", () => {
  test("ignores case and most Polish accents, but not ł", () => {
    expect(ids("nazwisko = 'zak'")).toEqual([3, 4]);
    expect(ids("miasto = 'KRAKOW'")).toEqual([1, 3, 6, 7, 11]);
    expect(ids("nazwisko = 'lukasik'")).toEqual([]);
  });

  test("ignores trailing spaces in = but not in LIKE", () => {
    expect(ids("imie = 'Anna  '")).toEqual([1]);
    expect(ids("imie LIKE 'Anna '")).toEqual([]);
  });

  test("supports LIKE wildcards and escapes", () => {
    expect(ids("nazwisko LIKE '%ska'")).toEqual([1, 5, 9, 11]);
    expect(ids("imie LIKE '_wa'")).toEqual([9]);
    expect(value("'50%' LIKE '50\\%'")).toBe(1);
    expect(value("'505' LIKE '50\\%'")).toBe(0);
  });

  test("treats NULL in IN and BETWEEN as unknown only when it matters", () => {
    expect(value("1 IN (1, NULL)")).toBe(1);
    expect(value("2 IN (1, NULL)")).toBeNull();
    expect(value("2 NOT IN (1, NULL)")).toBeNull();
    expect(value("5 BETWEEN 10 AND NULL")).toBe(0);
    expect(value("5 BETWEEN 1 AND NULL")).toBeNull();
    expect(value("NULL <=> NULL")).toBe(1);
  });

  test("calculates like MySQL", () => {
    expect(value("7 / 2")).toBe(3.5);
    expect(value("7 DIV 2")).toBe(3);
    expect(value("7 % 2")).toBe(1);
    expect(value("1 / 0")).toBeNull();
    expect(value("0.1 + 0.2 = 0.3")).toBe(1);
    expect(value("'5 kg' + 1")).toBe(6);
  });

  test("compares dates with text", () => {
    expect(ids("data_urodzenia >= '2008-1-1'")).toEqual([3, 7, 11]);
    expect(ids("data_urodzenia LIKE '2006%'")).toEqual([5, 10]);
  });
});

describe("functions", () => {
  test.each<[string, number | string | null]>([
    ["YEAR(data_urodzenia)", 2007],
    ["MONTH(data_urodzenia)", 3],
    ["DAY(data_urodzenia)", 14],
    ["DAYOFWEEK('2026-12-31')", 5],
    ["WEEKDAY('2026-12-31')", 3],
    ["DATEDIFF('2008-03-01', '2008-02-28')", 2],
    ["YEAR('to nie data')", null],
    ["LEFT(nazwisko, 3)", "Kow"],
    ["RIGHT(nazwisko, 3)", "ska"],
    ["RIGHT(nazwisko, 0)", ""],
    ["SUBSTRING(nazwisko, 2, 3)", "owa"],
    ["SUBSTRING(nazwisko, -3)", "ska"],
    ["SUBSTRING(nazwisko, 0)", ""],
    ["LENGTH('Żak')", 4],
    ["CHAR_LENGTH('Żak')", 3],
    ["CONCAT(imie, ' ', nazwisko)", "Anna Kowalska"],
    ["CONCAT(imie, NULL)", null],
    ["UPPER(miasto)", "KRAKÓW"],
    ["REPLACE(imie, 'n', '$&')", "A$&$&a"],
    ["ROUND(2.5)", 3],
    ["ROUND(-2.5)", -3],
    ["ROUND(1.005, 2)", 1.01],
    ["FLOOR(srednia)", 4],
    ["CEIL(srednia)", 5],
    ["MOD(7, 3)", 1],
    ["IF(srednia > 4, 'tak', 'nie')", "tak"],
    ["IFNULL(NULL, imie)", "Anna"],
    ["COALESCE(NULL, NULL, 3)", 3],
  ])("%s", (expression, expected) => {
    expect(value(expression)).toBe(expected);
  });

  test("work inside conditions", () => {
    expect(ids("YEAR(data_urodzenia) = 2008 AND LEFT(nazwisko, 1) = 'z'")).toEqual([3, 11]);
  });
});

describe("pitfall: LENGTH counts bytes", () => {
  test("is reported for LENGTH", () => {
    const result = run("SELECT id FROM uczniowie WHERE LENGTH(nazwisko) > 3");

    expect(result.pitfalls.map((pitfall) => pitfall.code)).toEqual(["length-bytes"]);
  });

  test("is not reported for CHAR_LENGTH", () => {
    expect(run("SELECT CHAR_LENGTH(nazwisko) FROM uczniowie").pitfalls).toEqual([]);
  });
});

describe("errors", () => {
  test.each([
    ["SELECT * FROM klasy", "Nie ma tabeli"],
    ["SELECT wiek FROM uczniowie", "Nie ma kolumny"],
    ["SELECT x.id FROM uczniowie", "Nieznana tabela lub alias"],
    ["SELECT srednia AS s FROM uczniowie WHERE s > 4", "nie jest widoczny w WHERE"],
    ["SELECT * FROM uczniowie WHERE srednia > 4,5", "kropka, nie przecinek"],
    ["SELECT * FROM uczniowie ORDER BY id", "etapie 5"],
    ["SELECT * FROM uczniowie JOIN oceny", "Nie ma tabeli"],
    ["SELECT * FROM uczniowie WHERE id IN (SELECT id FROM uczniowie)", "etapie 6"],
    ["SELECT COUNT(*) FROM uczniowie", "etapie 4"],
    ["SELECT FOO(id) FROM uczniowie", "Nieznana funkcja"],
    ["SELECT LEFT(imie) FROM uczniowie", "liczbę argumentów"],
    ["SELECT YEAR(id) FROM uczniowie", "oczekuje daty"],
    ["SELECT ABS(data_urodzenia) FROM uczniowie", "dostała datę"],
    ["DELETE FROM uczniowie", "od SELECT"],
    ["SELECT * FROM uczniowie WHERE imie = 'Anna", "Brakuje zamykającego"],
    ["SELECT * FROM uczniowie WHERE data_urodzenia > '2007-02-30'", "niepoprawna data"],
    ["SELECT * FROM uczniowie WHERE", "koniec zapytania"],
  ])("%s", (sql, message) => {
    expect(errorFor(sql).message).toContain(message);
  });

  test("points at the offending part of the query", () => {
    const sql = "SELECT id FROM uczniowie WHERE wiek > 1";
    const { span } = errorFor(sql);

    expect(sql.slice(span.start, span.end)).toBe("wiek");
  });
});

describe("pitfall: comparison with NULL", () => {
  test.each(["miasto = NULL", "miasto <> NULL", "NULL != miasto", "id = 1 OR srednia > NULL"])(
    "is reported for %s",
    (condition) => {
      const result = run(`SELECT * FROM uczniowie WHERE ${condition}`);

      expect(result.pitfalls.map((pitfall) => pitfall.code)).toEqual(["null-comparison"]);
    },
  );

  test.each(["miasto IS NULL", "miasto IS NOT NULL", "miasto <=> NULL", "miasto = 'NULL'"])(
    "is not reported for %s",
    (condition) => {
      expect(run(`SELECT * FROM uczniowie WHERE ${condition}`).pitfalls).toEqual([]);
    },
  );
});
