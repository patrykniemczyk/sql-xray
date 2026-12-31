import { type Span, SqlError } from "./types";

export type TokenKind = "word" | "identifier" | "string" | "number" | "symbol" | "end";

export interface Token extends Span {
  kind: TokenKind;
  /** Decoded content for strings and quoted identifiers, source text otherwise. */
  text: string;
}

const SYMBOLS = "<=> <= >= <> != || && = < > + - * / % ( ) , . ; !".split(" ");
const WHITESPACE = /\s+/y;
const LINE_COMMENT = /(?:#|--(?=\s|$))[^\n]*/y;
const NUMBER = /(?:\d+(?:\.\d*)?|\.\d+)/y;
const WORD = /[\p{L}_][\p{L}\p{N}_$]*/uy;

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "0": "\0" };

export function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let position = 0;

  const match = (pattern: RegExp): string | null => {
    pattern.lastIndex = position;
    return pattern.exec(sql)?.[0] ?? null;
  };

  const push = (kind: TokenKind, text: string, end: number) => {
    tokens.push({ kind, text, start: position, end });
    position = end;
  };

  while (position < sql.length) {
    const skipped = match(WHITESPACE) ?? match(LINE_COMMENT);
    if (skipped !== null) {
      position += skipped.length;
      continue;
    }

    if (sql.startsWith("/*", position)) {
      const close = sql.indexOf("*/", position + 2);
      if (close < 0) {
        throw new SqlError("Niezamknięty komentarz /* … */.", { start: position, end: sql.length });
      }
      position = close + 2;
      continue;
    }

    const char = sql.charAt(position);
    if (char === "'" || char === '"' || char === "`") {
      const { text, end } = readQuoted(sql, position, char);
      push(char === "`" ? "identifier" : "string", text, end);
      continue;
    }

    const number = match(NUMBER);
    if (number !== null) {
      push("number", number, position + number.length);
      continue;
    }

    const word = match(WORD);
    if (word !== null) {
      push("word", word, position + word.length);
      continue;
    }

    const symbol = SYMBOLS.find((candidate) => sql.startsWith(candidate, position));
    if (symbol === undefined) {
      throw new SqlError(`Nieoczekiwany znak „${char}”.`, { start: position, end: position + 1 });
    }
    push("symbol", symbol, position + symbol.length);
  }

  push("end", "", position);
  return tokens;
}

function readQuoted(sql: string, start: number, quote: string): { text: string; end: number } {
  let text = "";
  for (let i = start + 1; i < sql.length; i++) {
    const char = sql.charAt(i);
    if (char === "\\" && quote !== "`" && i + 1 < sql.length) {
      const next = sql.charAt(++i);
      // MySQL keeps the backslash before % and _ so that LIKE can see it.
      text += next === "%" || next === "_" ? `\\${next}` : (ESCAPES[next] ?? next);
    } else if (char !== quote) {
      text += char;
    } else if (sql.charAt(i + 1) === quote) {
      text += quote;
      i++;
    } else {
      return { text, end: i + 1 };
    }
  }
  throw new SqlError(`Brakuje zamykającego znaku ${quote}.`, { start, end: sql.length });
}
