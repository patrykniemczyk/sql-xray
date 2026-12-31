import { describe, expect, it } from "vitest";
import { sampleDatabase } from "../data/sample";
import type { Database } from "../engine/types";
import { suggest } from "./suggest";
import { uppercased } from "./uppercase";

/** The cursor stands where `|` is. */
function at(marked: string, database: Database = sampleDatabase, explicit = false) {
  const position = marked.indexOf("|");
  return suggest(marked.replace("|", ""), position, database, explicit);
}

const labels = (marked: string, database?: Database, explicit?: boolean) =>
  at(marked, database, explicit)?.options.map((option) => option.label) ?? [];

const imported: Database = [
  {
    name: "psy rasy",
    columns: [
      { name: "data urodzenia", type: "date" },
      { name: "order", type: "int" },
      { name: "offset", type: "int" },
    ],
    rows: [],
  },
];

describe("suggest", () => {
  it("lists the tables after FROM, JOIN and a comma", () => {
    const tables = ["uczniowie", "wypozyczenia"];
    expect(labels("SELECT * FROM |")).toEqual(tables);
    expect(labels("SELECT * FROM uczniowie u JOIN |")).toEqual(tables);
    expect(labels("SELECT * FROM uczniowie, |")).toEqual(tables);
    expect(labels("SELECT * FROM wyp|")).toEqual(["wypozyczenia"]);
  });

  it("offers columns only of the tables used in FROM, also before FROM is reached", () => {
    expect(labels("SELECT naz| FROM uczniowie")).toEqual(["nazwisko"]);
    expect(labels("SELECT ty| FROM uczniowie")).toEqual([]);
    expect(labels("SELECT naz|")).toEqual([]);
    expect(labels("SELECT * FROM wypozyczenia WHERE ty|")).toEqual(["tytul"]);
  });

  it("offers the columns after a table name or an alias", () => {
    expect(labels("SELECT w.| FROM uczniowie u JOIN wypozyczenia w ON w.id_ucznia = u.id")).toEqual(
      ["id", "id_ucznia", "tytul", "data_wypozyczenia", "data_zwrotu"],
    );
    expect(labels("SELECT uczniowie.kl| FROM uczniowie")).toEqual(["klasa"]);
    expect(labels("SELECT * FROM uczniowie AS u WHERE u.mia|")).toEqual(["miasto"]);
    expect(labels("SELECT x.| FROM uczniowie")).toEqual([]);
  });

  it("offers aliases, functions and keywords", () => {
    expect(labels("SELECT cou|")).toEqual(["COUNT"]);
    expect(labels("SELECT * FROM uczniowie whe|")).toEqual(["WHERE"]);
    expect(
      labels("SELECT klasa, COUNT(*) AS ilu FROM uczniowie GROUP BY klasa ORDER BY il|"),
    ).toEqual(["ilu"]);
    expect(labels("SELECT * FROM (SELECT klasa FROM uczniowie) AS klasy WHERE kla|")).toContain(
      "klasy",
    );
  });

  it("keeps quiet where a suggestion would be in the way", () => {
    // A new alias, a finished word, a short alias after a table.
    expect(at("SELECT imie AS na| FROM uczniowie")).toBeNull();
    expect(at("SELECT * FROM uczniowie|")).toBeNull();
    expect(at("SELECT * FROM wypozyczenia w|")).toBeNull();
    expect(at("SELECT * FROM uczniowie WHERE id IN|")).toBeNull();
    expect(at("SELECT |")).toBeNull();
    expect(at("SELECT * FROM uczniowie LIMIT 1|")).toBeNull();
  });

  it("does not suggest anything in strings, comments and quoted names", () => {
    expect(at("SELECT * FROM uczniowie WHERE miasto = 'wy|'")).toBeNull();
    expect(at("SELECT * FROM uczniowie WHERE miasto = 'from |")).toBeNull();
    expect(at("-- from |")).toBeNull();
    expect(at("/* from | */")).toBeNull();
    expect(at("SELECT `im|`")).toBeNull();
    expect(labels("SELECT 'x' FROM |")).toHaveLength(2);
  });

  it("appears on request before anything is typed", () => {
    expect(labels("SELECT | FROM uczniowie", sampleDatabase, true)).toContain("imie");
  });

  it("knows the tables defined by WITH and their columns", () => {
    const with_ = "WITH liczby AS (SELECT id_ucznia, COUNT(*) AS ile FROM wypozyczenia GROUP BY 1)";
    expect(labels(`${with_} SELECT * FROM |`)).toEqual(["uczniowie", "wypozyczenia", "liczby"]);
    expect(labels(`${with_} SELECT il| FROM liczby`)).toEqual(["ile"]);
    expect(labels(`${with_} SELECT l.| FROM liczby l`)).toEqual(["id_ucznia", "ile"]);
    // The tables inside a definition are not tables of the main query.
    expect(labels(`${with_} SELECT tyt| FROM liczby`)).toEqual([]);
    expect(labels(`${with_} se|`)).toEqual(["SELECT"]);
  });

  it("suggests inside a definition what that definition can read", () => {
    expect(labels("WITH a AS (SELECT naz| FROM uczniowie) SELECT * FROM a")).toEqual(["nazwisko"]);
    expect(labels("WITH a AS (SELECT * FROM uczniowie), b AS (SELECT * FROM |")).toContain("a");
    expect(labels("WITH a AS (SELECT * FROM |), b AS (SELECT 1 FROM a)")).not.toContain("b");
  });

  it("reads the columns of a definition with a star, a list of names or an open query", () => {
    expect(labels("WITH a AS (SELECT * FROM uczniowie) SELECT mia| FROM a")).toEqual(["miasto"]);
    expect(labels("WITH a (x_1, x_2) AS (SELECT 1, 2 FROM uczniowie) SELECT x_| FROM a")).toEqual([
      "x_1",
      "x_2",
    ]);
    expect(labels("WITH a AS (SELECT u.imie, klasa k FROM uczniowie u) SELECT a.| FROM a")).toEqual(
      ["imie", "k"],
    );
  });

  it("keeps quiet where a new name is written after WITH", () => {
    expect(at("WITH ucz|")).toBeNull();
    expect(at("WITH a AS (SELECT * FROM uczniowie), wy|")).toBeNull();
    expect(at("WITH a (imi|")).toBeNull();
  });

  it("writes names that need them with backticks", () => {
    expect(at("SELECT * FROM ps|", imported)?.options[0]?.insert).toBe("`psy rasy`");
    expect(at("SELECT dat| FROM `psy rasy`", imported)?.options[0]?.insert).toBe(
      "`data urodzenia`",
    );
  });

  it("replaces only the word before the cursor", () => {
    expect(at("SELECT naz| FROM uczniowie")?.from).toBe(7);
  });
});

