import type { List } from "./list";
import type { Pitfall } from "./pitfalls";
import type { Truth, Value } from "./types";

export interface FromStage {
  kind: "from";
  tables: { name: string; alias: string | null; columns: string[]; rows: List<Value[]> }[];
}

export interface JoinSide {
  /** Names of the tables this side consists of. */
  label: string;
  columns: string[];
  total: number;
  /** Numbers of rows with no partner, one partner and several partners. */
  none: number;
  one: number;
  many: number;
  /** Whether rows without a partner stay in the result, filled with NULLs. */
  preserved: boolean;
  unmatched: List<Value[]>;
  multiplied: List<{ values: Value[]; partners: number }>;
}

export interface JoinStage {
  kind: "join";
  title: string;
  condition: string | null;
  columns: string[];
  total: number;
  /** All result rows, or only the first ones when `partial`. */
  rows: List<{ values: Value[]; extended: boolean }>;
  partial: boolean;
  left: JoinSide;
  right: JoinSide;
}

export interface FilterRow {
  values: Value[];
  verdict: Truth;
  atoms: Truth[];
  /** The rows of a group judged by HAVING. */
  members?: List<Value[]>;
}

/** WHERE judges rows; HAVING judges groups. */
export interface FilterStage {
  kind: "where" | "having";
  condition: string;
  /** Condition with explicit parentheses, present when AND and OR are mixed. */
  grouping: string | null;
  /** Parts of the condition that are not joined by AND, OR, XOR or NOT. */
  atoms: string[];
  columns: string[];
  total: number;
  kept: number;
  /** Not counted when there are too many rows to check all of them. */
  unknown: number | null;
  /** Every row in order; `null` when there are too many rows. */
  allRows: List<FilterRow> | null;
  keptRows: List<FilterRow>;
  /** All rejected rows, or only the first ones when there are too many. */
  rejectedRows: List<FilterRow>;
  memberColumns?: string[];
}

export interface GroupStage {
  kind: "group";
  /** The GROUP BY expressions; empty when all rows form one group. */
  by: string[];
  /** The GROUP BY expressions, the group size and the values of the aggregates. */
  columns: string[];
  memberColumns: string[];
  groups: List<{ values: Value[]; members: List<Value[]> }>;
}

export interface SelectStage {
  kind: "select";
  columns: string[];
  rows: List<Value[]>;
}

export interface DistinctStage {
  kind: "distinct";
  columns: string[];
  /** Number of rows before duplicates were removed. */
  total: number;
  memberColumns: string[];
  rows: List<{ values: Value[]; members: List<Value[]> }>;
}

export interface OrderStage {
  kind: "order";
  /** `column` is the position of the key in `columns`. */
  keys: { column: number; descending: boolean; text: string }[];
  /** The SELECT columns followed by the sort keys that SELECT does not show. */
  columns: string[];
  /** Number of SELECT columns. */
  width: number;
  rows: List<Value[]>;
}

export interface LimitStage {
  kind: "limit";
  offset: number;
  count: number;
  /** The same columns as in ORDER BY. */
  columns: string[];
  total: number;
  kept: number;
  /** Every row before the cut; `tied` marks a tie that the cut goes through. */
  rows: List<{ values: Value[]; kept: boolean; tied: boolean }>;
}

export interface QueryResult {
  from: FromStage;
  joins: JoinStage[];
  where: FilterStage | null;
  group: GroupStage | null;
  having: FilterStage | null;
  select: SelectStage;
  distinct: DistinctStage | null;
  order: OrderStage | null;
  limit: LimitStage | null;
  /** The answer to the query, after all stages. */
  result: { columns: string[]; rows: List<Value[]> };
  pitfalls: Pitfall[];
}
