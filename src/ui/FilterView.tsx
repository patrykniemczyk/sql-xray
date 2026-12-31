import { useId, useState } from "react";
import type { FilterStage } from "../engine/execute";
import { list } from "../engine/list";
import { TruthCell, ValueCell } from "./cells";
import { GroupRows, groupTitle, useGroupRows } from "./groupRows";
import { Scroll } from "./Scroll";
import { format, Stage } from "./Stage";
import { abbreviate, SubqueryList, useRuns } from "./Subqueries";
import { usePaged } from "./usePaged";

const FILTERS = [
  { id: "all", label: "wszystkie" },
  { id: "kept", label: "przepuszczone" },
  { id: "rejected", label: "odrzucone" },
] as const;

interface Props {
  stage: FilterStage;
  step: number;
  /** The GROUP BY expressions, which name the judged groups. */
  by?: string[];
}

/** Rows judged by WHERE, or groups (rows without grouping) judged by HAVING. */
export function FilterView({ stage, step, by = [] }: Props) {
  const { allRows, keptRows, rejectedRows, kept, total, unknown } = stage;
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>(allRows ? "all" : "kept");
  const rejected = total - kept;
  // With a single atom equal to the whole condition, its column would repeat the verdict.
  const showAtoms = stage.atoms.length > 1 || stage.atoms[0] !== stage.condition;
  const [tableOrder, setTableOrder] = useState(false);
  const passedFirst = list(total, (index) =>
    index < kept ? keptRows.at(index) : rejectedRows.at(index - kept),
  );
  const all = allRows && !tableOrder ? passedFirst : (allRows ?? keptRows);
  const rows = { all, kept: keptRows, rejected: rejectedRows }[filter];
  const { visible, first, pager } = usePaged(rows);
  const { open, close, button } = useGroupRows();
  const { memberColumns, conditionColumns } = stage;
  const each = memberColumns ? "grupy" : "wiersza";
  const runs = useRuns(stage.subqueries, each);
  // A subquery has stages of its own, whose filters must not join this group of radios.
  const radios = useId();
  const clause = stage.kind === "where" ? "WHERE" : "HAVING";
  const unknownText = unknown === null ? "" : ` (w tym UNKNOWN: ${format(unknown)})`;

  return (
    <Stage
      title={`${step}. ${clause}`}
      summary={`przepuszczone: ${format(kept)}, odrzucone: ${format(rejected)}${unknownText}`}
    >
      <p>
        Warunek: <code>{stage.condition}</code>
      </p>
      {stage.grouping && (
        <p className="note">
          AND ma pierwszeństwo przed OR. Ten warunek jest czytany jako:{" "}
          <code>{stage.grouping}</code>
        </p>
      )}
      <p className="note">
        {stage.kind === "where"
          ? "WHERE sprawdza pojedyncze wiersze, przed grupowaniem."
          : memberColumns
            ? "HAVING sprawdza całe grupy, po GROUP BY."
            : "Bez GROUP BY i funkcji agregujących HAVING sprawdza pojedyncze wiersze."}{" "}
        Przechodzi tylko wynik TRUE. FALSE i UNKNOWN (porównanie z NULL) są odrzucane.
      </p>
      {!allRows && (
        <p className="note">
          Wierszy jest zbyt wiele, żeby pokazać wszystkie. Są tu wszystkie przepuszczone i pierwsze{" "}
          {format(rejectedRows.length)} odrzuconych.
        </p>
      )}
      <SubqueryList infos={stage.subqueries} each={each} />
      <fieldset className="segmented">
        <legend className="sr-only">{memberColumns ? "Pokaż grupy" : "Pokaż wiersze"}</legend>
        {FILTERS.filter((option) => allRows || option.id !== "all").map((option) => (
          <label key={option.id}>
            <input
              type="radio"
              name={radios}
              checked={filter === option.id}
              onChange={() => {
                setFilter(option.id);
                close();
                runs.close();
              }}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      {filter === "all" && (
        <label className="order-toggle">
          <input
            type="checkbox"
            checked={tableOrder}
            onChange={() => {
              setTableOrder(!tableOrder);
              close();
              runs.close();
            }}
          />
          w kolejności z tabeli
        </label>
      )}
      {pager}
      <Scroll>
        <table className={filter === "all" && !tableOrder ? "passed-first" : undefined}>
          <thead>
            <tr>
              {memberColumns && <th>wiersze</th>}
              <th>wynik {clause}</th>
              {showAtoms &&
                stage.atoms.map((atom, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: atoms may repeat
                  <th key={index} className="atom">
                    <code>{abbreviate(atom, stage.subqueries)}</code>
                  </th>
                ))}
              {stage.columns.slice(0, conditionColumns).map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, order is fixed
                <th key={index}>{column}</th>
              ))}
              {runs.headers}
              {stage.columns.slice(conditionColumns).map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, order is fixed
                <th key={index}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
              <tr key={first + rowIndex} className={row.verdict === true ? undefined : "rejected"}>
                {row.members &&
                  button({
                    index: first + rowIndex,
                    title: groupTitle(by, row.values),
                    rows: row.members,
                  })}
                <TruthCell truth={row.verdict} />
                {showAtoms &&
                  row.atoms.map((truth, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: atoms never reorder
                    <TruthCell key={index} truth={truth} />
                  ))}
                {row.values.slice(0, conditionColumns).map((value, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
                  <ValueCell key={index} value={value} />
                ))}
                {row.runs && runs.cells(first + rowIndex, row.runs, true)}
                {row.values.slice(conditionColumns).map((value, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
                  <ValueCell key={index} value={value} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      {open && memberColumns && <GroupRows group={open} columns={memberColumns} />}
      {runs.panel}
    </Stage>
  );
}
