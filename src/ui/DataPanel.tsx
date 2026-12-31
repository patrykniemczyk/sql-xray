import { type ChangeEvent, useState } from "react";
import { list } from "../engine/list";
import { quoteName } from "../engine/parser";
import type { Database, Table as DataTable } from "../engine/types";
import { reveal } from "./reveal";
import { format, Table } from "./Stage";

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

      <h3>Tabele: {isSample ? "dane przykładowe" : "Twoje dane"}</h3>
      <ul className="tables">
        {database.map((table) => (
          <TableEntry
            key={table.name}
            table={table}
            onRemove={isSample ? undefined : () => onRemove(table.name)}
          />
        ))}
      </ul>
    </section>
  );
}

function TableEntry({ table, onRemove }: { table: DataTable; onRemove: (() => void) | undefined }) {
  const [open, setOpen] = useState(false);
  const { name, columns, rows } = table;
  return (
    <li>
      <div className="table-head">
        <code>{quoteName(name)}</code>
        <span className="note">wierszy: {format(rows.length)}</span>
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? `Ukryj podgląd tabeli ${name}` : `Podgląd tabeli ${name}`}
          onClick={() => setOpen(!open)}
        >
          {open ? "ukryj" : "podgląd"}
        </button>
        {onRemove && (
          <button type="button" aria-label={`Usuń ${name}`} onClick={onRemove}>
            Usuń
          </button>
        )}
      </div>
      <ul className="columns">
        {columns.map((column) => (
          <li key={column.name}>
            <code>{quoteName(column.name)}</code> <span>{column.type}</span>
          </li>
        ))}
      </ul>
      {open && (
        <div className="preview" ref={reveal}>
          <Table
            columns={columns.map((column) => column.name)}
            rows={list(rows.length, (index) => rows[index] ?? [])}
          />
        </div>
      )}
    </li>
  );
}
