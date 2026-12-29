import { type AppShape, type EffectRuns, whenInPage } from "./core.ts";

/**
 * Fires the `app.*` events the page raises, for those a reducer waits on; answers what stops
 * listening, which the app does as it is disposed. Its `app.stop` reducers run then too, unless
 * they have run for the page closing and no slot has changed since.
 */
export function listenPageEvents(
  app: AppShape,
  fire: (name: string) => void,
  effects: EffectRuns | undefined,
): Array<() => void> {
  if (typeof window === "undefined") return [];
  const has = (name: string): boolean =>
    app.reducers.some((r) => r.event.kind === "lifecycle" && r.event.name === name);
  const unsubs: Array<() => void> = [];
  const hear = (name: string): void => whenInPage(app, () => fire(name));
  if (has("app.stop")) {
    let stoppedAt: Record<string, unknown> | undefined;
    const reducers = (): void => {
      try {
        fire("app.stop");
      } finally {
        stoppedAt = { ...app.live };
      }
    };
    const stopped = (): boolean =>
      stoppedAt !== undefined &&
      Object.entries(app.live ?? {}).every(([slot, value]) => Object.is(stoppedAt?.[slot], value));
    const onStop = effects ? () => effects.stop(reducers) : reducers;
    window.addEventListener("beforeunload", onStop);
    unsubs.push(() => {
      window.removeEventListener("beforeunload", onStop);
      if (!stopped()) onStop();
    });
  }
  if (has("app.visible") || has("app.hidden")) {
    const onVis = (): void => {
      // `document` is available alongside `window` in every DOM host.
      hear(document.visibilityState === "visible" ? "app.visible" : "app.hidden");
    };
    document.addEventListener("visibilitychange", onVis);
    unsubs.push(() => document.removeEventListener("visibilitychange", onVis));
  }
  if (has("app.online")) {
    const onOnline = (): void => hear("app.online");
    window.addEventListener("online", onOnline);
    unsubs.push(() => window.removeEventListener("online", onOnline));
  }
  if (has("app.offline")) {
    const onOffline = (): void => hear("app.offline");
    window.addEventListener("offline", onOffline);
    unsubs.push(() => window.removeEventListener("offline", onOffline));
  }
  return unsubs;
}
