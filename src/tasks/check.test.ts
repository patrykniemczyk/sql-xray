import { describe, expect, it } from "vitest";
import { sampleDatabase } from "../data/sample";
import { runQuery } from "../engine/execute";
import { toArray } from "../engine/list";
import { check } from "./check";
import { TASKS } from "./tasks";

const result = (sql: string) => runQuery(sql, sampleDatabase).result;

function judge(id: string, sql: string) {
  const task = TASKS.find((candidate) => candidate.id === id);
  if (!task) throw new Error(`No task ${id}`);
  return check(result(sql), result(task.solution), task.ordered ?? false);
}

/** Worked out by hand from the sample data. */
const ANSWERS: Record<string, (string | number)[][]> = {
  "klasa-rocznik": [
    ["Zofia", "Żak"],
    ["Ola", "Lis"],
  ],
  "spoza-krakowa": [
    ["Piotr", "Nowak"],
    ["Jan", "Zak"],
    ["Katarzyna", "Wiśniewska"],
    ["Tomasz", "Wójcik"],
    ["Ewa", "Kamińska"],
    ["Adam", "Lewandowski"],
    ["Kacper", "Szymański"],
  ],
  "dwie-klasy": [
    ["Anna", "Kowalska", 4.75],
    ["Zofia", "Żak", 5.1],
    ["Ola", "Lis", 4.4],
    ["Julia", "Zielińska", 5],
  ],
  miasta: [["Kraków"], ["Niepołomice"], ["Skawina"], ["Wieliczka"]],
  podium: [
    ["Zofia", "Żak", 5.1],
    ["Julia", "Zielińska", 5],
    ["Ewa", "Kamińska", 4.75],
  ],
  "lalka-solaris": [
    ["Anna", "Kowalska"],
    ["Zofia", "Żak"],
    ["Michał", "Łukasik"],
  ],
  nieoddane: [
    ["Anna", "Kowalska", "Solaris"],
    ["Zofia", "Żak", "Ferdydurke"],
    ["Michał", "Łukasik", "Lalka"],
    ["Julia", "Zielińska", "Ferdydurke"],
  ],
  "bez-wypozyczen": [
    ["Piotr", "Nowak"],
    ["Katarzyna", "Wiśniewska"],
    ["Tomasz", "Wójcik"],
    ["Ewa", "Kamińska"],
    ["Adam", "Lewandowski"],
    ["Kacper", "Szymański"],
  ],
  klasy: [
    ["4A", 4, 4.46],
    ["4B", 4, 4.07],
    ["4C", 4, 3.62],
  ],
  "liczba-wypozyczen": [
    ["Anna", "Kowalska", 2],
    ["Piotr", "Nowak", 0],
    ["Zofia", "Żak", 3],
    ["Jan", "Zak", 1],
    ["Katarzyna", "Wiśniewska", 0],
    ["Michał", "Łukasik", 1],
    ["Ola", "Lis", 1],
    ["Tomasz", "Wójcik", 0],
    ["Ewa", "Kamińska", 0],
    ["Adam", "Lewandowski", 0],
    ["Julia", "Zielińska", 1],
    ["Kacper", "Szymański", 0],
  ],
  "co-najmniej-dwie": [
    ["Zofia", "Żak", 3],
    ["Anna", "Kowalska", 2],
  ],
  najpopularniejsza: [["Lalka", 3]],
  miesiac: [[9, 4]],
  "powyzej-sredniej": [
    ["Anna", "Kowalska"],
    ["Zofia", "Żak"],
    ["Ola", "Lis"],
    ["Ewa", "Kamińska"],
    ["Julia", "Zielińska"],
  ],
  "najlepsi-w-klasach": [
    ["4A", "Zofia", "Żak", 5.1],
    ["4C", "Ewa", "Kamińska", 4.75],
    ["4B", "Julia", "Zielińska", 5],
  ],
};

