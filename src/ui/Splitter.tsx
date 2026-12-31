import { type KeyboardEvent, type PointerEvent, useRef } from "react";

export const HALF = 0.5;
const MIN = 0.25;
const MAX = 0.75;
const STEP = 0.02;

const clamp = (share: number) => Math.min(MAX, Math.max(MIN, share));

interface Props {
  /** Share of the width taken by the column on the left. */
  value: number;
  onChange(value: number): void;
}

/** A draggable border between two columns; a double click makes them equal again. */
export function Splitter({ value, onChange }: Props) {
  const start = useRef({ x: 0, value });

  const press = (event: PointerEvent<HTMLHRElement>) => {
    // Keeps the drag from selecting text.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    start.current = { x: event.clientX, value };
  };

  const drag = (event: PointerEvent<HTMLHRElement>) => {
    const handle = event.currentTarget;
    if (!handle.hasPointerCapture(event.pointerId)) return;
    const width = handle.parentElement?.clientWidth ?? window.innerWidth;
    onChange(clamp(start.current.value + (event.clientX - start.current.x) / width));
  };

  const key = (event: KeyboardEvent) => {
    const next = {
      ArrowLeft: value - STEP,
      ArrowRight: value + STEP,
      Home: MIN,
      End: MAX,
      Enter: HALF,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onChange(clamp(next));
  };

  return (
    <hr
      className="splitter"
      tabIndex={0}
      aria-label="Szerokość kolumn"
      aria-orientation="vertical"
      aria-valuemin={MIN * 100}
      aria-valuemax={MAX * 100}
      aria-valuenow={Math.round(value * 100)}
      title="Przeciągnij, aby zmienić szerokość kolumn. Dwuklik: równe kolumny."
      onPointerDown={press}
      onPointerMove={drag}
      onKeyDown={key}
      onDoubleClick={() => onChange(HALF)}
    />
  );
}
