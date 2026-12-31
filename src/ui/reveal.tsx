import type { MouseEvent, ReactNode } from "react";

/** Scrolls so that what has just appeared is not cut off. A callback ref for what mounts. */
export function reveal(element: Element | null) {
  element?.scrollIntoView({ block: "nearest" });
}

function revealUnfolded({ currentTarget }: MouseEvent<HTMLElement>) {
  const box = currentTarget.parentElement as HTMLDetailsElement;
  // The click unfolds the box only after the handlers have run.
  requestAnimationFrame(() => {
    if (box.open) reveal(box);
  });
}

/** A `<summary>` that reveals the whole box it unfolds. */
export function Summary({ children }: { children: ReactNode }) {
  // biome-ignore lint/a11y/noStaticElementInteractions: a summary is a button to the browser
  return <summary onClick={revealUnfolded}>{children}</summary>;
}
