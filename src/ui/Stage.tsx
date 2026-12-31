import type { ReactNode } from "react";
import type { List } from "../engine/list";
import type { Value } from "../engine/types";
import { ValueCell } from "./cells";
import { usePaged } from "./usePaged";

export const format = (value: number) => value.toLocaleString("pl-PL");

interface StageProps {
  title: string;
  summary: string;
  children: ReactNode;
}

export function Stage({ title, summary, children }: StageProps) {
  return (
    <section aria-label={title}>
      <details open>
        <summary>
          <h2>{title}</h2> <span>{summary}</span>
        </summary>
        {children}
      </details>
    </section>
  );
}

interface TableProps {
  columns: string[];
  rows: List<Value[]>;
  /** Whether the row at the given position is highlighted. */
  marked?(index: number): boolean;
}

export function Table({ columns, rows, marked }: TableProps) {
  const { visible, first, pager } = usePaged(rows);
  return (
    <>
      {pager}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {columns.map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, order is fixed
                <th key={index}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
              <tr key={first + rowIndex} className={marked?.(first + rowIndex) ? "extended" : ""}>
                {row.map((value, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
                  <ValueCell key={index} value={value} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
