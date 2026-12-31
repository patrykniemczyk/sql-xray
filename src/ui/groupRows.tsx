import { useState } from "react";
import { type List, list } from "../engine/list";
import type { Value } from "../engine/types";
import { reveal } from "./reveal";
import { Table } from "./Stage";

export interface OpenGroup {
  /** Position of the group in the table that is shown. */
  index: number;
  title: string;
  rows: List<Value[]>;
}

export function groupTitle(by: string[], values: Value[]): string {
  if (by.length === 0) return "Wiersze jedynej grupy";
  const keys = by.map((name, index) => `${name} = ${values[index] ?? "NULL"}`);
  return `Wiersze grupy ${keys.join(", ")}`;
}

export function useGroupRows() {
  const [open, setOpen] = useState<OpenGroup | null>(null);

  const button = (group: OpenGroup) => {
    const expanded = open?.index === group.index;
    return (
      <td className="action">
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`${expanded ? "ukryj" : "pokaż"}: ${group.title}`}
          onClick={() => setOpen(expanded ? null : group)}
        >
          {expanded ? "ukryj" : "pokaż"}
        </button>
      </td>
    );
  };

  return { open, close: () => setOpen(null), button };
}

export function GroupRows({ group, columns }: { group: OpenGroup; columns: string[] }) {
  return (
    <div className="group-rows" key={group.index} ref={reveal}>
      <h3>{group.title}</h3>
      {group.rows.length === 0 ? (
        <p className="note">Grupa nie ma wierszy.</p>
      ) : (
        <Table
          key={group.index}
          columns={columns}
          rows={list(group.rows.length, (index) => group.rows.at(index))}
        />
      )}
    </div>
  );
}
