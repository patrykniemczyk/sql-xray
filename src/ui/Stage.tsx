import { createContext, type ReactNode, useContext } from "react";
import type { List } from "../engine/list";
import type { Value } from "../engine/types";
import { ValueCell } from "./cells";
import { Summary } from "./reveal";
import { Scroll } from "./Scroll";
import { usePaged } from "./usePaged";

export const format = (value: number) => value.toLocaleString("pl-PL");

/** The subquery whose stages these are; it keeps the names of the regions apart. */
export const StageOwner = createContext("");

/** Set for the only subquery of a query, whose stages are then open from the start. */
export const OpensAlone = createContext(false);

interface StageProps {
  title: string;
  summary: string;
  children: ReactNode;
  closed?: boolean;
  /** Stands in place of the number for a stage that is not one of the numbered ones. */
  mark?: string;
}

export function Stage({ title, summary, children, closed, mark }: StageProps) {
  const [, step, name = title] = title.match(/^(\d+)\. (.*)$/) ?? [];
  const owner = useContext(StageOwner);
  return (
    <section
      className={step || mark ? "card stage" : "card stage final"}
      aria-label={owner ? `${title} (${owner})` : title}
    >
      <details open={!closed}>
        <Summary>
          <span className="step" aria-hidden="true">
            {step ?? mark ?? "✓"}
          </span>
          <h2>{name}</h2> <span className="summary">{summary}</span>
        </Summary>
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
      <Scroll>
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
      </Scroll>
    </>
  );
}
