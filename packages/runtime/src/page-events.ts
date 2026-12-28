import type { AppShape, EffectRuns } from "./core.ts";

/**
 * Fires the `app.*` events the page raises, for those a reducer waits on; answers what stops
 * listening, which the app does as it is disposed.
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
  if (has("app.stop")) {
    const reducers = (): void => fire("app.stop");
    const onStop = effects ? () => effects.stop(reducers) : reducers;
    window.addEventListener("beforeunload", onStop);
    unsubs.push(() => {
      window.removeEventListener("beforeunload", onStop);
      onStop();
    });
  }
  if (has("app.visible") || has("app.hidden")) {
    const onVis = (): void => {
      // `document` is available alongside `window` in every DOM host.
      fire(document.visibilityState === "visible" ? "app.visible" : "app.hidden");
    };
    document.addEventListener("visibilitychange", onVis);
    unsubs.push(() => document.removeEventListener("visibilitychange", onVis));
  }
  if (has("app.online")) {
    const onOnline = (): void => fire("app.online");
    window.addEventListener("online", onOnline);
    unsubs.push(() => window.removeEventListener("online", onOnline));
  }
  if (has("app.offline")) {
    const onOffline = (): void => fire("app.offline");
    window.addEventListener("offline", onOffline);
    unsubs.push(() => window.removeEventListener("offline", onOffline));
  }
  return unsubs;
}
