import { nameOf, outline, same } from "./outline";
import type { Scanned } from "./scan";

/** As much of a table as suggestions need. */
export interface Named {
  name: string;
  columns: { name: string }[];
}

const is = (token: Scanned | undefined, word: string) => token?.text.toUpperCase() === word;

/** The index of the parenthesis closing the one at `open`, or the end of an unfinished query. */
function closing(tokens: Scanned[], open: number): number {
  let depth = 0;
  for (let i = open; i < tokens.length; i++) {
    if (tokens[i]?.text === "(") depth++;
    else if (tokens[i]?.text === ")" && --depth === 0) return i;
  }
  return tokens.length;
}

/** The names of the columns that a query returns, as far as they can be told without running it. */
function selected(body: Scanned[], available: Named[]): { name: string }[] {
  const items: Scanned[][] = [[]];
  let depth = 0;
  for (const token of body.slice(is(body[1], "DISTINCT") ? 2 : 1)) {
    if (depth === 0 && is(token, "FROM")) break;
    if (token.text === "(") depth++;
    if (token.text === ")") depth--;
    if (depth === 0 && token.text === ",") items.push([]);
    else items.at(-1)?.push(token);
  }

  return items.flatMap((item) => {
    const last = item.at(-1);
    const previous = item.at(-2);
    if (last?.text === "*" && (!previous || previous.text === ".")) {
      const qualifier = nameOf(item.at(-3));
      const sources = outline(body, 0).tables.filter(
        ({ table, alias }) => !qualifier || same(alias ?? table ?? "", qualifier),
      );
      return sources.flatMap(
        ({ table }) => available.find(({ name }) => same(name, table ?? ""))?.columns ?? [],
      );
    }
    // A column, a column of a table, or a name given with or without AS.
    const named =
      !previous ||
      previous.text === "." ||
      previous.text === ")" ||
      is(previous, "AS") ||
      ["word", "identifier", "number", "string"].includes(previous.kind);
    const name = last?.kind === "string" ? last.text.slice(1, -1) : nameOf(last);
    return named && name ? [{ name }] : [];
  });
}

/**
 * Splits a statement at its WITH part: returns the query in which the position is, the tables that
 * query can read, and whether a new name is being written there.
 */
export function readWith(
  tokens: Scanned[],
  position: number,
  database: Named[],
): { query: Scanned[]; available: Named[]; naming: boolean } {
  if (!is(tokens[0], "WITH")) return { query: tokens, available: database, naming: false };

  let available = database;
  let index = 1;
  while (index < tokens.length) {
    const name = nameOf(tokens[index]);
    if (name === null) break;
    index++;

    let columns: { name: string }[] | null = null;
    if (tokens[index]?.text === "(") {
      const close = closing(tokens, index);
      columns = tokens.slice(index + 1, close).flatMap((token) => {
        const column = nameOf(token);
        return column ? [{ name: column }] : [];
      });
      index = close + 1;
    }
    if (!is(tokens[index], "AS") || tokens[index + 1]?.text !== "(") break;

    const open = tokens[index + 1] as Scanned;
    const close = closing(tokens, index + 1);
    const body = tokens.slice(index + 2, close);
    const end = tokens[close]?.start ?? Number.POSITIVE_INFINITY;
    if (position >= open.end && position <= end) return { query: body, available, naming: false };

    const table = { name, columns: columns ?? selected(body, available) };
    available = [...available.filter((other) => !same(other.name, name)), table];
    index = close + 1;
    if (tokens[index]?.text !== ",") break;
    index++;
  }

  // Before the main query only a closed definition may be followed by something known.
  const main = tokens.slice(index);
  const started = main.length > 0 && (main[0] as Scanned).start < position;
  const previous = tokens.filter((token) => token.end <= position).at(-1);
  return { query: main, available, naming: !started && previous?.text !== ")" };
}
