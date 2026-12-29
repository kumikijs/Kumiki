/** How the history router names the entries of the browser's history, and goes back to one. */
export type HistoryEntries = {
  /** The entry the page is at, or `undefined` where nothing tells it from another. */
  current(): string | undefined;
  /** Add an entry at `url`. */
  push(url: string): void;
  /** Have the entry the page is at be at `url`. */
  replace(url: string): void;
  /**
   * Set out for `entry`, whose `popstate` says it is reached. `failed` is called where it cannot be,
   * and may be called all the same after it has been.
   */
  goTo(entry: string, failed: () => void): void;
  /**
   * The browser has moved: whether it is at `wanted`, the entry it was sent to, if to any. An entry
   * without a name is taken for it, since another script may have given the entry a new state.
   */
  arrived(wanted: string | undefined): boolean;
};

/** The entries as the Navigation API keys them, whatever wrote them. */
export function keyedEntries(navigation: Navigation): HistoryEntries {
  return {
    current: () => navigation.currentEntry?.key,
    push: (url) => history.pushState(null, "", url),
    replace: (url) => history.replaceState(null, "", url),
    goTo(entry, failed) {
      const { committed, finished } = navigation.traverseTo(entry);
      committed?.catch(failed);
      finished?.catch(() => undefined);
    },
    arrived: (wanted) => wanted !== undefined && wanted === navigation.currentEntry?.key,
  };
}

/** An entry's place among those one router wrote one after another, kept in the entry's state. */
type Place = { run: string; at: number };

const PLACE = "kumikiEntry";

/** How long the browser is given to go back to an entry. It says nothing where it cannot. */
const RETURN_LIMIT_MS = 1000;

/** The entries a browser is sure to keep. Past them `history.length` may no longer grow. */
const ENTRIES_KEPT = 50;

const isPlain = (state: unknown): state is Record<string, unknown> | null =>
  state === null ||
  (typeof state === "object" && Object.getPrototypeOf(state) === Object.prototype);

const nameOf = ({ run, at }: Place): string => `${run}:${at}`;

const placeNamed = (entry: string): Place => {
  const [run = "", at] = entry.split(":");
  return { run, at: Number(at) };
};

const numbered = (): Place | undefined => (history.state as Record<string, Place> | null)?.[PLACE];

/** Number the entry the page is at, unless its state is of a kind that has no room for it. */
function number(place: Place): Place {
  const { state } = history;
  if (isPlain(state)) history.replaceState({ ...state, [PLACE]: place }, "");
  return place;
}

/**
 * The entries of a browser without the Navigation API, numbered in their `history.state` as the
 * router pushes them. An entry something else pushed has no number, and starts a run of its own when
 * the router pushes from it, since nothing says how far it is from the ones before.
 */
export function numberedEntries(): HistoryEntries {
  /** The last entry, while the page is still at the one the router pushed. */
  let last: { place: Place; length: number } | undefined;
  /** Another script's push makes the history longer, and its new state for the entry does not. */
  const stillLast = (): boolean => last?.length === history.length && history.length < ENTRIES_KEPT;
  const here = (): Place | undefined =>
    numbered() ?? (last && stillLast() ? number(last.place) : undefined);
  return {
    current() {
      const place = here();
      return place && nameOf(place);
    },
    push(url) {
      const { run, at } = here() ?? number({ run: Math.random().toString(36).slice(2), at: 0 });
      const place = { run, at: at + 1 };
      history.pushState({ [PLACE]: place }, "", url);
      last = { place, length: history.length };
    },
    replace(url) {
      const place = here();
      history.replaceState(place ? { [PLACE]: place } : null, "", url);
    },
    goTo(entry, failed) {
      const from = here();
      const to = placeNamed(entry);
      if (from?.run !== to.run) {
        failed();
        return;
      }
      history.go(to.at - from.at);
      setTimeout(failed, RETURN_LIMIT_MS);
    },
    arrived(wanted) {
      last = undefined;
      if (wanted === undefined) return false;
      return nameOf(numbered() ?? number(placeNamed(wanted))) === wanted;
    },
  };
}
