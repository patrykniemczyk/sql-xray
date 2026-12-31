/** Everything that happens after SELECT: DISTINCT, ORDER BY and LIMIT. */
import { compareValues, valueKey } from "./aggregate";
import { type Expression, type Limit, type Query, substitute } from "./ast";
import type { ColumnResolver } from "./compile";
import { type List, list } from "./list";
import { limitWithoutOrder, type Merged, orderOfMerged, tiesAtLimit } from "./order-pitfalls";
import type { Pitfall } from "./pitfalls";
import { sameName, textOf } from "./scope";
import type { DistinctStage, LimitStage, OrderStage, QueryResult, SelectStage } from "./trace";
import { type Span, SqlError, type Value } from "./types";

export interface Output {
  name: string;
  expression: Expression;
}

export interface SortKey {
  /** Position in a row made of the SELECT columns followed by the extra keys. */
  column: number;
  descending: boolean;
  text: string;
  span: Span;
}

export interface OrderPlan {
  keys: SortKey[];
  /** Sort keys that SELECT does not show. */
  extra: { expression: Expression; text: string }[];
}

/** Finds what every ORDER BY item sorts by: a SELECT column or an expression of its own. */
export function planOrder(
  sql: string,
  { orderBy }: Query,
  outputs: Output[],
  aliases: Map<string, Expression>,
  columnNames: string[],
  resolve: ColumnResolver,
): OrderPlan {
  const identity = (expression: Expression) =>
    expression.kind === "column"
      ? `#${resolve(expression.table, expression.name, expression.span).index}`
      : textOf(sql, expression).toLowerCase();
  const isColumn = (name: string) => columnNames.some((column) => sameName(column, name));
  // Inside an expression a column of a table comes before an alias of the same name.
  const hidden = new Map(
    [...aliases].filter(([name]) => !columnNames.some((c) => sameName(c, name))),
  );

  const extra: OrderPlan["extra"] = [];
  const keys = orderBy.map(({ expression: item, descending }): SortKey => {
    const text = textOf(sql, item);
    const key = (column: number) => ({ column, descending, text, span: item.span });

    if (item.kind === "literal" && Number.isInteger(item.value)) {
      const position = Number(item.value) - 1;
      if (!outputs[position]) {
        throw new SqlError(`W SELECT nie ma kolumny numer ${item.value}.`, item.span);
      }
      return key(position);
    }

    // A bare name means a column of the result before a column of a table.
    if (item.kind === "column" && item.table === null) {
      const named = outputs.flatMap((output, index) =>
        sameName(output.name, item.name) ? [{ output, index }] : [],
      );
      const [match] = named;
      if (match) {
        if (new Set(named.map(({ output }) => identity(output.expression))).size > 1) {
          throw new SqlError(
            `Nazwa „${item.name}” pasuje do kilku kolumn SELECT. Napisz przed nią tabelę.`,
            item.span,
          );
        }
        return key(match.index);
      }
    }

    const expression =
      item.kind === "column" && isColumn(item.name) ? item : substitute(item, hidden);
    const wanted = identity(expression);
    const shown = outputs.findIndex((output) => identity(output.expression) === wanted);
    if (shown >= 0) return key(shown);
    return key(outputs.length + extra.push({ expression, text }) - 1);
  });
  return { keys, extra };
}

interface Entry {
  /** Index of the row of SELECT, the first one when several were merged. */
  row: number;
  /** All rows of SELECT merged into this one by DISTINCT. */
  merged: number[];
}

export interface Finishing {
  query: Query;
  select: SelectStage;
  plan: OrderPlan;
  /** Values of the extra sort keys for a row of SELECT. */
  extraAt(row: number): Value[];
  /** What DISTINCT shows as the rows it merged. */
  sources: { columns: string[]; at(row: number): Value[] };
}

export interface Finished {
  distinct: DistinctStage | null;
  order: OrderStage | null;
  limit: LimitStage | null;
  result: QueryResult["result"];
  /** Indexes of the rows of SELECT that made it into the result. */
  chosen: List<number>;
  pitfalls: Pitfall[];
}

