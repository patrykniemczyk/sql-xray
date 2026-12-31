/**
 * Approximates MySQL/MariaDB `utf8mb4_general_ci`: case and combining accents are ignored,
 * but letters without a Unicode decomposition (such as `ł`) stay distinct.
 */
export function fold(text: string): string {
  return text
    .replaceAll("ß", "s")
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toUpperCase();
}

/** Trailing spaces are not significant in comparisons (PAD SPACE). */
export function compareText(left: string, right: string): number {
  const a = fold(left).replace(/ +$/, "");
  const b = fold(right).replace(/ +$/, "");
  return a < b ? -1 : a > b ? 1 : 0;
}

export function likeMatcher(pattern: string): (text: string) => boolean {
  let source = "";
  const characters = [...pattern];
  for (let i = 0; i < characters.length; i++) {
    let character = characters[i] as string;
    if (character === "%") source += ".*";
    else if (character === "_") source += ".";
    else {
      if (character === "\\" && i + 1 < characters.length) character = characters[++i] as string;
      source += fold(character).replace(/[$()*+.?[\\\]^{|}]/g, "\\$&");
    }
  }
  const expression = new RegExp(`^${source}$`, "su");
  return (text) => expression.test(fold(text));
}
