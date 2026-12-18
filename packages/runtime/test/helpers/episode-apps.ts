import type {
  AppShape,
  Episode,
  EpisodeLocalStorage,
  EpisodeLogEntry,
  EpisodeLogger,
  EpisodeMockPolicy,
  EpisodeStep,
  MountedApp,
  ReplayEvent,
  ReplayObserver,
  ReplayReport,
} from "@kumikijs/runtime";
import { createEpisodeLogger, mount, replayEpisodes } from "@kumikijs/runtime";
import { expect, vi } from "vitest";
import { bareApp } from "./app.ts";
import { freshRoot } from "./dom.ts";

/**
 * An app whose `live` map is already populated, which is what replay needs. Its `http` is always
 * set, to no status handlers when the overrides give none, so it passes as a `ReplayApp` as is.
 */
export type ReplayableApp = AppShape & {
  live: Record<string, unknown>;
  http: NonNullable<AppShape["http"]>;
};

/** A bare app plus `overrides`, its `live` map seeded from the slot defaults. */
export function replayableApp(overrides: Partial<AppShape>): ReplayableApp {
  const app = bareApp({ root: () => ({ kind: "text", text: "" }), ...overrides });
  const live: Record<string, unknown> = {};
  for (const [k, m] of Object.entries(app.slots)) live[k] = m.value;
  return { ...app, http: app.http ?? {}, live };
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

/**
 * {@link recordDriven} for a drive whose episodes commit after it returns, such as one whose
 * effects resolve later: waits until `episodes` have committed, then tears the mount down. Hands
 * back the episodes as committed; {@link replayRecorded} reads them back as a log line does.
 */
export async function recordAwaited(
  app: AppShape,
  drive: (mounted: LoggedMount) => void,
  episodes = 1,
): Promise<Episode[]> {
  const mounted = mountLogged(app);
  try {
    drive(mounted);
    await vi.waitFor(() => expect(mounted.logger.list()).toHaveLength(episodes));
    return mounted.logger.list();
  } finally {
    mounted.dispose();
  }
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

/**
 * Replay `episodes` against `app`'s live map, under `mocks`, by default none, stopping after step
 * `untilStep` when given.
 */
export function replayInto(
  app: ReplayableApp,
  episodes: EpisodeLogEntry[],
  observer: ReplayObserver = () => "continue",
  mocks: Record<string, EpisodeMockPolicy> = {},
  untilStep?: number,
): ReplayReport {
  return replayEpisodes({
    app: {
      live: app.live,
      slots: app.slots,
      reducers: app.reducers,
      effects: app.effects,
      caps: app.caps,
      http: app.http,
    },
    episodes,
    mocks,
    observer,
    ...(untilStep !== undefined ? { untilStep } : {}),
  });
}

/** Where {@link replayRecorded} stops: at the first event `at` holds for, or after step `untilStep`. */
export type ReplayStop = { at?: (ev: ReplayEvent) => boolean; untilStep?: number };

/**
 * Replay `recorded`, as it reads back from a log line (a JSON round trip), against `app` under
 * `mocks`, and hand back the report with every event replay made, up to where `stop` says.
 */
export function replayRecorded(
  app: ReplayableApp,
  recorded: readonly Episode[],
  mocks: Record<string, EpisodeMockPolicy> = {},
  stop: ReplayStop = {},
): { report: ReplayReport; events: ReplayEvent[] } {
  const events: ReplayEvent[] = [];
  const log = JSON.parse(JSON.stringify(recorded)) as EpisodeLogEntry[];
  const report = replayInto(
    app,
    log,
    (ev) => {
      events.push(ev);
      return stop.at?.(ev) ? "stop" : "continue";
    },
    mocks,
    stop.untilStep,
  );
  return { report, events };
}

/** What a recorded step and a replayed event of it have in common. */
export type Beat = {
  kind: string;
  name?: string;
  message?: string;
  location?: string | undefined;
  category?: string | undefined;
};

/** A recorded step as a {@link Beat}; a `signal-update`, which replay derives, as none. */
export function stepBeat(s: EpisodeStep): Beat | undefined {
  switch (s.kind) {
    case "reducer":
    case "effect-start":
    case "effect-end":
      return { kind: s.kind, name: s.name };
    case "effect-cancel":
      return { kind: s.kind, name: s.targetId };
    case "panic":
      return { kind: s.kind, message: s.message, location: s.location, category: s.category };
    default:
      return undefined;
  }
}

/** A replayed event as a {@link Beat}; the episode's bounds and a `signal-update` as none. */
export function eventBeat(ev: ReplayEvent): Beat | undefined {
  switch (ev.kind) {
    case "reducer":
    case "effect-start":
    case "effect-end":
    case "effect-cancel":
      return { kind: ev.kind, name: ev.name };
    case "panic":
      return { kind: ev.kind, message: ev.message, location: ev.location, category: ev.category };
    default:
      return undefined;
  }
}

/** The {@link Beat} of each of `items` that has one, in order. */
export const beatsOf = <T>(items: readonly T[], beat: (item: T) => Beat | undefined): Beat[] =>
  items.flatMap((item) => beat(item) ?? []);

/** A beat as `kind name`, or `kind` alone when it names nothing: a sequence reads as a list. */
export const beatLabel = (b: Beat): string =>
  b.name === undefined ? b.kind : `${b.kind} ${b.name}`;

/** Each recorded episode's beats, labelled. */
export const recordedLabels = (episodes: readonly Episode[]): string[][] =>
  episodes.map((ep) => beatsOf(ep.steps, stepBeat).map(beatLabel));

/** The beats replay made for each episode, labelled, in the order the episodes replayed. */
export function replayedLabels(events: readonly ReplayEvent[]): string[][] {
  const byEpisode = new Map<string, string[]>();
  for (const ev of events) {
    const labels = byEpisode.get(ev.episodeId) ?? [];
    byEpisode.set(ev.episodeId, labels);
    const beat = eventBeat(ev);
    if (beat) labels.push(beatLabel(beat));
  }
  return [...byEpisode.values()];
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