function deduplicate(rows: List<Value[]>): Entry[] {
  const found = new Map<string, Entry>();
  for (let row = 0; row < rows.length; row++) {
    const id = JSON.stringify(rows.at(row).map(valueKey));
    const entry = found.get(id);
    if (entry) entry.merged.push(row);
    else found.set(id, { row, merged: [row] });
  }
  return [...found.values()];
}

export function finishQuery(input: Finishing): Finished {
  const { query, select, plan, extraAt, sources } = input;
  const width = select.columns.length;
  const pitfalls: Pitfall[] = [];

  let entries: Entry[] = query.distinct
    ? deduplicate(select.rows)
    : Array.from({ length: select.rows.length }, (_, row) => ({ row, merged: [row] }));

  let distinct: DistinctStage | null = null;
  if (query.distinct) {
    const unique = entries;
    distinct = {
      kind: "distinct",
      columns: select.columns,
      total: select.rows.length,
      memberColumns: sources.columns,
      rows: list(unique.length, (index) => {
        const { row, merged } = unique[index] as Entry;
        return {
          values: select.rows.at(row),
          members: list(merged.length, (member) => sources.at(merged[member] as number)),
        };
      }),
    };
  }

  const columns = [...select.columns, ...plan.extra.map((key) => key.text)];
  const extended = ({ row }: Entry) =>
    plan.extra.length > 0 ? [...select.rows.at(row), ...extraAt(row)] : select.rows.at(row);
  const sortValues = (entry: Entry) => {
    const values = extended(entry);
    return plan.keys.map((key) => values[key.column] ?? null);
  };

  let order: OrderStage | null = null;
  if (plan.keys.length > 0) {
    const merged: Merged[] = [];
    if (query.distinct) {
      plan.extra.forEach((key, position) => {
        for (const entry of entries) {
          const first = extraAt(entry.row)[position] ?? null;
          const other = entry.merged.find(
            (row) => valueKey(extraAt(row)[position] ?? null) !== valueKey(first),
          );
          if (other === undefined) continue;
          const values: [Value, Value] = [first, extraAt(other)[position] ?? null];
          const { span } = plan.keys.find((k) => k.column === width + position) as SortKey;
          merged.push({ text: key.text, values, span });
          break;
        }
      });
    }
    pitfalls.push(...orderOfMerged(merged));

    const keyed = entries.map((entry) => ({ entry, values: sortValues(entry) }));
    keyed.sort((a, b) => {
      for (const [index, { descending }] of plan.keys.entries()) {
        const result = compareValues(a.values[index] ?? null, b.values[index] ?? null);
        if (result !== 0) return descending ? -result : result;
      }
      return 0;
    });
    entries = keyed.map(({ entry }) => entry);

    const sorted = entries;
    order = {
      kind: "order",
      keys: plan.keys.map(({ column, descending, text }) => ({ column, descending, text })),
      columns,
      width,
      rows: list(sorted.length, (index) => extended(sorted[index] as Entry)),
    };
  }

  let limit: LimitStage | null = null;
  const all = entries;
  let first = 0;
  let count = all.length;
  if (query.limit) {
    const window: Limit = query.limit;
    first = Math.min(window.offset, all.length);
    count = Math.min(window.count, all.length - first);

    const ties = tiesAtLimit(
      {
        length: all.length,
        keys: plan.keys,
        sortValues: (index) => sortValues(all[index] as Entry),
        output: (index) => select.rows.at((all[index] as Entry).row),
      },
      first,
      count,
      window.span,
    );
    pitfalls.push(...ties.pitfalls);
    if (plan.keys.length === 0) {
      pitfalls.push(...limitWithoutOrder(all.length - count, window.span));
    }

    limit = {
      kind: "limit",
      offset: window.offset,
      count: window.count,
      columns,
      total: all.length,
      kept: count,
      rows: list(all.length, (index) => ({
        values: extended(all[index] as Entry),
        kept: index >= first && index < first + count,
        tied: ties.tied(index),
      })),
    };
  }

  return {
    distinct,
    order,
    limit,
    result: {
      columns: select.columns,
      types: select.types,
      rows: list(count, (index) => select.rows.at((all[first + index] as Entry).row)),
    },
    chosen: list(count, (index) => (all[first + index] as Entry).row),
    pitfalls,
  };
}
