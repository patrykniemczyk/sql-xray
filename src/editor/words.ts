import { FUNCTIONS } from "../engine/functions";
import { RESERVED } from "../engine/parser";

/** What the editor suggests; only what the engine can run. */
export const KEYWORDS = [
  "WITH",
  "SELECT",
  "DISTINCT",
  "FROM",
  "WHERE",
  "GROUP BY",
  "HAVING",
  "ORDER BY",
  "LIMIT",
  "OFFSET",
  "JOIN",
  "INNER JOIN",
  "LEFT JOIN",
  "RIGHT JOIN",
  "CROSS JOIN",
  "ON",
  "AS",
  "AND",
  "OR",
  "XOR",
  "NOT",
  "IN",
  "NOT IN",
  "EXISTS",
  "NOT EXISTS",
  "BETWEEN",
  "LIKE",
  "IS NULL",
  "IS NOT NULL",
  "NULL",
  "TRUE",
  "FALSE",
  "ASC",
  "DESC",
  "DIV",
  "MOD",
];

export const FUNCTION_NAMES = ["COUNT", "SUM", "AVG", "MIN", "MAX", ...Object.keys(FUNCTIONS)];

/** Every single word that is written in capitals wherever it stands. */
export const KEYWORD_WORDS: ReadonlySet<string> = new Set([
  ...RESERVED,
  ...KEYWORDS.flatMap((keyword) => keyword.split(" ")),
]);
