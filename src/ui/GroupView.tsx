import type { GroupStage } from "../engine/execute";
import { ValueCell } from "./cells";
import { GroupRows, groupTitle, useGroupRows } from "./groupRows";
import { Scroll } from "./Scroll";
import { format, Stage } from "./Stage";
import { usePaged } from "./usePaged";

export function GroupView({ stage, step }: { stage: GroupStage; step: number }) {
  const { by, columns, groups, memberColumns } = stage;
  const { visible, first, pager } = usePaged(groups);
  const { open, button } = useGroupRows();

  return (
    <Stage title={`${step}. GROUP BY`} summary={`grup: ${format(groups.length)}`}>
      {by.length === 0 ? (
        <p className="note">
          Jest funkcja agregująca, ale nie ma GROUP BY, więc wszystkie wiersze tworzą jedną grupę.
        </p>
      ) : (
        <p>
          Grupowanie po: <code>{by.join(", ")}</code>. Każda grupa da co najwyżej jeden wiersz
          wyniku.
        </p>
      )}
      {pager}
      <Scroll>
        <table>
          <thead>
            <tr>
              <th>wiersze</th>
              {columns.map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, order is fixed
                <th key={index}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((group, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
              <tr key={first + rowIndex}>
                {button({
                  index: first + rowIndex,
                  title: groupTitle(by, group.values),
                  rows: group.members,
                })}
                {group.values.map((value, index) => (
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
