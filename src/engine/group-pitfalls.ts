import type { Expression } from "./ast";
import { quoteName } from "./parser";
import type { Pitfall } from "./pitfalls";
import type { Relation, Source } from "./relation";
import { textOf } from "./scope";
import type { Span, Value } from "./types";

const show = (value: Value) => (value === null ? "NULL" : `„${value}”`);

/** A column whose name suggests that it identifies a record, with no value repeated. */
function idColumn({ columns, rows }: Source): number {
  return columns.findIndex(
    ({ name }, column) =>
      /^id/i.test(name) &&
      rows.every((row) => row[column] !== null) &&
      new Set(rows.map((row) => row[column])).size === rows.length,
  );
}

/** An expression shown or tested for a group although its rows do not agree on it. */
export interface Difference {
  text: string;
  span: Span;
  values: [Value, Value];
  /** Values of the GROUP BY expressions of the group. */
  keys: Value[];
}

export function ungroupedColumns(differences: Difference[], by: string[]): Pitfall[] {
  const [first] = differences;
  if (!first) return [];

  const names = differences.map((difference) => `„${difference.text}”`).join(", ");
  const subject =
    differences.length === 1
      ? `${names} nie jest objęte GROUP BY ani funkcją agregującą`
      : `${names} nie są objęte GROUP BY ani funkcją agregującą`;
  const group =
    by.length === 0
      ? "bez GROUP BY wszystkie wiersze to jedna grupa, a w niej"
      : `w grupie ${by.map((name, index) => `${name} = ${show(first.keys[index] ?? null)}`).join(", ")}`;
  const [a, b] = first.values;
  return [
    {
      code: "ungrouped-column",
      message:
        `${subject}, choć ${group} „${first.text}” ma różne wartości, np. ${show(a)} i ${show(b)}. ` +
        "MySQL/MariaDB bierze wartość z pierwszego wiersza grupy, więc wynik jest przypadkowy.",
      span: first.span,
    },
  ];
}

/** COUNT(*) counts the rows an outer join filled with NULLs as if they were matches. */
export function countOfExtendedRows(
  sources: Source[],
  relation: Relation,
  positions: number[],
  span: Span,
): Pitfall[] {
  const width = relation.end - relation.first;
  let missing = -1;
  let complete = false;
  for (const position of positions) {
    const part = relation.tuples.subarray(position * width, (position + 1) * width).indexOf(-1);
    if (part < 0) complete = true;
    else missing = part;
    if (complete && missing >= 0) break;
  }
  // When every row is filled in, the query asks about rows without a match on purpose.
  const table = sources[missing];
  if (!complete || !table) return [];

  const column = table.columns[Math.max(0, idColumn(table))]?.name;
  return [
    {
      code: "count-star-outer-join",
      message:
        "COUNT(*) liczy wszystkie wiersze, także uzupełnione NULL przez złączenie zewnętrzne, " +
        `więc brak pary w tabeli „${table.qualifier}” jest liczony jako 1, a nie 0. Aby liczyć ` +
        `tylko dopasowania, użyj COUNT(${table.qualifier}.${column}).`,
      span,
    },
  ];
}

/** Column names that describe a record without identifying it. */
const NAME_LIKE = /imi[eę]|nazwisk|nazw|name|tytu/i;

export interface GroupedColumn {
  table: number;
  column: number;
  text: string;
  span: Span;
}

/** Grouping joined rows by a name puts different records with the same name together. */
export function groupedByName(
  sources: Source[],
  relation: Relation,
  groups: { members: number[] }[],
  grouped: GroupedColumn[],
): Pitfall[] {
  // Counting how often a name occurs in one table is a normal thing to do.
  if (sources.length < 2) return [];
  const width = relation.end - relation.first;

  for (const { table, column, text, span } of grouped) {
    const source = sources[table];
    if (!source || !NAME_LIKE.test(source.columns[column]?.name ?? "")) continue;
    const id = idColumn(source);
    if (id < 0 || grouped.some((other) => other.table === table && other.column === id)) continue;

    for (const { members } of groups) {
      let first = -1;
      for (const position of members) {
        const row = relation.tuples[position * width + table - relation.first] ?? -1;
        if (row < 0 || row === first) continue;
        if (first < 0) {
          first = row;
          continue;
        }
        const key = source.columns[id]?.name;
        const value = show(source.rows[first]?.[column] ?? null);
        return [
          {
            code: "grouped-by-name",
            message:
              `Grupowanie po „${text}” łączy różne rekordy z tabeli „${source.name}”: np. ` +
              `w grupie ${value} są ${key} = ${source.rows[first]?.[id]} i ` +
              `${key} = ${source.rows[row]?.[id]}. Jeśli liczysz coś osobno dla każdego ` +
              `rekordu, grupuj po kluczu ${source.qualifier}.${key}.`,
            span,
          },
        ];
      }
    }
  }
  return [];
}

/** A ranking that the rows without a value take part in, as one group. */
export function nullGroupRanked(
  sql: string,
  ranked: { keys: Value[]; members: number[] }[],
  keys: { expression: Expression; span: Span }[],
): Pitfall[] {
  for (const group of ranked) {
    const at = group.keys.indexOf(null);
    const key = keys[at];
    if (!key) continue;
    const { expression } = key;
    const text =
      expression.kind === "column"
        ? [expression.table, expression.name]
            .flatMap((part) => part ?? [])
            .map(quoteName)
            .join(".")
        : textOf(sql, expression);
    return [
      {
        code: "null-group-ranked",
        message:
          `Do wyniku trafiła grupa, w której ${text} to NULL (wierszy w grupie: ` +
          `${group.members.length}). To wiersze bez tej wartości zebrane razem. Jeśli polecenie ` +
          `ich nie dotyczy, odrzuć je przed grupowaniem: WHERE ${text} IS NOT NULL.`,
        span: key.span,
      },
    ];
  }
  return [];
}
