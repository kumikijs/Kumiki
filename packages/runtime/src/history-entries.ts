/** How the history router names the entries of the browser's history, and goes back to one. */
export type HistoryEntries = {
  /** The entry the page is at, or `undefined` where nothing tells it from another. */
  current(): string | undefined;
  /** The state to push an entry with. */
  nextState(): unknown;
  /** The state to replace the current entry with. */
  sameState(): unknown;
  /** Set out for `entry`, whose `popstate` says it is reached; `failed` is called where it cannot be. */
  goTo(entry: string, failed: () => void): void;
};

/** The entries as the Navigation API keys them, whatever wrote them. */
export function keyedEntries(navigation: Navigation): HistoryEntries {
  return {
    current: () => navigation.currentEntry?.key,
    nextState: () => null,
    sameState: () => null,
    goTo(entry, failed) {
      const { committed, finished } = navigation.traverseTo(entry);
      committed?.catch(failed);
      finished?.catch(() => undefined);
    },
  };
}

/** An entry's place among those one router wrote one after another, kept in the entry's state. */
type Place = { run: string; at: number };

const PLACE = "kumikiEntry";

/**
 * The entries of a browser without the Navigation API, numbered in their `history.state` as the
 * router pushes them. An entry something else pushed has no number, and starts a run of its own when
 * the router pushes from it, since nothing says how far it is from the ones before.
 */
export function numberedEntries(): HistoryEntries {
  const place = (): Place | undefined => (history.state as Record<string, Place> | null)?.[PLACE];
  return {
    current() {
      const here = place();
      return here && `${here.run}:${here.at}`;
    },
    nextState() {
      let here = place();
      if (here === undefined) {
        here = { run: Math.random().toString(36).slice(2), at: 0 };
        const state: unknown = history.state;
        if (typeof state === "object") {
          history.replaceState({ ...state, [PLACE]: here }, "");
        }
      }
      return { [PLACE]: { run: here.run, at: here.at + 1 } };
    },
    sameState() {
      const here = place();
      return here === undefined ? null : { [PLACE]: here };
    },
    goTo(entry, failed) {
      const [run, at] = entry.split(":");
      const here = place();
      if (here === undefined || here.run !== run) failed();
      else history.go(Number(at) - here.at);
    },
  };
}