/** `sql` ends right after the finished word, unless `rest` follows. */
const capitals = (sql: string, rest = " ", database: Database = sampleDatabase) =>
  uppercased(sql + rest, sql.length, database)?.insert ?? null;

describe("uppercased", () => {
  it("capitalizes keywords", () => {
    expect(capitals("select")).toBe("SELECT");
    expect(capitals("SELECT * From")).toBe("FROM");
    expect(capitals("SELECT * FROM uczniowie order")).toBe("ORDER");
  });

  it("capitalizes a function only before a parenthesis", () => {
    expect(capitals("SELECT count", "(")).toBe("COUNT");
    expect(capitals("SELECT year", "(")).toBe("YEAR");
    expect(capitals("SELECT year")).toBeNull();
  });

  it("leaves names, strings and comments alone", () => {
    expect(capitals("SELECT imie")).toBeNull();
    expect(capitals("SELECT u.order")).toBeNull();
    expect(capitals("SELECT 'select")).toBeNull();
    expect(capitals("SELECT `from")).toBeNull();
    expect(capitals("-- select")).toBeNull();
    expect(capitals("SELECT offset", " ", imported)).toBeNull();
    expect(capitals("SELECT 1 FROM uczniowie LIMIT 1 offset")).toBe("OFFSET");
  });
});
