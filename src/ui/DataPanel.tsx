import { type ChangeEvent, useRef, useState } from "react";
import { quoteName } from "../engine/parser";
import type { Database, Table } from "../engine/types";
import { ImportForm } from "./ImportForm";

interface Props {
  database: Database;
  isSample: boolean;
  onAdd(table: Table): void;
  onRemove(name: string): void;
}

interface PendingFile {
  id: number;
  name: string;
  bytes: Uint8Array;
}

export function DataPanel({ database, isSample, onAdd, onRemove }: Props) {
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const nextId = useRef(0);
  const current = pending[0];

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const files = [...(input.files ?? [])];
    // Lets the same file be chosen again.
    input.value = "";
    setProblem(null);
    try {
      const read = await Promise.all(
        files.map(async (file) => ({
          id: nextId.current++,
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      setPending((queue) => [...queue, ...read]);
    } catch {
      setProblem("Nie udało się odczytać pliku.");
    }
  };

  const done = () => setPending((queue) => queue.slice(1));

  return (
    <div className="data">
      <label className="files">
        Wczytaj pliki .txt / .csv{" "}
        <input type="file" multiple accept=".txt,.csv,.tsv" onChange={choose} />
      </label>
      <p className="note">
        Pliki nie opuszczają przeglądarki. Wczytane tabele znikają po odświeżeniu strony.
      </p>
      {problem && (
        <p className="message error" role="alert">
          {problem}
        </p>
      )}

      {current && (
        <ImportForm
          key={current.id}
          fileName={current.name}
          bytes={current.bytes}
          existing={isSample ? [] : database.map((table) => table.name)}
          onAdd={(table) => {
            onAdd(table);
            done();
          }}
          onCancel={done}
        />
      )}

      <details className="schema" open={!isSample}>
        <summary>Dostępne tabele ({isSample ? "dane przykładowe" : "Twoje dane"})</summary>
        <ul>
          {database.map((table) => (
            <li key={table.name}>
              <code>{quoteName(table.name)}</code> (wierszy: {table.rows.length}):{" "}
              {table.columns
                .map((column) => `${quoteName(column.name)} (${column.type})`)
                .join(", ")}{" "}
              {!isSample && (
                <button type="button" onClick={() => onRemove(table.name)}>
                  Usuń {table.name}
                </button>
              )}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
