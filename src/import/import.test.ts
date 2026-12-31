import { describe, expect, test } from "vitest";
import { runQuery } from "../engine/execute";
import { toArray } from "../engine/list";
import { decode, detectEncoding } from "./decode";
import { detectSeparator, splitRecords } from "./records";
import { buildTable, looksLikeHeader, tableName } from "./table";
import { convert, inferType } from "./values";

function load(bytes: Uint8Array, name = "t") {
  const text = decode(bytes, detectEncoding(bytes));
  const records = splitRecords(text, detectSeparator(text));
  return buildTable(records, { name, hasHeader: looksLikeHeader(records), columns: [] });
}

const utf8 = (text: string) => new TextEncoder().encode(text);

const ROWS = [
  ["id", "nazwisko", "data", "cena", "pesel"],
  ["1", "Żółć", "2007-03-14", "4,50", "07231412345"],
  ["2", "Śliwa", "2008-01-02", "12", "99010112345"],
];

const EXPECTED = {
  columns: [
    { name: "id", type: "int" },
    { name: "nazwisko", type: "text" },
    { name: "data", type: "date" },
    { name: "cena", type: "decimal" },
    { name: "pesel", type: "text" },
  ],
  rows: [
    [1, "Żółć", "2007-03-14", 4.5, "07231412345"],
    [2, "Śliwa", "2008-01-02", 12, "99010112345"],
  ],
};

const join = (separator: string, newline: string) =>
  ROWS.map((row) =>
    row.map((field) => (field.includes(separator) ? `"${field}"` : field)).join(separator),
  ).join(newline) + newline;

// Windows-1250 codes of the Polish letters used above.
const CP1250: Record<string, number> = { Ż: 0xaf, ó: 0xf3, ł: 0xb3, ć: 0xe6, Ś: 0x8c };

const encoders: Record<string, (text: string) => Uint8Array> = {
  "UTF-8": utf8,
  "UTF-8 with BOM": (text) => utf8(`﻿${text}`),
  "Windows-1250": (text) =>
    Uint8Array.from([...text], (character) => CP1250[character] ?? character.charCodeAt(0)),
  "UTF-16 LE": (text) =>
    Uint8Array.from(
      [...`﻿${text}`].flatMap((character) => {
        const code = character.charCodeAt(0);
        return [code & 0xff, code >> 8];
      }),
    ),
};

describe("file variants", () => {
  for (const [encoding, encode] of Object.entries(encoders)) {
    for (const separator of ["\t", ";", ",", "|"]) {
      for (const newline of ["\n", "\r\n", "\r"]) {
        const label = `${encoding}, ${JSON.stringify(separator)}, ${JSON.stringify(newline)}`;
        test(label, () => {
          const result = load(encode(join(separator, newline)));

          expect(result.errors).toEqual([]);
          expect(result.warnings).toEqual([]);
          expect(result.table).toEqual({ name: "t", ...EXPECTED });
        });
      }
    }
  }
});

describe("records", () => {
  test("reads quoted fields and leaves other quotes alone", () => {
    const records = splitRecords('a;"b;c";"d ""e""";"Lalka" i inne;"f\ng"\nh', ";");

    expect(records.map((record) => record.fields)).toEqual([
      ["a", "b;c", 'd "e"', '"Lalka" i inne', "f\ng"],
      ["h"],
    ]);
    expect(records[1]?.line).toBe(3);
  });

  test("keeps empty fields and skips blank lines", () => {
    expect(splitRecords("a\t\tb\t\n\n \nc", "\t").map((record) => record.fields)).toEqual([
      ["a", "", "b", ""],
      ["c"],
    ]);
    expect(splitRecords("a;", ";")[0]?.fields).toEqual(["a", ""]);
  });
});

describe("values", () => {
  test.each([
    ["14.03.2007", "2007-03-14"],
    ["14-3-2007", "2007-03-14"],
    ["14/03/2007", "2007-03-14"],
    ["2007.03.14", "2007-03-14"],
    ["2007-03-14 00:00:00", "2007-03-14"],
  ])("reads the date %s", (text, expected) => {
    expect(convert(text, "date")).toBe(expected);
  });

  test.each<[string[], string]>([
    [["1", "-2", ""], "int"],
    [["1", "2,5"], "decimal"],
    [["1.5", "NULL"], "decimal"],
    [["007", "12"], "text"],
    [["0", "0,5"], "decimal"],
    [["1234567890123456"], "text"],
    [["31.02.2007"], "text"],
    [["2007-03-14", "brak"], "text"],
    [["", ""], "text"],
  ])("infers the type of %j", (values, type) => {
    expect(inferType("x", values)).toBe(type);
  });
});

describe("tables", () => {
  test("turns empty fields into NULL", () => {
    const result = load(utf8("a;b\n1;\n;x\n"));

    expect(result.table.rows).toEqual([
      [1, null],
      [null, "x"],
    ]);
  });

  test("refuses a type that would lose data", () => {
    const records = splitRecords("a\n1\ndwa\n", ";");
    const result = buildTable(records, {
      name: "t",
      hasHeader: true,
      columns: [{ type: "int" }],
    });

    expect(result.errors[0]).toContain("wiersze pliku: 3");
  });

  test("warns about rows of a different width", () => {
    const result = load(utf8("a;b\n1;2\n3\n4;5;6\n7;8\n9;10\n"));

    expect(result.warnings).toEqual([
      expect.stringContaining("wierszach pliku: 3"),
      expect.stringContaining("wierszach pliku: 4"),
    ]);
  });

  test("names columns of a file without a header", () => {
    const result = load(utf8("1;Anna\n2;Ola\n"));

    expect(result.table.columns.map((column) => column.name)).toEqual(["kolumna1", "kolumna2"]);
    expect(result.table.rows).toHaveLength(2);
  });

  test("makes column names unique", () => {
    const result = load(utf8("id;ID;\n1;2;3\n"));

    expect(result.table.columns.map((column) => column.name)).toEqual(["id", "ID_2", "kolumna3"]);
  });

  test("names the table after the file and can be queried", () => {
    const { table } = load(utf8("Id_ucznia\tOcena\n1\t4,5\n2\t3\n"), tableName("oceny.txt"));
    const result = runQuery("SELECT id_ucznia FROM Oceny WHERE ocena > 4", [table]);

    expect(toArray(result.select.rows)).toEqual([[1]]);
  });
});
