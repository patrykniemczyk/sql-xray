export type Value = number | string | null;

/** SQL three-valued logic; `null` is UNKNOWN. */
export type Truth = boolean | null;

export type ColumnType = "int" | "decimal" | "text" | "date";

export interface Column {
  name: string;
  type: ColumnType;
}

/** Dates are stored as `YYYY-MM-DD` strings. */
export interface Table {
  name: string;
  columns: Column[];
  rows: Value[][];
}

export type Database = Table[];

export interface Span {
  start: number;
  end: number;
}

export class SqlError extends Error {
  readonly span: Span;

  constructor(message: string, span: Span) {
    super(message);
    this.name = "SqlError";
    this.span = span;
  }
}
