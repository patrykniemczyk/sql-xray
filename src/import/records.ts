export const SEPARATORS = [
  { id: "\t", label: "tabulator" },
  { id: ";", label: "średnik" },
  { id: ",", label: "przecinek" },
  { id: "|", label: "kreska |" },
] as const;

export type Separator = (typeof SEPARATORS)[number]["id"];

export interface TextRecord {
  /** 1-based line of the file on which the record starts. */
  line: number;
  fields: string[];
}

/**
 * Splits text into records. A field is quoted only when the whole of it is wrapped in quotes,
 * so that a title such as `"Lalka" i inne` stays as written. Blank lines are skipped.
 */
export function splitRecords(text: string, separator: Separator): TextRecord[] {
  const records: TextRecord[] = [];
  const quoted = /"((?:[^"]|"")*)"/y;
  let position = 0;
  let line = 1;
  let recordLine = 1;
  let fields: string[] = [];

  const endOfField = (at: number) =>
    at >= text.length || text[at] === separator || text[at] === "\n" || text[at] === "\r";

  while (position < text.length) {
    quoted.lastIndex = position;
    const match = quoted.exec(text);
    if (match && endOfField(quoted.lastIndex)) {
      fields.push((match[1] ?? "").replaceAll('""', '"'));
      line += match[0].split(/\r\n|\r|\n/).length - 1;
      position = quoted.lastIndex;
    } else {
      let end = position;
      while (!endOfField(end)) end++;
      fields.push(text.slice(position, end));
      position = end;
    }

    if (text[position] === separator) {
      position++;
      // A separator at the very end of the text is followed by one empty field.
      if (position === text.length) fields.push("");
      else continue;
    }

    if (fields.length > 1 || fields[0]?.trim()) records.push({ line: recordLine, fields });
    fields = [];
    if (text[position] === "\r") position++;
    if (text[position] === "\n") position++;
    recordLine = ++line;
  }
  return records;
}

/** Picks the separator that splits the first lines into the same number of fields. */
export function detectSeparator(text: string): Separator {
  const sample = text.split(/\r\n|\r|\n/, 30).join("\n");
  let best: { separator: Separator; score: number } = { separator: "\t", score: 0 };

  // The order of SEPARATORS breaks ties: decimal commas must not beat a tab or a semicolon.
  for (const { id } of SEPARATORS) {
    const records = splitRecords(sample, id);
    const width = records[0]?.fields.length ?? 0;
    if (width < 2) continue;
    const consistent = records.filter((record) => record.fields.length === width).length;
    const score = consistent / records.length;
    if (score > best.score) best = { separator: id, score };
  }
  return best.separator;
}
