export type ScanKind = "comment" | "string" | "identifier" | "number" | "word" | "symbol";

export interface Scanned {
  kind: ScanKind;
  /** Source text. */
  text: string;
  start: number;
  end: number;
}

// Unlike the lexer of the engine, this must accept a query that is still being written.
const TOKEN =
  /(?<comment>(?:#|--(?=\s|$))[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(?<string>'(?:\\[\s\S]|''|[^'\\])*'?|"(?:\\[\s\S]|""|[^"\\])*"?)|(?<identifier>`(?:``|[^`])*`?)|(?<number>\d+(?:\.\d*)?)|(?<word>[\p{L}_][\p{L}\p{N}_$]*)|(?<symbol>\S)/gu;

const CLOSED: Partial<Record<string, RegExp>> = {
  "'": /^'(?:\\[\s\S]|''|[^'\\])*'$/,
  '"': /^"(?:\\[\s\S]|""|[^"\\])*"$/,
  "`": /^`(?:``|[^`])*`$/,
  "/": /^\/\*[\s\S]*\*\/$/,
};

export function scan(sql: string): Scanned[] {
  return Array.from(sql.matchAll(TOKEN), (match) => {
    const [kind] = Object.entries(match.groups ?? {}).find(([, value]) => value !== undefined) as [
      ScanKind,
      string,
    ];
    const text = match[0];
    return { kind, text, start: match.index, end: match.index + text.length };
  });
}

/** Whether text typed at this position would belong to a string, a comment or a quoted name. */
export function isQuoted(tokens: Scanned[], position: number): boolean {
  return tokens.some(({ kind, text, start, end }) => {
    if (kind !== "comment" && kind !== "string" && kind !== "identifier") return false;
    if (position <= start) return false;
    if (position < end) return true;
    const closing = CLOSED[text.charAt(0)];
    // A line comment has no closing mark: it goes on until the end of the line.
    return closing ? !closing.test(text) : position === end;
  });
}
