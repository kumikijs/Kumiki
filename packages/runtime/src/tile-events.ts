import {
  type AppShape,
  collectThrows,
  rethrowCollected,
  type TileNode,
  tileNames,
} from "./core.ts";

/** As many renders in a row as `tile.mount` and `tile.unmount` reducers may start: the redirect limit. */
const MAX_TILE_EVENT_RENDERS = 20;

/** `tile.mount("Panel")`, the event's name, as a program writes it: `tile.mount(Panel)`. */
const shownTileEvent = (name: string): string => name.replace(/\("(.*)"\)$/, "($1)");

function collectMountedTiles(root: TileNode): Set<string> {
  const out = new Set<string>();
  const visit = (n: TileNode | null | undefined): void => {
    if (!n || typeof n !== "object") return;
    for (const name of tileNames(n)) out.add(name);
    const children = (n as { children?: TileNode[] }).children;
    if (Array.isArray(children)) for (const c of children) visit(c);
  };
  visit(root);
  return out;
}

/**
 * Follows the user tiles of `app` on and off the screen, for the reducers on their `tile.mount` and
 * `tile.unmount`, which `fire` runs by the event's name. Answers what each render hands the tree it
 * rendered.
 *
 * That fires `tile.mount` for each user tile on screen that has not had it, in tree order, then
 * `tile.unmount` for each that had it and has left, in the previous render's tree order. A reducer
 * these run renders at once, and that render fires what its changes owe in turn. Each event fires
 * only while the newest render still owes it.
 */
export function trackTileEvents(
  app: AppShape,
  fire: (name: string) => void,
): (tree: TileNode | null) => void {
  /** The user tiles whose `tile.mount` has fired and whose `tile.unmount` has not since. */
  const announced = new Set<string>();
  /** The user tiles the newest render put on screen. */
  let onScreen = new Set<string>();
  /**
   * The user tiles a render owes an event and has yet to fire it for. A render a reducer starts
   * leaves them to the render that owes them, so the reducers on one event all run before those of
   * any tile that render still owes.
   */
  const pending = new Set<string>();
  /**
   * The events whose reducers are running, outermost first. Each reducer renders at once, and that
   * render fires its own events inside it, so the length is how many renders in a row those
   * reducers have started.
   */
  const chain: string[] = [];
  /**
   * Set by the render that would make the chain longer than the limit, and cleared once the chain
   * has unwound. Meanwhile the reducers already running finish, but their renders run no `tile.*`
   * reducer, so an event with several reducers cannot start a fresh chain from each.
   */
  let stopped = false;

  const awaited = (event: string): boolean =>
    app.reducers.some((r) => r.event.kind === "lifecycle" && r.event.name === event);

  const run = (event: string): void => {
    if (!awaited(event)) return;
    chain.push(event);
    try {
      fire(event);
    } finally {
      chain.pop();
      if (chain.length === 0) stopped = false;
    }
  };

  const reportStopped = (event: string): void => {
    if (!awaited(event)) return;
    const running = [...chain, event].map(shownTileEvent).join(" -> ");
    console.error(
      `[kumiki] tile.mount and tile.unmount reducers would start more than ${MAX_TILE_EVENT_RENDERS} renders in a row: ${running} — stopped, ${shownTileEvent(event)} not run`,
    );
  };

  return (tree) => {
    const before = onScreen;
    const now = tree ? collectMountedTiles(tree) : new Set<string>();
    onScreen = now;
    const owed: Array<[mount: boolean, tile: string]> = [];
    for (const tile of now) {
      if (!announced.has(tile) && !pending.has(tile)) owed.push([true, tile]);
    }
    // A tile that had it and is not still owed was on screen in the previous render.
    for (const tile of before) {
      if (announced.has(tile) && !now.has(tile) && !pending.has(tile)) owed.push([false, tile]);
    }
    for (const [, tile] of owed) pending.add(tile);
    const stopping = !stopped && chain.length >= MAX_TILE_EVENT_RENDERS;
    if (stopping) stopped = true;
    // Each runs whatever the ones before it threw: they are owed in this render or never.
    const failed: unknown[] = [];
    for (const [mount, tile] of owed) {
      pending.delete(tile);
      // A reducer before it may have rendered the tile away, or back.
      if (onScreen.has(tile) !== mount) continue;
      if (mount) announced.add(tile);
      else announced.delete(tile);
      const event = `tile.${mount ? "mount" : "unmount"}(${JSON.stringify(tile)})`;
      if (stopping) reportStopped(event);
      else if (!stopped) collectThrows(failed, () => run(event));
    }
    rethrowCollected("tile.mount and tile.unmount reducers threw", failed);
  };
}
