import { useState } from "react";
import type { WhereStage } from "../engine/execute";
import { TruthCell, ValueCell } from "./cells";
import { format, Stage } from "./Stage";
import { usePaged } from "./usePaged";

const FILTERS = [
  { id: "all", label: "wszystkie" },
  { id: "kept", label: "przepuszczone" },
  { id: "rejected", label: "odrzucone" },
] as const;

export function WhereView({ stage, step }: { stage: WhereStage; step: number }) {
  const { allRows, keptRows, rejectedRows, kept, total, unknown } = stage;
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>(allRows ? "all" : "kept");
  const rejected = total - kept;
  // With a single atom equal to the whole condition, its column would repeat the verdict.
  const showAtoms = stage.atoms.length > 1 || stage.atoms[0] !== stage.condition;
  const rows = { all: allRows ?? keptRows, kept: keptRows, rejected: rejectedRows }[filter];
  const { visible, first, pager } = usePaged(rows);
  const unknownText = unknown === null ? "" : ` (w tym UNKNOWN: ${format(unknown)})`;

  return (
    <Stage
      title={`${step}. WHERE`}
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
        WHERE przepuszcza tylko wiersze z wynikiem TRUE. FALSE i UNKNOWN (porównanie z NULL) są
        odrzucane.
      </p>
      {!allRows && (
        <p className="note">
          Wierszy jest zbyt wiele, żeby pokazać wszystkie. Są tu wszystkie przepuszczone i pierwsze{" "}
          {format(rejectedRows.length)} odrzuconych.
        </p>
      )}
      <fieldset>
        <legend>Pokaż wiersze</legend>
        {FILTERS.filter((option) => allRows || option.id !== "all").map((option) => (
          <label key={option.id}>
            <input
              type="radio"
              name="where-filter"
              checked={filter === option.id}
              onChange={() => setFilter(option.id)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      {pager}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>wynik WHERE</th>
              {showAtoms &&
                stage.atoms.map((atom, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: atoms may repeat
                  <th key={index} className="atom">
                    <code>{atom}</code>
                  </th>
                ))}
              {stage.columns.map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, order is fixed
                <th key={index}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
              <tr key={first + rowIndex} className={row.verdict === true ? undefined : "rejected"}>
                <TruthCell truth={row.verdict} />
                {showAtoms &&
                  row.atoms.map((truth, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: atoms never reorder
                    <TruthCell key={index} truth={truth} />
                  ))}
                {row.values.map((value, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
                  <ValueCell key={index} value={value} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Stage>
  );
}
