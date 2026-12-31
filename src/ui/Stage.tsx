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
  closed?: boolean;
}

export function Stage({ title, summary, children, closed }: StageProps) {
  const [, step, name = title] = title.match(/^(\d+)\. (.*)$/) ?? [];
  return (
    <section className={step ? "card stage" : "card stage final"} aria-label={title}>
      <details open={!closed}>
        <summary>
          <span className="step" aria-hidden="true">
            {step ?? "✓"}
          </span>
          <h2>{name}</h2> <span className="summary">{summary}</span>
        </summary>
        <div className="stage-body">{children}</div>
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
