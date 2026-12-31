export const ENCODINGS = [
  { id: "utf-8", label: "UTF-8" },
  { id: "windows-1250", label: "Windows-1250 (ANSI)" },
  { id: "iso-8859-2", label: "ISO-8859-2" },
  { id: "utf-16le", label: "UTF-16 LE (Unicode)" },
  { id: "utf-16be", label: "UTF-16 BE" },
] as const;

export type Encoding = (typeof ENCODINGS)[number]["id"];

export function detectEncoding(bytes: Uint8Array): Encoding {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return "utf-8";
  } catch {
    // Polish files that are not valid UTF-8 are almost always Windows-1250.
    return "windows-1250";
  }
}

/** Decodes the file and drops the byte order mark. */
export function decode(bytes: Uint8Array, encoding: Encoding): string {
  return new TextDecoder(encoding).decode(bytes);
}
