import type {
  AppShape,
  Episode,
  EpisodeLocalStorage,
  EpisodeLogEntry,
  EpisodeLogger,
  MountedApp,
  ReplayObserver,
  ReplayReport,
} from "@kumikijs/runtime";
import { createEpisodeLogger, mount, replayEpisodes } from "@kumikijs/runtime";
import { bareApp } from "./app.ts";
import { freshRoot } from "./dom.ts";

/** An app whose `live` map is already populated, which is what replay needs. */
export type ReplayableApp = AppShape & { live: Record<string, unknown> };

/** A bare app plus `overrides`, its `live` map seeded from the slot defaults. */
export function replayableApp(overrides: Partial<AppShape>): ReplayableApp {
  const app = bareApp({ root: () => ({ kind: "text", text: "" }), ...overrides });
  const live: Record<string, unknown> = {};
  for (const [k, m] of Object.entries(app.slots)) live[k] = m.value;
  return { ...app, live };
}

/** A mount with an episode logger. `dispose` tears it down and takes its root out of the page. */
export type LoggedMount = {
  logger: EpisodeLogger;
  /** The element the app is mounted on, to find its controls by. */
  root: HTMLElement;
  dispatch: MountedApp["_dispatch"];
  dispose: () => void;
};

/** Mount `app` on a fresh root with `logger`, by default one that keeps 10 episodes. */
export function mountLogged(
  app: AppShape,
  logger: EpisodeLogger = createEpisodeLogger({ memoryMax: 10 }),
): LoggedMount {
  const root = freshRoot();
  const mounted = mount(app, root, { episodeLogger: logger });
  return {
    logger,
    root,
    dispatch: (app as MountedApp)._dispatch,
    dispose: () => {
      mounted.dispose();
      root.remove();
    },
  };
}

/** What {@link throwingLogger} throws, as a host's episode sink that went offline would. */
export const SINK_DOWN = "episode sink offline";

/**
 * An episode logger whose `method` does its work and then throws {@link SINK_DOWN}, each time
 * `when` holds for what it was handed. With `before`, it throws in place of the work instead.
 * `logger` is the logger it wraps, by default a built-in one.
 */
export function throwingLogger<M extends keyof EpisodeLogger>(
  method: M,
  when: (...args: Parameters<EpisodeLogger[M]>) => boolean,
  {
    before = false,
    logger = createEpisodeLogger(),
  }: { before?: boolean; logger?: EpisodeLogger } = {},
): EpisodeLogger {
  const work = logger[method] as (...args: Parameters<EpisodeLogger[M]>) => unknown;
  const throwing = (...args: Parameters<EpisodeLogger[M]>): unknown => {
    if (before && when(...args)) throw new Error(SINK_DOWN);
    const out = work(...args);
    if (!before && when(...args)) throw new Error(SINK_DOWN);
    return out;
  };
  return { ...logger, [method]: throwing };
}

/**
 * Mount `app` with an episode logger, let `drive` work the mount, tear it down, and return what
 * was logged as it reads back from a log line (a JSON round trip).
 */
export function recordDriven(
  app: AppShape,
  drive: (mounted: LoggedMount) => void,
): EpisodeLogEntry[] {
  const mounted = mountLogged(app);
  try {
    drive(mounted);
  } finally {
    mounted.dispose();
  }
  return JSON.parse(JSON.stringify(mounted.logger.list())) as EpisodeLogEntry[];
}

/** {@link recordDriven}, dispatching `reducer` once. */
export function recordDispatch(app: AppShape, reducer: string): EpisodeLogEntry[] {
  return recordDriven(app, ({ dispatch }) => dispatch(reducer, {}));
}

/**
 * An episode logger with a deterministic clock and ids that collects each episode as `onEpisode`
 * is handed it, in the order its trigger began, then hands it to `onHandOver`. `onCommit`, when
 * given, is its `onCommit` hook, handed each episode as it commits.
 */
export function recordingLogger(
  onHandOver?: (ep: Episode) => void,
  onCommit?: (ep: Episode) => void,
): {
  logger: EpisodeLogger;
  handedOver: Episode[];
} {
  const handedOver: Episode[] = [];
  let t = 1000;
  let seq = 0;
  const logger = createEpisodeLogger({
    now: () => ++t,
    idGen: () => `ep_${(seq++).toString().padStart(4, "0")}`,
    onEpisode: (ep) => {
      handedOver.push(ep);
      onHandOver?.(ep);
    },
    ...(onCommit ? { onCommit } : {}),
  });
  return { logger, handedOver };
}

/** Replay `episodes` against `app`'s live map with no mocks. */
export function replayInto(
  app: ReplayableApp,
  episodes: EpisodeLogEntry[],
  observer: ReplayObserver = () => "continue",
): ReplayReport {
  return replayEpisodes({
    app: {
      live: app.live,
      slots: app.slots,
      reducers: app.reducers,
      effects: app.effects,
      caps: app.caps,
    },
    episodes,
    mocks: {},
    observer,
  });
}

/** An in-memory `localStorage` for the episode mirror, and the map behind it. */
export function memoryStorage(): { impl: EpisodeLocalStorage; backing: Map<string, string> } {
  const backing = new Map<string, string>();
  return {
    backing,
    impl: {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      },
      removeItem: (k) => {
        backing.delete(k);
      },
    },
  };
}
