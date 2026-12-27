import { vi } from "vitest";

/** What is still on the page: the intervals not cleared, and each listener as `<target>:<type>`. */
export type LeftRunning = { intervals: number; listeners: string[] };

/**
 * Start watching the intervals set and the listeners added on `window` and `document`. The function
 * handed back names those still there; a removal that threw left its listener on. Undone by
 * `vi.restoreAllMocks()`.
 */
export function watchGlobals(): () => LeftRunning {
  const set = vi.spyOn(globalThis, "setInterval");
  const clear = vi.spyOn(globalThis, "clearInterval");
  const on = (where: string, target: EventTarget) => ({
    where,
    add: vi.spyOn(target, "addEventListener"),
    remove: vi.spyOn(target, "removeEventListener"),
  });
  const watched = [on("window", window), on("document", document)];
  return () => {
    const cleared = new Set(clear.mock.calls.map(([handle]) => handle));
    return {
      intervals: set.mock.results.filter((r) => !cleared.has(r.value)).length,
      listeners: watched.flatMap(({ where, add, remove }) => {
        const removed = remove.mock.calls.filter(
          (_, i) => remove.mock.results[i]?.type === "return",
        );
        return add.mock.calls
          .filter(([type, fn]) => !removed.some(([t, f]) => t === type && f === fn))
          .map(([type]) => `${where}:${type}`);
      }),
    };
  };
}
