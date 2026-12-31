import { useState } from "react";
import type { JoinSide, JoinStage } from "../engine/execute";
import { list } from "../engine/list";
import { format, Stage, Table } from "./Stage";

export function JoinView({ stage, step }: { stage: JoinStage; step: number }) {
  const { rows, total } = stage;
  const extended = stage.left.preserved || stage.right.preserved;

  return (
    <Stage title={`${step}. ${stage.title}`} summary={`po złączeniu wierszy: ${format(total)}`}>
      {stage.condition === null ? (
        <p>
          Bez warunku w tym kroku: każdy wiersz z każdym,{" "}
          <code>
            {format(stage.left.total)} × {format(stage.right.total)}
          </code>{" "}
          par.
        </p>
      ) : (
        <p>
          Warunek ON: <code>{stage.condition}</code>
        </p>
      )}
      {stage.partial ? (
        <p className="note">
          Par jest zbyt wiele, żeby je wszystkie zbudować. Pokazuję pierwsze {format(rows.length)};
          wyniki WHERE i SELECT są mimo to pełne.
        </p>
      ) : (
        <ul className="sides">
          <Side side={stage.left} />
          <Side side={stage.right} />
        </ul>
      )}
      {extended && (
        <p className="note">Podświetlone wiersze nie miały pary i zostały uzupełnione NULL.</p>
      )}
      <Table
        columns={stage.columns}
        rows={list(rows.length, (index) => rows.at(index).values)}
        marked={(index) => rows.at(index).extended}
      />
    </Stage>
  );
}

function Side({ side }: { side: JoinSide }) {
  const { multiplied, unmatched } = side;
  return (
    <li>
      <strong>{side.label}</strong> (wierszy: {format(side.total)}): bez pary {format(side.none)}, z
      jedną parą {format(side.one)}, z kilkoma {format(side.many)}.
      {side.none > 0 && (
        <span>
          {" "}
          {side.preserved
            ? "Wiersze bez pary zostają, uzupełnione NULL."
            : "Wiersze bez pary znikają z wyniku."}
        </span>
      )}
      {side.many > 0 && <span> Wiersze z kilkoma parami powtarzają się w wyniku.</span>}
      {unmatched.length > 0 && (
        <Rows title={`Wiersze bez pary z ${side.label}`}>
          <Table columns={side.columns} rows={unmatched} />
        </Rows>
      )}
      {multiplied.length > 0 && (
        <Rows title={`Wiersze z kilkoma parami z ${side.label}`}>
          <Table
            columns={["ile par", ...side.columns]}
            rows={list(multiplied.length, (index) => {
              const { partners, values } = multiplied.at(index);
              return [partners, ...values];
            })}
          />
        </Rows>
      )}
    </li>
  );
}

/** Builds its table only after being opened. */
function Rows({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{title}</summary>
      {open && children}
    </details>
  );
}
