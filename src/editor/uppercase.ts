import { fold } from "../engine/collation";
import { RESERVED } from "../engine/parser";
import type { Database } from "../engine/types";
import { scan } from "./scan";
import { FUNCTION_NAMES, KEYWORD_WORDS } from "./words";

/** The capitals to write instead of the word that has just been finished at `end`. */
export function uppercased(
  sql: string,
  end: number,
  database: Database,
): { from: number; to: number; insert: string } | null {
  const tokens = scan(sql);
  const index = tokens.findIndex((token) => token.end === end);
  const word = tokens[index];
  if (word?.kind !== "word") return null;

  const previous = tokens[index - 1]?.text.toUpperCase();
  const insert = word.text.toUpperCase();
  if (insert === word.text || previous === ".") return null;

  // Names such as `year` are only functions when a parenthesis follows.
  const isFunction = sql.charAt(end) === "(" && FUNCTION_NAMES.includes(insert);
  if (!isFunction) {
    if (!KEYWORD_WORDS.has(insert)) return null;
    // A word that is not reserved, such as `offset`, may be somebody's column.
    if (!RESERVED.has(insert) && (previous === "AS" || isName(word.text, database))) return null;
  }
  return { from: word.start, to: end, insert };
}

function isName(word: string, database: Database): boolean {
  const wanted = fold(word);
  return database.some(
    (table) =>
      fold(table.name) === wanted || table.columns.some((column) => fold(column.name) === wanted),
  );
}
