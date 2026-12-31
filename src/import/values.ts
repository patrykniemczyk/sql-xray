import { normalizeDate } from "../engine/dates";
import type { ColumnType, Value } from "../engine/types";

const INTEGER = /^-?\d+$/;
const DECIMAL = /^-?\d+([.,]\d+)?$/;
const YEAR_FIRST = /^(\d{4})([-./])(\d{1,2})\2(\d{1,2})(?: 0?0:00(?::00)?)?$/;
// Polish files write the day before the month.
const DAY_FIRST = /^(\d{1,2})([-./])(\d{1,2})\2(\d{4})(?: 0?0:00(?::00)?)?$/;

export function isMissing(text: string): boolean {
  return text === "" || text === "NULL" || text === "\\N";
}

function readDate(text: string): string | null {
  const yearFirst = YEAR_FIRST.exec(text);
  if (yearFirst) return normalizeDate(`${yearFirst[1]}-${yearFirst[3]}-${yearFirst[4]}`);
  const dayFirst = DAY_FIRST.exec(text);
  if (dayFirst) return normalizeDate(`${dayFirst[4]}-${dayFirst[3]}-${dayFirst[1]}`);
  return null;
}

/** Converts a non-empty field, returning `undefined` when it does not fit the type. */
export function convert(text: string, type: ColumnType): Value | undefined {
  if (type === "text") return text;
  const trimmed = text.trim();
  if (type === "date") return readDate(trimmed) ?? undefined;
  if (!(type === "int" ? INTEGER : DECIMAL).test(trimmed)) return undefined;
  return Number(trimmed.replace(",", "."));
}

/** Numbers with a leading zero or too many digits are identifiers and would be damaged. */
const isIdentifier = (text: string) => /^-?0\d/.test(text) || text.replace(/\D/g, "").length > 15;

export function inferType(name: string, fields: string[]): ColumnType {
  const values = fields.map((field) => field.trim()).filter((field) => !isMissing(field));
  if (values.length === 0 || name.trim().toLowerCase() === "pesel") return "text";
  const all = (type: ColumnType) => values.every((value) => convert(value, type) !== undefined);
  if (!values.some(isIdentifier)) {
    if (all("int")) return "int";
    if (all("decimal")) return "decimal";
  }
  return all("date") ? "date" : "text";
}
