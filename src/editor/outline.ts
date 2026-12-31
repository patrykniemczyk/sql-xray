import { fold } from "../engine/collation";
import { RESERVED } from "../engine/parser";
import type { Scanned } from "./scan";

interface TableName {
  /** Null for the result of a subquery. */
  table: string | null;
  alias: string | null;
}

const CLAUSES = new Set(["SELECT", "FROM", "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "ON"]);

export const same = (left: string, right: string) => fold(left) === fold(right);

export function nameOf(token: Scanned | undefined): string | null {
  if (token?.kind === "identifier") return token.text.replace(/^`|`$/g, "").replaceAll("``", "`");
  return token?.kind === "word" && !RESERVED.has(token.text.toUpperCase()) ? token.text : null;
}

/** Reads the tables and aliases of a query, and the clause in which the given position is. */
export function outline(tokens: Scanned[], position: number) {
  const tables: TableName[] = [];
  const columnAliases: string[] = [];
  // One entry for every open parenthesis, so that a subquery does not change the outer clause.
  const clauses = [""];
  let clause = "";

  tokens.forEach((token, index) => {
    const word = token.text.toUpperCase();
    const top = clauses.length - 1;
    const current = clauses[top] as string;

    if (word === "(") clauses.push(current);
    else if (word === ")") {
      if (top > 0) clauses.pop();
      if (clauses.at(-1) === "FROM") {
        const alias = nameOf(
          tokens[index + (tokens[index + 1]?.text.toUpperCase() === "AS" ? 2 : 1)],
        );
        if (alias) tables.push({ table: null, alias });
      }
    } else if (token.kind === "word" && word === "JOIN") clauses[top] = "FROM";
    else if (token.kind === "word" && CLAUSES.has(word)) clauses[top] = word;
    else if (word === "AS" && current === "SELECT") {
      const alias = nameOf(tokens[index + 1]);
      if (alias) columnAliases.push(alias);
    }

    const next = clauses.at(-1) as string;
    if (next === "FROM" && (word === "FROM" || word === "JOIN" || word === ",")) {
      const table = nameOf(tokens[index + 1]);
      if (table) {
        const skip = tokens[index + 2]?.text.toUpperCase() === "AS" ? 3 : 2;
        tables.push({ table, alias: nameOf(tokens[index + skip]) });
      }
    }
    if (token.end <= position) clause = next;
  });
  return { tables, columnAliases, clause };
}
