import { useState } from "react";

const PAGE_SIZE = 100;

/** Keeps long tables light by rendering one page of them at a time. */
export function usePaged<T>(items: T[]) {
  const [requested, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const page = Math.min(requested, pages - 1);
  const first = page * PAGE_SIZE;
  const visible = items.slice(first, first + PAGE_SIZE);

  const pager = pages > 1 && (
    <p className="pager">
      <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
        Poprzednie
      </button>
      <span>
        {first + 1}–{first + visible.length} z {items.length}
      </span>
      <button type="button" disabled={page === pages - 1} onClick={() => setPage(page + 1)}>
        Następne
      </button>
    </p>
  );

  return { visible, first, pager };
}
