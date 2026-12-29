import { collectThrows } from "./collect-throws.ts";
import { pageState } from "./page-state.ts";
import { reportPanic } from "./panic.ts";
import type { AppShape, AppView, MountedApp } from "./types.ts";

/** What the page told an app while it was away, by the views of the mount it told. */
const missed = pageState("missedAway", () => new WeakMap<readonly AppView[], Array<() => void>>());

const viewsOf = (app: AppShape): readonly AppView[] => (app as Partial<MountedApp>)._views ?? [];

/** Whether `app` is mounted, and every element that shows it is out of the page for now. */
export function isAway(app: AppShape): boolean {
  const views = viewsOf(app);
  return views.length > 0 && views.every((view) => view.away);
}

/** Runs what an event of the page has `app` do, or keeps it for the app's return while it is away. */
export function whenInPage(app: AppShape, run: () => void): void {
  if (!isAway(app)) {
    run();
    return;
  }
  const views = viewsOf(app);
  missed.set(views, [...(missed.get(views) ?? []), run]);
}

/** Has the view in `target` away, where `letGo` disposes it, or back in the page without one. */
export function setAway(app: AppShape, target: HTMLElement, letGo?: () => void): void {
  for (const view of viewsOf(app)) if (view.target === target) view.away = letGo;
  if (!letGo) catchUp(app);
}

/** Has an app that is back in the page do what it has missed. */
export function catchUp(app: AppShape): void {
  const views = viewsOf(app);
  const runs = missed.get(views) ?? [];
  missed.delete(views);
  reporting("an event of the page", runs);
}

/** Disposes an app that is away, so that a mount of it starts it over. */
export function letGoOfAway(app: AppShape): void {
  const lets = viewsOf(app).flatMap(({ away }) => away ?? []);
  reporting("disposing the app taken out of the page", lets);
}

/** Runs each, whatever another throws: the caller is mounting an app, which none of them may stop. */
function reporting(what: string, runs: ReadonlyArray<() => void>): void {
  const failed: unknown[] = [];
  for (const run of runs) collectThrows(failed, run);
  for (const thrown of failed) reportPanic(what, thrown);
}
