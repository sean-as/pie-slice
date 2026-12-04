/**
 * Page buttons to show: always the first and last page, the current page and
 * its neighbours, and "…" for each gap — e.g. 1 … 6 7 8 … 20.
 */
export function pageWindow(current: number, total: number): (number | "…")[] {
  if (total <= 1) return total === 1 ? [1] : [];
  const wanted = new Set([1, total, current - 1, current, current + 1].filter((p) => p >= 1 && p <= total));
  const pages = [...wanted].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1] === 2) out.push(p - 1); // a one-page gap shows the page, not "…"
    else if (i > 0 && p - pages[i - 1] > 2) out.push("…");
    out.push(p);
  });
  return out;
}

/** The slice of `items` on 1-based `page`. */
export function pageOf<T>(items: T[], page: number, size: number): T[] {
  return items.slice((page - 1) * size, page * size);
}
