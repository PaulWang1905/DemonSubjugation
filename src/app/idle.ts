// Work that can wait: done when the page is idle, and what to fetch ahead
// only when the connection has room for it.

/** When the page is idle (soon, where the browser cannot tell). Returns the function that cancels it. */
export function whenIdle(run: () => void, timeout = 4000): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run, { timeout });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(run, 300);
  return () => clearTimeout(id);
}

type Connection = { saveData?: boolean; effectiveType?: string };

/** Whether to fetch what was not asked for: not when the connection asks to save data, or is slow (3G or less). */
export function roomToFetch(c: Connection | undefined = (globalThis.navigator as (Navigator & { connection?: Connection }) | undefined)?.connection): boolean {
  return !c?.saveData && !/(^|-)2g$|^3g$/.test(c?.effectiveType ?? "");
}
