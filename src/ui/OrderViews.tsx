import type { DistinctStage, LimitStage, OrderStage, QueryResult } from "../engine/execute";
import { ValueCell } from "./cells";
import { GroupRows, useGroupRows } from "./groupRows";
import { Scroll } from "./Scroll";
import { format, Stage, Table } from "./Stage";
import { usePaged } from "./usePaged";

export function DistinctView({ stage, step }: { stage: DistinctStage; step: number }) {
  const { columns, memberColumns, rows, total } = stage;
  const { visible, first, pager } = usePaged(rows);
  const { open, button } = useGroupRows();

  return (
    <Stage
      title={`${step}. DISTINCT`}
      summary={`usunięte powtórzenia: ${format(total - rows.length)}, zostało: ${format(rows.length)}`}
    >
      <p className="note">
        Z jednakowych wierszy zostaje jeden. Jak w MariaDB, wielkość liter i większość polskich
        znaków nie ma znaczenia, więc „Kraków” i „krakow” to to samo.
      </p>
      {pager}
      <Scroll>
        <table>
          <thead>
            <tr>
              <th>wiersze</th>
              <th>ile razy</th>
              {columns.map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, order is fixed
                <th key={index}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
              <tr key={first + rowIndex}>
                {row.members.length > 1 ? (
                  button({
                    index: first + rowIndex,
                    title: `Wiersze scalone w: ${row.values.map((value) => value ?? "NULL").join(", ")}`,
                    rows: row.members,
                  })
                ) : (
                  <td />
                )}
                <td className="number">{format(row.members.length)}</td>
                {row.values.map((value, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
                  <ValueCell key={index} value={value} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      {open && <GroupRows group={open} columns={memberColumns} />}
    </Stage>
  );
}

const direction = (descending: boolean) => (descending ? "malejąco" : "rosnąco");

export function OrderView({ stage, step }: { stage: OrderStage; step: number }) {
  const { keys, columns, width, rows } = stage;
  const headers = columns.map((column, index) => {
    const priority = keys.findIndex((key) => key.column === index);
    const key = keys[priority];
    if (!key) return column;
    const arrow = key.descending ? "↓" : "↑";
    return `${column} ${arrow}${keys.length > 1 ? priority + 1 : ""}`;
  });

  return (
    <Stage
      title={`${step}. ORDER BY`}
      summary={keys.map((key) => `${key.text} ${direction(key.descending)}`).join(", ")}
    >
      <p className="note">
        NULL jest mniejszy od każdej wartości. Wiersze równe we wszystkich kluczach baza może
        ustawić dowolnie; tutaj zachowują wcześniejszą kolejność.
      </p>
      {columns.length > width && (
        <p className="note">
          Dodane tylko do sortowania, nie trafią do wyniku: {columns.slice(width).join(", ")}.
        </p>
      )}
      <Table columns={headers} rows={rows} />
    </Stage>
  );
}

export function LimitView({ stage, step }: { stage: LimitStage; step: number }) {
  const { offset, count, columns, total, kept, rows } = stage;
  const { visible, first, pager } = usePaged(rows);

  return (
    <Stage
      title={`${step}. LIMIT`}
      summary={`w wyniku: ${format(kept)}, odcięte: ${format(total - kept)}`}
    >
      <p className="note">
        {offset > 0
          ? `Pomija pierwsze wiersze (${format(offset)}), potem bierze najwyżej ${format(count)}.`
          : `Bierze najwyżej tyle pierwszych wierszy: ${format(count)}.`}{" "}
        Żółte tło oznacza remis przecięty przez LIMIT.
      </p>
      {pager}
      <Scroll>
        <table>
          <thead>
            <tr>
              <th>nr</th>
              {columns.map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, order is fixed
                <th key={index}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, rowIndex) => (
              <tr
                // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
                key={first + rowIndex}
                className={[row.kept ? "" : "rejected", row.tied ? "extended" : ""]
                  .join(" ")
                  .trim()}
              >
                <td className="number">{format(first + rowIndex + 1)}</td>
                {row.values.map((value, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
                  <ValueCell key={index} value={value} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
    </Stage>
  );
}

export function ResultView({ result }: { result: QueryResult["result"] }) {
  return (
    <Stage title="Wynik" summary={`wierszy: ${format(result.rows.length)}`}>
      <Table columns={result.columns} rows={result.rows} />
    </Stage>
  );
}
