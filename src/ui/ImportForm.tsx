import { useEffect, useMemo, useRef, useState } from "react";
import type { ColumnType, Table } from "../engine/types";
import { decode, detectEncoding, ENCODINGS, type Encoding } from "../import/decode";
import { detectSeparator, SEPARATORS, type Separator, splitRecords } from "../import/records";
import { buildTable, type ColumnChoice, looksLikeHeader, tableName } from "../import/table";
import { ValueCell } from "./cells";
import { Scroll } from "./Scroll";

const TYPES: { id: ColumnType; label: string }[] = [
  { id: "int", label: "liczba całkowita" },
  { id: "decimal", label: "liczba dziesiętna" },
  { id: "text", label: "tekst" },
  { id: "date", label: "data" },
];

const PREVIEW_ROWS = 8;

interface Props {
  fileName: string;
  bytes: Uint8Array;
  /** Names of the tables already loaded. */
  existing: string[];
  onAdd(table: Table): void;
  onCancel(): void;
}

function detect(bytes: Uint8Array) {
  const encoding = detectEncoding(bytes);
  const text = decode(bytes, encoding);
  const separator = detectSeparator(text);
  return { encoding, separator, hasHeader: looksLikeHeader(splitRecords(text, separator)) };
}

export function ImportForm({ fileName, bytes, existing, onAdd, onCancel }: Props) {
  const [settings, setSettings] = useState(() => detect(bytes));
  const [name, setName] = useState(() => tableName(fileName));
  const [columns, setColumns] = useState<ColumnChoice[]>([]);
  const { encoding, separator, hasHeader } = settings;
  const form = useRef<HTMLElement>(null);

  useEffect(() => {
    // Braces matter: scrolling may return a promise, which is not an effect cleanup.
    form.current?.scrollIntoView({ block: "nearest" });
  }, []);

  const records = useMemo(
    () => splitRecords(decode(bytes, encoding), separator),
    [bytes, encoding, separator],
  );
  const { table, errors, warnings } = useMemo(
    () => buildTable(records, { name, hasHeader, columns }),
    [records, name, hasHeader, columns],
  );
  const replaces = existing.some((other) => other.toLowerCase() === table.name.toLowerCase());

  // Corrections refer to column positions, which these settings can change.
  const change = (changed: Partial<typeof settings>) => {
    setSettings({ ...settings, ...changed });
    setColumns([]);
  };

  const correct = (index: number, choice: ColumnChoice) => {
    const next = table.columns.map((_, i) => columns[i] ?? {});
    next[index] = { ...next[index], ...choice };
    setColumns(next);
  };

  return (
    <section ref={form} className="card import" aria-label="Import pliku">
      <h2>Import: {fileName}</h2>
      <div className="settings">
        <label>
          Nazwa tabeli <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          Kodowanie{" "}
          <select
            value={encoding}
            onChange={(event) => change({ encoding: event.target.value as Encoding })}
          >
            {ENCODINGS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Separator{" "}
          <select
            value={separator}
            onChange={(event) => change({ separator: event.target.value as Separator })}
          >
            {SEPARATORS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={hasHeader}
            onChange={(event) => change({ hasHeader: event.target.checked })}
          />
          Pierwszy wiersz to nazwy kolumn
        </label>
      </div>

      <p className="note">
        Sprawdź nazwy, typy i polskie znaki. Wierszy: {table.rows.length}. Puste pola, NULL i \N
        stają się NULL.
      </p>
      <Scroll>
        <table>
          <thead>
            <tr>
              {table.columns.map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                <th key={index}>
                  <input
                    aria-label={`Nazwa kolumny ${index + 1}`}
                    value={columns[index]?.name ?? column.name}
                    onChange={(event) => correct(index, { name: event.target.value })}
                  />
                  <select
                    aria-label={`Typ kolumny ${column.name}`}
                    value={column.type}
                    onChange={(event) => correct(index, { type: event.target.value as ColumnType })}
                  >
                    {TYPES.map((type) => (
                      <option key={type.id} value={type.id}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.slice(0, PREVIEW_ROWS).map((row, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
              <tr key={rowIndex}>
                {row.map((value, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  <ValueCell key={index} value={value} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>

      {errors.map((error) => (
        <p key={error} className="message error" role="alert">
          {error}
        </p>
      ))}
      {warnings.map((warning) => (
        <p key={warning} className="message warning">
          {warning}
        </p>
      ))}
      <p>
        <button
          type="button"
          className="primary"
          disabled={errors.length > 0}
          onClick={() => onAdd(table)}
        >
          {replaces ? "Zastąp tabelę" : "Dodaj tabelę"}
        </button>{" "}
        <button type="button" onClick={onCancel}>
          Pomiń plik
        </button>
      </p>
    </section>
  );
}
