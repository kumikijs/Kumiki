import type { AppShape } from "@kumikijs/runtime";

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
 * `next` with the running app's `live`. `running` changes in place, so the panel reads `next` from
 * it while it mounts.
 *
 * Disposing unmounts the app whatever it throws, so `next` is mounted whatever disposing threw.
 * What either step threw is shown once both have run, each under the step that threw it.
 */
export function hotSwap(running: Running, next: AppShape, host: SwapHost): void {
  const thrown: { step: string; error: unknown }[] = [];
  const live = running.app.live;
  const handle = running.handle;
  // Spent once disposing starts, whatever it throws, so the next update does not dispose it again.
  running.handle = null;
  try {
    handle?.dispose();
  } catch (error) {
    thrown.push({ step: "disposing the old app", error });
  }
  running.app = next;
  if (live) next.live = live;
  try {
    running.handle = host.mount(next);
    host.onRemount();
  } catch (error) {
    thrown.push({ step: "mounting the new app", error });
  }
  if (thrown.length === 0) return;
  host.showError(
    thrown.map(({ step, error }) => `${step} threw: ${messageOf(error)}`).join("\n"),
    thrown
      .flatMap(({ error }) => (error instanceof Error && error.stack ? [error.stack] : []))
      .join("\n\n"),
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
