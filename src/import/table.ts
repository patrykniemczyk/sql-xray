import type { ColumnType, Table, Value } from "../engine/types";
import type { TextRecord } from "./records";
import { convert, inferType, isMissing } from "./values";

export interface ColumnChoice {
  name?: string;
  type?: ColumnType;
}

export interface TableOptions {
  name: string;
  hasHeader: boolean;
  /** User corrections, by column index. */
  columns: ColumnChoice[];
}

export interface ImportedTable {
  table: Table;
  /** Problems that make the table unusable until a setting is changed. */
  errors: string[];
  warnings: string[];
}

/** A first row without numbers or dates looks like column names. */
export function looksLikeHeader(records: TextRecord[]): boolean {
  return (records[0]?.fields ?? []).every((field) => {
    const type = inferType("", [field]);
    return type === "text";
  });
}

export function tableName(fileName: string): string {
  return fileName.replace(/\.[^.]*$/, "").trim() || "tabela";
}

function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name, index) => {
    const base = name.trim() || `kolumna${index + 1}`;
    let candidate = base;
    for (let suffix = 2; used.has(candidate.toLowerCase()); suffix++) {
      candidate = `${base}_${suffix}`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

const listLines = (lines: number[]) =>
  lines.slice(0, 5).join(", ") + (lines.length > 5 ? ` i ${lines.length - 5} innych` : "");

export function buildTable(records: TextRecord[], options: TableOptions): ImportedTable {
  const header = options.hasHeader ? (records[0]?.fields ?? []) : [];
  const body = options.hasHeader ? records.slice(1) : records;
  const width = options.hasHeader
    ? header.length
    : body.reduce((widest, record) => Math.max(widest, record.fields.length), 0);

  const names = uniqueNames(
    Array.from({ length: width }, (_, i) => options.columns[i]?.name ?? header[i] ?? ""),
  );
  const errors: string[] = [];
  const warnings: string[] = [];

  const columns = names.map((name, index) => {
    const type =
      options.columns[index]?.type ??
      inferType(
        name,
        body.map((record) => record.fields[index] ?? ""),
      );
    return { name, type };
  });

  const mismatches = columns.map(() => [] as { line: number; text: string }[]);
  const rows = body.map((record) =>
    columns.map((column, index): Value => {
      const text = record.fields[index] ?? "";
      if (isMissing(column.type === "text" ? text : text.trim())) return null;
      const value = convert(text, column.type);
      if (value !== undefined) return value;
      mismatches[index]?.push({ line: record.line, text });
      return null;
    }),
  );

  mismatches.forEach((failed, index) => {
    const column = columns[index];
    const [first] = failed;
    if (!column || !first) return;
    errors.push(
      `Kolumna „${column.name}” nie pasuje do typu ${column.type}: np. „${first.text}” ` +
        `(wiersze pliku: ${listLines(failed.map((item) => item.line))}). Wybierz inny typ.`,
    );
  });

  const short = body.filter((record) => record.fields.length < width).map((record) => record.line);
  if (short.length > 0) {
    warnings.push(`Za mało pól (braki to NULL) w wierszach pliku: ${listLines(short)}.`);
  }
  const long = body
    .filter((record) => record.fields.slice(width).some((field) => field.trim() !== ""))
    .map((record) => record.line);
  if (long.length > 0) {
    warnings.push(`Nadmiarowe pola zostaną pominięte w wierszach pliku: ${listLines(long)}.`);
  }

  const name = options.name.trim();
  if (!name) errors.push("Podaj nazwę tabeli.");
  if (width === 0) errors.push("Plik nie zawiera danych.");

  return { table: { name, columns, rows }, errors, warnings };
}
