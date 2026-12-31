import type { ChangeEvent } from "react";
import { quoteName } from "../engine/parser";
import type { Database } from "../engine/types";

interface Props {
  database: Database;
  isSample: boolean;
  problem: string | null;
  onChoose(event: ChangeEvent<HTMLInputElement>): void;
  onRemove(name: string): void;
}

export function DataPanel({ database, isSample, problem, onChoose, onRemove }: Props) {
  return (
    <section className="card" aria-label="Dane">
      <h2 className="card-title">Dane</h2>
      <label className="files">
        <strong>Wczytaj pliki .txt / .csv</strong>
        <span>kliknij lub przeciągnij tutaj</span>
        <input type="file" multiple accept=".txt,.csv,.tsv" onChange={onChoose} />
      </label>
      <p className="note">
        Pliki nie opuszczają przeglądarki. Wczytane tabele znikają po odświeżeniu strony.
      </p>
      {problem && (
        <p className="message error" role="alert">
          {problem}
        </p>
      )}

      <details className="schema" open={!isSample}>
        <summary>Dostępne tabele ({isSample ? "dane przykładowe" : "Twoje dane"})</summary>
        <ul className="tables">
          {database.map((table) => (
            <li key={table.name}>
              <div className="table-head">
                <code>{quoteName(table.name)}</code>
                <span className="note">wierszy: {table.rows.length}</span>
                {!isSample && (
                  <button
                    type="button"
                    aria-label={`Usuń ${table.name}`}
                    onClick={() => onRemove(table.name)}
                  >
                    Usuń
                  </button>
                )}
              </div>
              <ul className="columns">
                {table.columns.map((column) => (
                  <li key={column.name}>
                    <code>{quoteName(column.name)}</code> <span>{column.type}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
