import type { ReactNode } from "react";

/** The frame of a table that may scroll, which the keyboard must be able to reach. */
export function Scroll({ children }: { children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys scroll what has focus
    <div className="scroll" tabIndex={0}>
      {children}
    </div>
  );
}
