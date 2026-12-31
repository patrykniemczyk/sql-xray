import { fold } from "../engine/collation";
import { quoteName } from "../engine/parser";
import type { Database } from "../engine/types";
import { type Named, readWith } from "./commonTables";
import { nameOf, outline, same } from "./outline";
import { isQuoted, scan } from "./scan";
import { FUNCTION_NAMES, KEYWORD_WORDS, KEYWORDS } from "./words";

export interface Suggestion {
  label: string;
  kind: "column" | "alias" | "table" | "function" | "keyword";
  /** What is written into the query. */
  insert: string;
  /** The table of a column, or what an alias stands for. */
  detail?: string;
}

export interface Suggestions {
  /** Where the word being replaced starts. */
  from: number;
  options: Suggestion[];
}

function columnsOf(table: Named): Suggestion[] {
  return table.columns.map(({ name }) => ({
    label: name,
    kind: "column",
    insert: quoteName(name),
    detail: table.name,
  }));
}

const tableSuggestion = ({ name }: Named): Suggestion => ({
  label: name,
  kind: "table",
  insert: quoteName(name),
  detail: "tabela",
});

/**
 * What can be written at the position. `explicit` means that the user asked for suggestions,
 * so they may appear before anything has been typed.
 */
export function suggest(
  sql: string,
  position: number,
  database: Database,
  explicit = false,
): Suggestions | null {
  const tokens = scan(sql);
  if (isQuoted(tokens, position)) return null;

  const code = tokens.filter((token) => token.kind !== "comment");
  const typed = code.find((token) => token.start < position && position <= token.end);
  if (typed?.kind === "number") return null;
  const from = typed?.kind === "word" ? typed.start : position;
  const prefix = sql.slice(from, position);

  const before = code.filter((token) => token.end <= from);
  const previous = before.at(-1)?.text.toUpperCase() ?? "";
  if (previous === "AS") return null;

  // The word under the cursor is not yet a table or an alias.
  const others = code.filter((token) => token !== typed);
  const { query, available, naming } = readWith(others, from, database);
  if (naming) return null;
  const { tables, columnAliases, clause } = outline(query, from);
  const find = (name: string) => available.find((table) => same(table.name, name));

  const offer = (options: Suggestion[]): Suggestions | null => {
    const start = fold(prefix);
    const matching = options.filter((option) => fold(option.label).startsWith(start));
    // Enter must end the line after a complete word, not replace it with a longer one.
    const complete =
      !explicit &&
      prefix !== "" &&
      (KEYWORD_WORDS.has(prefix.toUpperCase()) ||
        options.some((option) => same(option.label, prefix)));
    return complete || matching.length === 0 ? null : { from, options: matching };
  };

  if (previous === ".") {
    const qualifier = nameOf(before.at(-2));
    if (qualifier === null) return null;
    const named =
      tables.find((entry) => entry.alias !== null && same(entry.alias, qualifier))?.table ??
      qualifier;
    const table = find(named);
    return table ? offer(columnsOf(table)) : null;
  }

  if (clause === "FROM" && ["FROM", "JOIN", ","].includes(previous)) {
    return offer(available.map(tableSuggestion));
  }
  if (prefix === "" && !explicit) return null;

  // A single letter is more often a short alias than the start of a keyword.
  const keywords: Suggestion[] =
    explicit || prefix.length > 1
      ? KEYWORDS.map((keyword) => ({ label: keyword, kind: "keyword", insert: keyword }))
      : [];
  if (clause === "FROM") return offer(keywords);

  const used = available.filter((table) =>
    tables.some((entry) => entry.table !== null && same(entry.table, table.name)),
  );
  const columns = used.flatMap(columnsOf);
  const aliases: Suggestion[] = [
    ...tables.flatMap(({ table, alias }): Suggestion[] =>
      alias
        ? [
            {
              label: alias,
              kind: "alias",
              insert: quoteName(alias),
              detail: table ?? "podzapytanie",
            },
          ]
        : [],
    ),
    ...(["GROUP", "HAVING", "ORDER"].includes(clause) ? columnAliases : []).map(
      (alias): Suggestion => ({ label: alias, kind: "alias", insert: quoteName(alias) }),
    ),
  ];
  const functions: Suggestion[] = FUNCTION_NAMES.map((name) => ({
    label: name,
    kind: "function",
    insert: name,
    detail: "funkcja",
  }));

  return offer([
    // The same column of two joined tables is listed once for each.
    ...columns,
    ...aliases,
    ...used.map(tableSuggestion),
    ...functions,
    ...keywords,
  ]);
}
