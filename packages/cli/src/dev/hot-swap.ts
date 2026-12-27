import { type AppShape, panicInfo, putSlot, slotAccepts } from "@kumikijs/runtime";

/**
 * The app the page runs, and the handle that disposes it: `null` while nothing is mounted, before
 * the first mount and after an update whose mount threw.
 */
export type Running = { app: AppShape; handle: { dispose(): void } | null };

/** What a hot update needs from the page: a way to mount an app, and the dev panel. */
export type SwapHost = {
  /** Mount `app` on the page, and return the handle that disposes it. */
  mount(app: AppShape): { dispose(): void };
  /** Refresh the panel for the app just mounted. */
  onRemount(): void;
  /** Show what the update threw. */
  showError(message: string, location: string): void;
};

/**
 * Replace the running app with `next`, as a hot update does: dispose the running app, then mount
 * `next` with each slot it still declares at the value it had. A slot `next` adds starts at its
 * initial value, and one it no longer declares is dropped. `running` changes in place, so the panel
 * reads `next` from it while it mounts.
 *
 * Disposing unmounts the app whatever it throws, so `next` is mounted whatever disposing threw.
 * What either step threw is shown once both have run, each under the step that threw it, and
 * logged to the console with the throw itself. So is what a slot's initial value threw, which keeps
 * `next` from starting: the mount has logged that already.
 */
export function hotSwap(running: Running, next: AppShape, host: SwapHost): void {
  const thrown: { step: string; error: unknown }[] = [];
  const old = running.app;
  const handle = running.handle;
  // Spent once disposing starts, whatever it throws, so the next update does not dispose it again.
  running.handle = null;
  try {
    handle?.dispose();
  } catch (error) {
    thrown.push({ step: "disposing the old app", error });
  }
  running.app = next;
  keepSlots(old, next);
  try {
    running.handle = host.mount(next);
    host.onRemount();
  } catch (error) {
    thrown.push({ step: "mounting the new app", error });
  }
  const unstarted = Object.entries(next.slots).flatMap(([name, meta]) =>
    "thrown" in meta ? [{ step: `the initial value of slot "${name}"`, error: meta.thrown }] : [],
  );
  if (thrown.length === 0 && unstarted.length === 0) return;
  const lines: string[] = [];
  for (const { step, error } of thrown) {
    const line = `${step} threw: ${panicInfo(error).message}`;
    // With the throw itself, so its stack, its causes and the errors it holds can be opened.
    console.error(`[kumiki] ${line}`, error);
    lines.push(line);
  }
  for (const { step, error } of unstarted) lines.push(`${step} threw: ${panicInfo(error).message}`);
  const shown = [...thrown, ...unstarted];
  host.showError(lines.join("\n"), shown.map(({ error }) => whereOf(error)).join("\n\n"));
}

// The new code's tiles and reducers read the slot object their module made, so the values go into
// it: handing `next` the old object instead would leave them reading the initial values. A value
// the new refinement refuses stays out, because nothing checks a slot again until it is written,
// and so does one of a type the new code changed, which the new code's tiles cannot read. Each is
// put, not assigned: a slot whose initial value threw has no entry in the new object, and
// assigning one named `__proto__` would make none.
function keepSlots(old: AppShape, next: AppShape): void {
  const kept = old.live;
  const live = next.live;
  if (!kept || !live) return;
  for (const [name, meta] of Object.entries(next.slots)) {
    if (meta.transient || meta.volatile || !Object.hasOwn(kept, name)) continue;
    if (meta.typeKey !== old.slots[name]?.typeKey) continue;
    const value = kept[name];
    if (slotAccepts(meta, value)) putSlot(live, name, value);
  }
}

/**
 * Where `error` came from, for each error it holds: its `.kumiki` location if it is a panic, its
 * stack, and each cause with its stack.
 */
function whereOf(error: unknown): string {
  return partsOf(error)
    .map((part) => {
      const info = panicInfo(part);
      const lines = [info.location, info.stack];
      for (const link of info.cause ?? []) lines.push(`Caused by: ${link.message}`, link.stack);
      return lines.filter((line) => line !== undefined).join("\n");
    })
    .filter((where) => where !== "")
    .join("\n\n");
}

/** The errors an `AggregateError` holds, such as the throws of each step disposing ran, or `error`. */
function partsOf(error: unknown): unknown[] {
  return error instanceof AggregateError ? error.errors : [error];
}