describe("model solutions", () => {
  it("has an expected answer for every task and unique ids", () => {
    expect(TASKS.map((task) => task.id)).toEqual(Object.keys(ANSWERS));
  });

  it.each(TASKS)("$id gives the right rows without pitfalls", ({ solution, id }) => {
    const run = runQuery(solution, sampleDatabase);
    expect(run.pitfalls).toEqual([]);
    expect(toArray(run.result.rows)).toEqual(ANSWERS[id]);
  });
});

describe("check", () => {
  it.each([
    ["spoza-krakowa", "SELECT imie, nazwisko FROM uczniowie WHERE miasto <> 'Kraków'"],
    [
      "dwie-klasy",
      "SELECT imie, nazwisko, srednia FROM uczniowie " +
        "WHERE klasa = '4A' OR klasa = '4B' AND srednia >= 4.4",
    ],
    ["podium", "SELECT imie, nazwisko, srednia FROM uczniowie ORDER BY srednia DESC LIMIT 3"],
    [
      "lalka-solaris",
      "SELECT imie, nazwisko FROM uczniowie u JOIN wypozyczenia w ON u.id = w.id_ucznia " +
        "WHERE tytul IN ('Lalka', 'Solaris')",
    ],
    [
      "bez-wypozyczen",
      "SELECT imie, nazwisko FROM uczniowie WHERE id NOT IN (SELECT id_ucznia FROM wypozyczenia)",
    ],
    [
      "liczba-wypozyczen",
      "SELECT imie, nazwisko, COUNT(*) FROM uczniowie u " +
        "LEFT JOIN wypozyczenia w ON u.id = w.id_ucznia GROUP BY u.id",
    ],
    ["klasy", "SELECT klasa, COUNT(srednia), ROUND(AVG(srednia), 2) FROM uczniowie GROUP BY klasa"],
  ])("rejects a typical mistake in %s", (id, sql) => {
    expect(judge(id, sql).kind).toBe("rows");
  });

  it("lists the missing and the extra rows, counting repetitions", () => {
    const verdict = judge(
      "lalka-solaris",
      "SELECT imie, nazwisko FROM uczniowie u JOIN wypozyczenia w ON u.id = w.id_ucznia " +
        "WHERE tytul IN ('Lalka', 'Solaris') AND u.id <> 6",
    );
    expect(verdict).toEqual({
      kind: "rows",
      missing: [["Michał", "Łukasik"]],
      extra: [
        ["Anna", "Kowalska"],
        ["Zofia", "Żak"],
      ],
    });
  });

  it("accepts other column names, other case and columns in another order", () => {
    expect(
      judge(
        "klasa-rocznik",
        "SELECT UPPER(nazwisko) AS n, imie FROM uczniowie " +
          "WHERE klasa = '4a' AND data_urodzenia >= '2008-01-01'",
      ),
    ).toEqual({ kind: "correct", columnsMoved: true });
  });

  it("tells apart names that differ by accents only", () => {
    const surname = (id: number) => result(`SELECT nazwisko FROM uczniowie WHERE id = ${id}`);
    const verdict = check(surname(4), surname(3), false);
    expect(verdict.kind).toBe("rows");
  });

  it("requires the order only when the task asks for it", () => {
    const reversed = "SELECT DISTINCT miasto FROM uczniowie WHERE miasto IS NOT NULL";
    expect(judge("miasta", `${reversed} ORDER BY miasto DESC`)).toEqual({ kind: "order" });
    const sorted =
      "SELECT imie, nazwisko, tytul FROM uczniowie u JOIN wypozyczenia w ON u.id = w.id_ucznia " +
      "WHERE data_zwrotu IS NULL ORDER BY nazwisko DESC";
    expect(judge("nieoddane", sorted)).toEqual({ kind: "correct", columnsMoved: false });
  });

  it("reports a wrong number of columns", () => {
    expect(judge("najpopularniejsza", "SELECT tytul FROM wypozyczenia")).toEqual({
      kind: "columns",
      given: 1,
      expected: 2,
    });
  });
});
