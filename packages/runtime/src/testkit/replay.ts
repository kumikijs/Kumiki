import { seedInitialValues } from "../core/initial.ts";
import { refusedEmitRecord } from "../core/panic.ts";
import { emptyRoute } from "../core/route.ts";
import { refusedWrites } from "../core/slot-write.ts";
import { own } from "../core/types.ts";
import {
  _setPathHelper,
  bindLabel,
  type EffectSpec,
  type EmitRefusal,
  type EnvRead,
  entryKey,
  KumikiPanic,
  type MountedApp,
  type PanicCategory,
  type PanicCauseLink,
  type PanicRecord,
  type PathGap,
  panicInfo,
  type ReducerSpec,
  type RefinementNaming,
  type RefusedWrite,
  reportRejectedBatch,
  slotAccepts,
  userPanicInfo,
  valueEqual,
} from "../core.ts";
import { noReducerNamed, noSlotNamed } from "../dispatch-check.ts";
import {
  CLAIMS_START_AT_EMIT,
  DROPS_EMITS,
  handlerForStatus,
  isGatedCap,
  reducersReached,
  resultPayload,
  type StatusHandlers,
  standInValue,
  statusHandler,
} from "../effects.ts";
import { withEnvReplay } from "../env-replay.ts";
import type { SkipReason } from "../episode.ts";
import { writtenValues } from "../joined-writes.ts";
import { leftToThePage, standardEffectCap } from "../standard-effects.ts";
import { hiddenAsIn, holdsVolatileText } from "../volatile-text.ts";
import type {
  EpisodeBindStep,
  EpisodeLogEntry,
  EpisodeMockPolicy,
  EpisodeReducerStep,
  EpisodeStepLite,
} from "./episode-log.ts";
import { sameValue } from "./same-value.ts";

export type SlotMetaLike = {
  value: unknown;
  refine?: (v: unknown) => boolean;
  volatile?: boolean;
} & RefinementNaming;

export type ReplayApp = {
  live: Record<string, unknown>;
  slots: Record<string, SlotMetaLike>;
  reducers: ReducerSpec[];
  effects: Record<string, Pick<EffectSpec, "errOf" | "cap" | "policy" | "httpError" | "stream">>;
  /**
   * What `app.caps` declares. Replay refuses an emit of an effect gated on a capability not
   * listed here, a standard effect by the capability `mount` installs it under. An empty cap and
   * `http.cancel` are not gated, as the live dispatcher does not check them.
   */
  caps: readonly string[];
  /**
   * `app.http`'s status handlers, or `undefined` for a program without `app.http`. A failed result
   * of an effect flagged `httpError` carrying a status one of them names reaches that reducer
   * besides the effect's own `.err` reducers, as it does live. Required, so that each caller
   * building a `ReplayApp` passes it on.
   */
  http: StatusHandlers | undefined;
  /** As a mounted app's; a reducer-test sets it for the reducers it runs. */
  _running?: MountedApp["_running"];
};

/**
 * A recorded failure the run handed the reducer `app.http` names for its status, which the program
 * no longer routes there: its effect is not flagged `httpError`.
 */
export type UnroutedResult = { effect: string; reducer: string };

type MissingEntryReducer = {
  /** The name the log gives the entry reducer; absent when the log gives none. */
  reducer?: string;
  message: string;
};

/**
 * The most reducers one effect chain runs in a replayed episode or a mocked reducer-test, the one
 * that starts it included. Each mocked result is delivered at once, so a chain whose reducers keep
 * emitting would otherwise never return.
 */
export const CHAIN_LIMIT = 10000;

/** A chain stopped at {@link CHAIN_LIMIT} with `reducer` still to run, and how that reads. */
export type ChainCut = { reducer: string; message: string };

export function chainCut(reducer: string): ChainCut {
  const running = `effect chain still running after ${CHAIN_LIMIT} reducers`;
  return { reducer, message: `${running} — stopped, "${reducer}" not run` };
}

export type ReplayEvent =
  | {
      kind: "episode-start";
      episodeId: string;
      trigger: { kind: string; target?: string; payload?: unknown };
      /**
       * The entry reducer, when it is an `.ok` / `.err` reducer whose value the log does not carry: it runs with no `$1`.
       */
      entryResultMissing?: string;
      /**
       * The entry reducer, a status handler, and the effect whose recorded failure it ran on, which
       * no longer reaches it: replay takes the bootstrap to have entered on that failure.
       */
      entryResultUnrouted?: UnroutedResult;
      /**
       * Why the episode is not replayed: the program has no reducer by its entry reducer's name, or
       * the log gives it none; or a bind write names a slot the program does not declare, or none,
       * or shares its episode with a reducer step.
       */
      entryReducerMissing?: MissingEntryReducer;
      /**
       * The effect of each `app.init` emit an `ssr.hydrate` bootstrap recorded no outcome for: an
       * `effect-start` with no `effect-end` or `effect-cancel`, which only a trimmed or hand-edited
       * log has. The reducers its result reached do not run.
       */
      initResultsMissing?: string[];
      /**
       * The log holds a page's copy of a bootstrap, without the values its reducers ran on: no
       * reducer runs, and each write the log recorded is made as it was.
       */
      takenAsRecorded?: true;
    }
  | {
      kind: "reducer";
      episodeId: string;
      stepIndex: number;
      name: string;
      slotDiffs: { name: string; before: unknown; after: unknown }[];
      /** A slot's refinement refused a write, so none of the run's was made. */
      refused?: true;
      /**
       * Where this body's environment reads came from.
       */
      env?: EnvDrift;
    }
  | {
      kind: "bind";
      episodeId: string;
      stepIndex: number;
      /** The bind path the control wrote to, as `data-kumiki-bind` names it (`rows[0].title`). */
      name: string;
      /** What the control wrote there, by the last write where several joined into the step. */
      value: unknown;
      slotDiffs: { name: string; before: unknown; after: unknown }[];
      /** The program's refinement refused `value`, so the slot kept what it held before it. */
      refused?: true;
    }
  | {
      kind: "effect-start";
      episodeId: string;
      stepIndex: number;
      name: string;
      args: unknown;
    }
  | {
      kind: "effect-end";
      episodeId: string;
      stepIndex: number;
      name: string;
      outcome: "ok" | "err" | null;
      value: unknown;
      /**
       * Where `outcome` and `value` came from. `ignored`: nowhere, as an `ignore` mock or no mock
       * asks; `missing`: nowhere, because a `from-log` mock found no recorded result left.
       */
      source: "from-log" | "fixed" | "ignored" | "missing";
    }
  /**
   * An emit's `effect-start` released with no result: a refused emit's, under a policy that claimed
   * it at the emit, or one the log recorded a cancel for in place of a result, which a `from-log`
   * mock answers with that cancel.
   */
  | { kind: "effect-cancel"; episodeId: string; stepIndex: number; name: string }
  /** An emit for which the run's policy sent nothing, as the log recorded it. */
  | {
      kind: "effect-skip";
      episodeId: string;
      stepIndex: number;
      name: string;
      args: unknown;
      reason: SkipReason;
    }
  | { kind: "signal-update"; episodeId: string; stepIndex: number; dirty: string[] }
  | {
      kind: "panic";
      episodeId: string;
      stepIndex: number;
      message: string;
      /** Propagate root-cause fields so the replay CLI can render them. */
      location?: string;
      stack?: string;
      cause?: PanicCauseLink[];
      category?: PanicCategory;
    }
  | {
      kind: "episode-end";
      episodeId: string;
      /** The chain was still running at {@link CHAIN_LIMIT} reducers, and was stopped there. */
      chainCut?: ChainCut;
      /**
       * The `app.init` results, as `<effect>.<outcome>`, that reach a reducer and that replay
       * handed to none: the bootstrap replayed from its entry reducer alone, and no `from-log`
       * emit took them.
       */
      initResultsNotReplayed?: string[];
      /**
       * Failures a `from-log` mock answered with that the run handed the reducer `app.http` names
       * for their status, which replay handed none: the log ran that reducer more often than
       * replay did.
       */
      resultsUnrouted?: UnroutedResult[];
      /** The render panics the log recorded, which replay, rendering nothing, cannot make again. */
      renderPanics?: RecordedRenderPanic[];
    };

/** A recorded render panic, `at` the tile it names or, from an older log, the phase it was in. */
export type RecordedRenderPanic = { message: string; at: string; handled: boolean };

export type ReplayObserver = (event: ReplayEvent) => "continue" | "stop";

export type EnvDrift = {
  /** Reads with no recorded answer left; the live source was used instead. */
  live: number;
  /** Recorded answers the replayed bodies never asked for. */
  unused: number;
  /** Entries in the log that were not well-formed reads, and were rejected. */
  malformed: number;
};

export type ReplayReport = {
  panics: {
    episodeId: string;
    message: string;
    /** Keep root-cause fields on the aggregate report too. Optional for back-compat with older callers. */
    location?: string;
    stack?: string;
    cause?: PanicCauseLink[];
    category?: PanicCategory;
  }[];
  /**
   * Effect emits whose `.err` outcome had no `.err` reducer to catch.
   */
  unhandledErrors: { episodeId: string; effect: string }[];
  /** Step index at which `--until-step` interrupted the run, or `null` if all episodes finished. */
  stoppedAt: number | null;
  finalSlots: Record<string, unknown>;
  /** Environment-read provenance, summed over every replayed reducer body. */
  envDrift: EnvDrift;
  /** Episodes whose entry reducer's recorded result was not in the log. */
  entryResultsMissing: { episodeId: string; reducer: string }[];
  /** Emits a `from-log` mock found no recorded result left for, one entry for each. */
  fromLogResultsMissing: { episodeId: string; effect: string }[];
  /** `app.init` emits with no recorded outcome, as `episode-start`'s `initResultsMissing` names. */
  initResultsMissing: { episodeId: string; effect: string }[];
  /** `app.init` results handed to no reducer, as `episode-end`'s `initResultsNotReplayed` names. */
  initResultsNotReplayed: { episodeId: string; result: string }[];
  /**
   * Recorded failures the run routed to a status handler that the program no longer routes there,
   * as `episode-start`'s `entryResultUnrouted` and `episode-end`'s `resultsUnrouted` name them.
   */
  resultsUnrouted: ({ episodeId: string } & UnroutedResult)[];
  /**
   * Episodes not replayed, for the reasons `episode-start`'s `entryReducerMissing` gives.
   */
  entryReducersMissing: ({ episodeId: string } & MissingEntryReducer)[];
  /**
   * Episodes whose effect chain was stopped at {@link CHAIN_LIMIT}, as `episode-end`'s `chainCut`
   * gives them; one replay stopped before its `episode-end` is here too.
   */
  chainsCut: ({ episodeId: string } & ChainCut)[];
  /** Episodes whose writes were made as recorded, as `episode-start`'s `takenAsRecorded` says. */
  takenAsRecorded: string[];
  /**
   * Episodes replay ran: every one it reached, up to and including the one `untilStep` stopped in, but those in `entryReducersMissing` and `takenAsRecorded`.
   */
  replayed: number;
};

export function seedRoute(live: Record<string, unknown>): void {
  if (!("route" in live)) live.route = emptyRoute();
}

/** Reset `app.live` to the slot defaults (hermetic start). */
export function resetLiveFromSlots(app: ReplayApp): void {
  for (const k of Object.keys(app.live)) delete app.live[k];
  seedInitialValues(app.live, app.slots);
  seedRoute(app.live);
}

/** What the log recorded for one emit of an effect: its result, or a cancel in place of one. */
type RecordedOutcome =
  | { kind: "result"; result: "ok" | "err"; value: unknown }
  | { kind: "cancelled" };

/**
 * One emit of an effect as the log recorded it: the input its `effect-start` carried, as the log
 * keeps it, and what the run recorded for it. `input` is absent when the log has no
 * `effect-start` for the emit or kept no `args` on it, and `outcome` when it recorded nothing.
 * `startedAt` and `endedAt` are the indexes, among the episode's steps, of its `effect-start` and
 * of the step that recorded its outcome.
 */
type RecordedEmit = {
  input?: { value: unknown };
  outcome?: RecordedOutcome;
  startedAt?: number;
  endedAt?: number;
  spent: boolean;
};

/** `value` as the log keeps it, which writes each step as JSON. */
function asLogged(value: unknown): unknown {
  const text = JSON.stringify(value);
  return text === undefined ? undefined : JSON.parse(text);
}

/**
 * The emits `ep` recorded of each effect, in the order of their `effect-start` steps, each with its
 * outcome: the result an `effect-end` carried, or an `effect-cancel` naming the effect, which the
 * run recorded in place of a result for an emit it released first, as when a newer emit replaced a
 * `debounce` timer or disposing the app cancelled a launch. An outcome goes to the `effect-start`
 * its `answers` names, or else to the earliest of its effect still waiting for one; with none left
 * to take it, it is an emit of its own. The cancel an `http.cancel` emit records names an
 * `EffectId`, not an effect, so no emit of an effect is answered with it; one that released
 * nothing can name anything, and is passed over.
 */
function recordedEmits(ep: EpisodeLogEntry): Map<string, RecordedEmit[]> {
  const emits = new Map<string, RecordedEmit[]>();
  const of = (name: string): RecordedEmit[] => {
    const list = emits.get(name) ?? [];
    emits.set(name, list);
    return list;
  };
  // Per effect, the emits with an `effect-start`, which `answers` counts among.
  const started = new Map<string, RecordedEmit[]>();
  const answer = (
    name: string,
    outcome: RecordedOutcome,
    endedAt: number,
    answers: unknown,
  ): void => {
    const list = of(name);
    const named = typeof answers === "number" ? started.get(name)?.[answers] : undefined;
    const open =
      named && named.outcome === undefined ? named : list.find((e) => e.outcome === undefined);
    if (open) Object.assign(open, { outcome, endedAt });
    else list.push({ outcome, endedAt, spent: false });
  };
  for (const [at, s] of ep.steps.entries()) {
    if (s.kind === "effect-start") {
      const input = Object.hasOwn(s, "args") ? { value: asLogged(s.args) } : undefined;
      const emit: RecordedEmit = { ...(input ? { input } : {}), startedAt: at, spent: false };
      of(s.name).push(emit);
      const ofName = started.get(s.name) ?? [];
      started.set(s.name, ofName);
      ofName.push(emit);
    } else if (s.kind === "effect-end") {
      answer(s.name, { kind: "result", result: s.result, value: s.value }, at, s.answers);
    } else if (s.kind === "effect-cancel" && s.released !== false) {
      answer(s.targetId, { kind: "cancelled" }, at, s.answers);
    }
  }
  return emits;
}

/** How many of `emits`, from the first, it takes to reach the `used`th result among them. */
function pastResults(emits: readonly RecordedEmit[], used: number): number {
  let results = 0;
  for (const [i, e] of emits.entries()) {
    if (e.outcome?.kind !== "result") continue;
    results++;
    if (results === used) return i + 1;
  }
  return emits.length;
}

/**
 * The first of `emits` not spent yet whose recorded input is `input`, as the log keeps it, now
 * spent. One the log kept no input for matches any, and so does a text the log hides.
 */
function takeRecorded<E extends Pick<RecordedEmit, "input" | "spent">>(
  emits: readonly E[] | undefined,
  input: unknown,
): E | undefined {
  const logged = asLogged(input);
  const match = emits?.find(
    (e) =>
      !e.spent &&
      (e.input === undefined || valueEqual(e.input.value, hiddenAsIn(logged, e.input.value))),
  );
  if (match) match.spent = true;
  return match;
}

/**
 * Tells the emits that the server left to the page, one at a time, `logged` being those it ran: by
 * what they gave the effect, or any emit of an effect that it ran for none.
 */
function emitsLeft(
  ep: EpisodeLogEntry,
  logged: ReadonlyMap<string, unknown>,
): (effect: string, input: unknown) => boolean {
  const left = new Map<string, Pick<RecordedEmit, "input" | "spent">[]>();
  for (const { effect, args } of ep.deferred ?? []) {
    const ofEffect = left.get(effect) ?? [];
    left.set(effect, ofEffect);
    ofEffect.push({ ...(args ? { input: { value: asLogged(args[0]) } } : {}), spent: false });
  }
  return (effect, input) =>
    takeRecorded(left.get(effect), input) !== undefined ||
    (left.has(effect) && !logged.has(effect));
}

/** An emit the log has an `effect-skip` for. */
type RecordedSkip = Pick<RecordedEmit, "input" | "spent"> & { reason: SkipReason };

/**
 * Takes the emits for which the run's policy sent nothing, one at a time: with the reason the log
 * gives, with none where the log only lacks the `effect-start`, or null for an emit that ran.
 *
 * Without an `effect-skip`, those of an effect are as many as its emits in `ep`'s `reducer` steps
 * exceed its `effect-start` steps. The program's policy decides, as a log trimmed of an
 * `effect-start` reads the same.
 */
function droppedEmits(
  app: ReplayApp,
  ep: EpisodeLogEntry,
): (effect: string, input: unknown) => { reason?: SkipReason } | null {
  const skips = new Map<string, RecordedSkip[]>();
  const unrecorded = new Map<string, number>();
  const count = (name: string, by: number): void => {
    unrecorded.set(name, (unrecorded.get(name) ?? 0) + by);
  };
  for (const s of ep.steps) {
    if (s.kind === "reducer") for (const name of s.emits ?? []) count(name, 1);
    if (s.kind === "effect-start" || s.kind === "effect-skip") count(s.name, -1);
    if (s.kind !== "effect-skip") continue;
    const ofName = skips.get(s.name) ?? [];
    skips.set(s.name, ofName);
    const input = Object.hasOwn(s, "args") ? { input: { value: asLogged(s.args) } } : {};
    ofName.push({ ...input, reason: s.reason, spent: false });
  }
  return (effect, input) => {
    const skip = takeRecorded(skips.get(effect), input);
    if (skip) return { reason: skip.reason };
    const policy = own(app.effects, effect)?.policy;
    const left = unrecorded.get(effect) ?? 0;
    if (left <= 0 || !policy || !DROPS_EMITS[policy.kind]) return null;
    count(effect, -1);
    return {};
  };
}

/**
 * Where a recorded result sits: its `effect-end`'s index among the episode's steps, and among its
 * effect's `effect-end`s.
 */
type ResultAt = { effect: string; at: number; nth: number };

/**
 * What the entry reducer runs on: the payload its trigger recorded, or the recorded result of its
 * effect and outcome, and where that result sits; `undefined` when the log lacks that result. A
 * status handler that ran on a failure the program no longer routes to it takes that failure, which
 * `unrouted` names.
 */
function entryPayload(
  app: ReplayApp,
  ep: EpisodeLogEntry,
  entry: ReducerSpec,
  firstRed: EpisodeStepLite,
): { payload: Record<string, unknown>; result?: ResultAt; unrouted?: string } | undefined {
  const recorded = ep.trigger.payload;
  if (recorded !== null && typeof recorded === "object" && !Array.isArray(recorded)) {
    return { payload: recorded as Record<string, unknown> };
  }
  const event = entry.event;
  const declared =
    event.kind === "effect" &&
    lastResultBefore(ep, firstRed, (s) => s.name === event.effect && s.result === event.outcome);
  // A reducer `app.http` names for a status also runs on a failed result of a flagged effect
  // carrying that status, whatever event it is declared on, so the result a bootstrap it opens
  // holds can be any such effect's.
  const routed =
    declared ||
    lastResultBefore(
      ep,
      firstRed,
      (s) => s.result === "err" && statusHandler(app, s.name, s.value) === entry.name,
    );
  // A run that routed every failure by its status entered such a bootstrap on any failure carrying
  // that status, which the program no longer routes there when no result above reaches it.
  const unrouted =
    !routed &&
    lastResultBefore(
      ep,
      firstRed,
      (s) => s.result === "err" && handlerForStatus(app.http, s.value) === entry.name,
    );
  const taken = routed || unrouted;
  if (!taken) {
    return event.kind === "effect" || isStatusHandler(app.http, entry.name)
      ? undefined
      : { payload: {} };
  }
  const { step, at, nth } = taken;
  const value = standInValue(app.effects[step.name], step.result, step.value);
  const start = ep.steps.find(
    (s): s is EffectStartStep => s.kind === "effect-start" && s.name === step.name,
  );
  const handed = resultPayload(entry, { effect: step.name, value, input: start?.args });
  return {
    // A log trimmed of the start does not say what the effect was emitted with.
    payload: start || event.kind !== "effect" ? handed : { $1: value },
    result: { effect: step.name, at, nth },
    ...(unrouted ? { unrouted: step.name } : {}),
  };
}

/** How many times `ep` records `reducer` running: its `reducer` steps, and its `panic` steps. */
function recordedRuns(ep: EpisodeLogEntry, reducer: string): number {
  return ep.steps.filter((s) => namesItsReducer(s) && s.name === reducer).length;
}

/** A reducer to run, and what to hand it. */
type Job = { reducer: ReducerSpec; payload: Record<string, unknown> };

/** One `app.init` emit of a bootstrap, and the reducers its result reaches. */
type InitEmit = { effect: string; recorded: RecordedEmit; reached: Job[] };

/**
 * An `ssr.hydrate` bootstrap's `app.init` emits, in the order the log recorded their outcomes,
 * those it recorded none for last. Each result reaches the reducers the program now declares on it,
 * as `$1`, with the input of the `effect-start` {@link recordedEmits} pairs it with as `$2`. They
 * are the emits whose `effect-start` the log recorded ahead of `before`, the bootstrap's entry step
 * or, with none, its end: the server pass starts every `app.init` emit before any result arrives,
 * and a reducer's emits after that reducer.
 */
function appInitEmits(
  app: ReplayApp,
  logged: Map<string, RecordedEmit[]>,
  before: number,
): InitEmit[] {
  const inits: InitEmit[] = [];
  for (const [effect, emits] of logged) {
    for (const emit of emits) {
      if (emit.startedAt === undefined || emit.startedAt >= before) continue;
      const { outcome, input } = emit;
      if (outcome?.kind !== "result") {
        inits.push({ effect, recorded: emit, reached: [] });
        continue;
      }
      const value = standInValue(app.effects[effect], outcome.result, outcome.value);
      const result = { effect, value, input: input?.value };
      const reached = reducersReached(app, effect, outcome.result, value);
      inits.push({
        effect,
        recorded: emit,
        reached: reached.map((reducer) => ({
          reducer,
          payload: resultPayload(reducer, result),
        })),
      });
    }
  }
  const ended = (e: RecordedEmit) => e.endedAt ?? Number.POSITIVE_INFINITY;
  return inits.sort((a, b) => ended(a.recorded) - ended(b.recorded));
}

/** Whether `http` names `reducer` for some status, so only a failed result reaches it. */
function isStatusHandler(http: StatusHandlers | undefined, reducer: string): boolean {
  return http !== undefined && [http.on401, http.on403, http.on5xx].includes(reducer);
}

type EffectStartStep = Extract<EpisodeStepLite, { kind: "effect-start" }>;
type EffectEndStep = Extract<EpisodeStepLite, { kind: "effect-end" }>;

/**
 * The last `effect-end` ahead of `firstRed` that `matches`, its index among the episode's steps,
 * and how many of its effect's `effect-end`s come before it; a `from-log` mock of that effect goes
 * on after it.
 */
function lastResultBefore(
  ep: EpisodeLogEntry,
  firstRed: EpisodeStepLite,
  matches: (s: EffectEndStep) => boolean,
): { step: EffectEndStep; at: number; nth: number } | undefined {
  const seen = new Map<string, number>();
  let found: { step: EffectEndStep; at: number; nth: number } | undefined;
  for (const [at, s] of ep.steps.entries()) {
    if (s === firstRed) break;
    if (s.kind !== "effect-end") continue;
    const nth = seen.get(s.name) ?? 0;
    seen.set(s.name, nth + 1);
    if (matches(s)) found = { step: s, at, nth };
  }
  return found;
}

/**
 * Why the live dispatcher refuses an emit of `name`, or `undefined` when it dispatches it. A
 * standard effect the program's table lacks is checked under the capability `mount` installs it
 * under, since replay installs none.
 */
function refusalOf(app: ReplayApp, name: string): EmitRefusal | undefined {
  const cap = Object.hasOwn(app.effects, name) ? app.effects[name]?.cap : standardEffectCap(name);
  if (cap === undefined) return { category: "effect" };
  if (!isGatedCap(cap) || app.caps.includes(cap)) return undefined;
  return { category: "capability", cap };
}

/** Whether `r` runs on `app.error`. */
export function isAppErrorReducer(r: ReducerSpec): boolean {
  return r.event.kind === "lifecycle" && r.event.name === "app.error";
}

/** A `reducer` step, or a `panic` step that names the reducer whose body threw. */
type EntryStep = EpisodeReducerStep | (EpisodeStepLite & { kind: "panic"; name: string });

/** Whether `s` is an entry step whose `name` replay can look the reducer up by. */
function namesItsReducer(s: EpisodeStepLite | undefined): s is EntryStep {
  return (s?.kind === "reducer" || s?.kind === "panic") && typeof s.name === "string";
}

/** The end of `ep`, with what its log holds that replay did not make again. */
function episodeEnd(
  ep: EpisodeLogEntry,
  report: Omit<ReplayEpisodeEnd, "kind" | "episodeId" | "renderPanics"> = {},
): ReplayEpisodeEnd {
  const renderPanics = ep.steps.flatMap((s): RecordedRenderPanic[] =>
    s.kind === "panic" && s.category === "tile-render"
      ? [{ message: s.message, at: s.tile ?? s.location ?? "render", handled: s.handled === true }]
      : [],
  );
  return {
    kind: "episode-end",
    episodeId: ep.id,
    ...report,
    ...(renderPanics.length > 0 ? { renderPanics } : {}),
  };
}

type ReplayEpisodeEnd = Extract<ReplayEvent, { kind: "episode-end" }>;

export function executeEpisode(
  app: ReplayApp,
  ep: EpisodeLogEntry,
  mocks: Record<string, EpisodeMockPolicy>,
  observer: ReplayObserver,
  stepCounter: { n: number },
  untilStep: number | undefined,
  // Accumulated across episodes by the caller, for the same reason `stepCounter` is: every `return` below would otherwise have to carry it.
  envDrift: EnvDrift,
): {
  panics: {
    message: string;
    location?: string;
    stack?: string;
    cause?: PanicCauseLink[];
    category?: PanicCategory;
  }[];
  unhandledErrors: { effect: string }[];
  /** The episode's chain, when it was stopped at {@link CHAIN_LIMIT}. */
  cut?: ChainCut;
  stopped: boolean;
} {
  const panics: {
    message: string;
    location?: string;
    stack?: string;
    cause?: PanicCauseLink[];
    category?: PanicCategory;
  }[] = [];
  const unhandledErrors: { effect: string }[] = [];

  // A refinement cannot judge a text the log hides, so a batch that writes one to a volatile slot
  // is refused where the run's was, by `ranRefused`.
  const writeSlots = (
    reducerName: string,
    res: { slots?: Record<string, unknown>; rejected?: RefusedWrite[] } | undefined,
    ranRefused: boolean,
  ): { name: string; before: unknown; after: unknown }[] | null => {
    const written = Object.entries(res?.slots ?? {}).map(([slot, value]) => ({ slot, value }));
    const rejected = res?.rejected ?? [];
    const isHidden = ({ slot, value }: RefusedWrite): boolean =>
      app.slots[slot]?.volatile === true && holdsVolatileText(value);
    const judged = written.filter((write) => !isHidden(write));
    const refused = refusedWrites(
      {
        slots: Object.fromEntries(judged.map(({ slot, value }) => [slot, value])),
        rejected: rejected.filter((write) => !isHidden(write)),
      },
      app.slots,
    );
    if (refused.length > 0) {
      reportRejectedBatch(reducerName, refused, app.slots);
      return null;
    }
    if (ranRefused && [...written, ...rejected].some(isHidden)) return null;
    const diffs: { name: string; before: unknown; after: unknown }[] = [];
    for (const { slot: name, value: after } of written) {
      const before = app.live[name];
      app.live[name] = after;
      if (!sameValue(before, after)) diffs.push({ name, before, after });
    }
    return diffs;
  };

  // Stop signal is shared with the caller (untilStep) AND the observer return.
  const emit = (ev: ReplayEvent): boolean => {
    if (ev.kind !== "episode-start" && ev.kind !== "episode-end") {
      stepCounter.n += 1;
      (ev as { stepIndex: number }).stepIndex = stepCounter.n;
    }
    const verdict = observer(ev);
    if (verdict === "stop") return true;
    if (
      ev.kind !== "episode-start" &&
      ev.kind !== "episode-end" &&
      untilStep !== undefined &&
      stepCounter.n >= untilStep
    ) {
      return true;
    }
    return false;
  };

  if (ep.withheld) {
    const stopped = takeAsRecorded(app, ep, emit, { panics, unhandledErrors });
    return { panics, unhandledErrors, stopped };
  }

  // The entry step: the first `reducer` step, or the first `panic` step naming the reducer whose
  // body threw (one with no `name` is a capability refusal or a render panic, a boundary's
  // included). A `reducer` step always names one, so a log line that lost its `name` is reported
  // below, not passed over as no entry at all; and only an `ssr.hydrate` bootstrap or a bound
  // control's write opens without one, so any other episode lacking it is too.
  const entryAt = ep.steps.findIndex((s) => s.kind === "reducer" || namesItsReducer(s));
  const entryStep: EpisodeStepLite | undefined = ep.steps[entryAt];
  const binds = ep.steps.filter((s): s is EpisodeBindStep => s.kind === "bind");
  const firstRed = namesItsReducer(entryStep) ? entryStep : undefined;
  const entry = firstRed && app.reducers.find((r) => r.name === firstRed.name);
  // Reported, not skipped: an episode nothing ran raises no panic, so a rename would pass every check.
  let entryReducerMissing: MissingEntryReducer | undefined;
  if (entryStep !== undefined && binds.length > 0) {
    // The live runtime opens a bind write's episode with nothing else in it.
    const at = ep.steps.findIndex((s) => s.kind === "bind");
    entryReducerMissing = { message: `bind step ${at + 1} shares its episode with a reducer step` };
  } else if (firstRed && !entry) {
    const declared = app.reducers.map((r) => r.name);
    entryReducerMissing = {
      reducer: firstRed.name,
      message: noReducerNamed(firstRed.name, declared),
    };
  } else if (entryStep !== undefined && !firstRed) {
    entryReducerMissing = { message: `reducer step ${entryAt + 1} has no name` };
  } else if (binds.length > 0) {
    entryReducerMissing = unwritableBind(ep, app);
  } else if (entryStep === undefined && ep.trigger.kind !== "ssr.hydrate") {
    entryReducerMissing = { message: "no reducer step" };
  }
  const entryIn = firstRed && entry ? entryPayload(app, ep, entry, firstRed) : { payload: {} };
  // Reported rather than inferred: a trimmed or hand-edited log that
  // lost the value would otherwise read as a reducer that panics on its own.
  const entryResultMissing = entryIn === undefined ? entry?.name : undefined;
  const entryResultUnrouted =
    entry && entryIn?.unrouted !== undefined
      ? { effect: entryIn.unrouted, reducer: entry.name }
      : undefined;
  // Per effect, the emits the log recorded, which `from-log` mocks answer emits from.
  const logged = recordedEmits(ep);
  const inits =
    ep.trigger.kind === "ssr.hydrate" && entryReducerMissing === undefined
      ? appInitEmits(app, logged, entryAt < 0 ? ep.steps.length : entryAt)
      : [];
  // Reported, as the entry's own result is: the reducers that result reached do not run.
  const initResultsMissing = inits.flatMap(({ effect, recorded }) =>
    recorded.outcome ? [] : [effect],
  );
  const started: ReplayEvent = {
    kind: "episode-start",
    episodeId: ep.id,
    trigger: ep.trigger,
    ...(entryResultMissing !== undefined ? { entryResultMissing } : {}),
    ...(entryResultUnrouted !== undefined ? { entryResultUnrouted } : {}),
    ...(entryReducerMissing !== undefined ? { entryReducerMissing } : {}),
    ...(initResultsMissing.length > 0 ? { initResultsMissing } : {}),
  };
  if (emit(started)) return { panics, unhandledErrors, stopped: true };
  if (entryReducerMissing === undefined && binds.length > 0) {
    return { panics, unhandledErrors, stopped: replayBinds(app, ep, binds, emit, panics) };
  }
  // Nothing to run: an entry reducer the program lacks, one the log does not name, or a bind
  // write replay cannot make, was reported on `started`.
  if (entryReducerMissing !== undefined) {
    emit(episodeEnd(ep));
    return { panics, unhandledErrors, stopped: false };
  }

  // The entry reducer used up its effect's results up to the one it ran on, and a mock goes on
  // after it, past any cancel the log recorded ahead of it.
  if (entryIn?.result) {
    const list = logged.get(entryIn.result.effect) ?? [];
    for (const e of list.slice(0, pastResults(list, entryIn.result.nth + 1))) e.spent = true;
  }
  const isLeft = emitsLeft(ep, logged);
  // Emits a `from-log` mock answers with nothing, as the run's policy did, when the log recorded
  // no emit of their input left.
  const takeDropped = droppedEmits(app, ep);
  // An emit's `effect-start`, then, when `recorded` is the cancel the log has in place of its
  // result, that cancel. Says whether replay stopped there.
  const replayStart = (
    recorded: RecordedOutcome | undefined,
    start: Extract<ReplayEvent, { kind: "effect-start" }>,
  ): boolean =>
    emit(start) ||
    (recorded?.kind === "cancelled" &&
      emit({ kind: "effect-cancel", episodeId: ep.id, stepIndex: 0, name: start.name }));
  /** What the log says of each run of a reducer that replay has yet to make again, in order. */
  const runsLeft = new Map<string, { envReads: EnvRead[]; refused: boolean }[]>();
  for (const s of ep.steps) {
    if ((s.kind !== "reducer" && s.kind !== "panic") || s.name === undefined) continue;
    const left = runsLeft.get(s.name) ?? [];
    left.push({
      envReads: s["env-reads"] ?? [],
      refused: s.kind === "reducer" && s.refused === true,
    });
    runsLeft.set(s.name, left);
  }

  // The steps the live dispatcher writes for an emit it refuses: the panic, then the `app.error`
  // reducers' steps, or, under a policy that claims the `effect-start` at the emit, that start
  // before the panic and the cancel that releases it after. The effect does not run, so no result
  // follows. Says whether replay stopped there.
  const replayRefusal = (
    refused: { effect: string; args?: unknown[] },
    why: EmitRefusal,
    emitter: ReducerSpec,
  ): boolean => {
    const name = refused.effect;
    const policy = Object.hasOwn(app.effects, name) ? app.effects[name]?.policy : undefined;
    const claimed = policy !== undefined && CLAIMS_START_AT_EMIT[policy.kind];
    const at = { episodeId: ep.id, stepIndex: 0, name };
    if (claimed && emit({ kind: "effect-start", ...at, args: refused.args ?? [] })) return true;
    const rec = refusedEmitRecord(name, why);
    const panic = { message: rec.message, location: rec.location, category: rec.category };
    panics.push(panic);
    if (emit({ kind: "panic", episodeId: ep.id, stepIndex: 0, ...panic })) return true;
    // Such a policy launches the emit, and the dispatcher refuses it, once this episode's batch
    // is over. The run told `app.error` then, in an episode of its own, which the log carries and
    // replay replays as it does any other.
    if (claimed) return emit({ kind: "effect-cancel", ...at });
    return tellAppError(emitter, rec, rec.location);
  };

  // A bootstrap's entry reducer ran on one of its `app.init` results, and the server pass ran every
  // reducer those results reached in that one episode, as replay does, spending them. A bootstrap
  // with no entry reducer is one whose results reached none. A log that does not show the entry's
  // result among them, trimmed or written by hand, replays from that reducer alone, as any other
  // episode does, and leaves them for a `from-log` mock.
  const entryResultAt = entryIn?.result?.at;
  const onInit =
    entry === undefined ||
    (entryResultAt !== undefined &&
      inits.some(({ recorded }) => recorded.endedAt === entryResultAt));
  const queue: Job[] =
    entry !== undefined && !onInit
      ? [{ reducer: entry, payload: entryIn?.payload ?? {} }]
      : inits.flatMap(({ reached }) => reached);
  if (onInit) for (const { recorded } of inits) recorded.spent = true;
  // The server pass reported such an `err` as unhandled, whichever way replay runs the bootstrap.
  for (const { effect, recorded, reached } of inits) {
    const failed = recorded.outcome?.kind === "result" && recorded.outcome.result === "err";
    if (failed && reached.length === 0) unhandledErrors.push({ effect });
  }
  // Reported, not passed over, unless a `from-log` emit takes one: the reducers they reach do not
  // run on them.
  const unreplayed = onInit ? [] : inits.filter(({ reached }) => reached.length > 0);
  const taken = new Set<RecordedEmit>();
  const appErrorReducers = app.reducers.filter(isAppErrorReducer);

  let guard = 0;
  const dirtyForEpisode = new Set<string>();
  // The status handler each `from-log` failure would have reached had the run routed it, and the
  // runs of each reducer here, which the log's own runs of that handler are set against. An entry
  // that ran on an unrouted failure is reported on `episode-start`, so its recorded run counts as
  // one whether or not replay runs it.
  const unroutedFailures: UnroutedResult[] = [];
  const runs = new Map<string, number>();
  if (entryResultUnrouted !== undefined && onInit) runs.set(entryResultUnrouted.reducer, 1);

  // The run tells the program's `app.error` reducers about a reducer's panic, and about an emit
  // the dispatcher refuses as the reducer's batch goes out, there and then, inside the episode.
  // A failure of an `app.error` reducer's own is not told to them again, and the server pass that
  // records an `ssr.hydrate` bootstrap tells no one. Says whether replay stopped there.
  function tellAppError(failed: ReducerSpec, rec: PanicRecord, location: string): boolean {
    if (isAppErrorReducer(failed) || ep.trigger.kind === "ssr.hydrate") return false;
    const $event = userPanicInfo(rec, location, ep.id);
    for (const handler of appErrorReducers) {
      if (runReducer(handler, { $event })) return true;
    }
    return false;
  }

  // Runs `reducer` on `payload`: its body, its writes and its emits, each emit's mocked result
  // queuing the reducers it runs. Says whether replay stopped there.
  function runReducer(reducer: ReducerSpec, payload: Record<string, unknown>): boolean {
    runs.set(reducer.name, (runs.get(reducer.name) ?? 0) + 1);
    const recordedRun = runsLeft.get(reducer.name)?.shift();
    const outcome = withEnvReplay(recordedRun?.envReads ?? [], () =>
      reducer.apply(app.live, payload),
    );
    const stepEnv: EnvDrift = {
      live: outcome.env.live,
      unused: outcome.env.unused,
      malformed: outcome.env.malformed,
    };
    envDrift.live += stepEnv.live;
    envDrift.unused += stepEnv.unused;
    envDrift.malformed += stepEnv.malformed;
    const envClean = stepEnv.live === 0 && stepEnv.unused === 0 && stepEnv.malformed === 0;
    if (!outcome.ok) {
      const e = outcome.error;
      const rec = panicInfo(e, "reducer");
      const location = rec.location ?? `reducer "${reducer.name}"`;
      const panicEntry: {
        message: string;
        location?: string;
        stack?: string;
        cause?: PanicCauseLink[];
        category?: PanicCategory;
      } = { message: rec.message, location, category: rec.category };
      if (rec.stack !== undefined) panicEntry.stack = rec.stack;
      if (rec.cause !== undefined) panicEntry.cause = rec.cause;
      panics.push(panicEntry);
      if (
        emit({
          kind: "panic",
          episodeId: ep.id,
          stepIndex: 0,
          message: rec.message,
          location,
          ...(rec.stack !== undefined ? { stack: rec.stack } : {}),
          ...(rec.cause !== undefined ? { cause: rec.cause } : {}),
          category: rec.category,
        })
      ) {
        return true;
      }
      return tellAppError(reducer, rec, `reducer "${reducer.name}"`);
    }
    const res = outcome.value;
    const written = writeSlots(reducer.name, res, recordedRun?.refused === true);
    const diffs = written ?? [];
    for (const d of diffs) dirtyForEpisode.add(d.name);
    if (
      emit({
        kind: "reducer",
        episodeId: ep.id,
        stepIndex: 0,
        name: reducer.name,
        slotDiffs: diffs,
        ...(written === null ? { refused: true as const } : {}),
        ...(envClean ? {} : { env: stepEnv }),
      })
    ) {
      return true;
    }
    if (written === null) return false;
    for (const eEmit of res.emits ?? []) {
      // The page dispatched it once it hydrated, so its result opens an episode of its own.
      const { effect } = eEmit;
      if (
        isLeft(effect, eEmit.args?.[0]) ||
        (ep.trigger.kind === "ssr.hydrate" && leftToThePage(app.effects, effect))
      ) {
        continue;
      }
      const refusal = refusalOf(app, eEmit.effect);
      if (refusal !== undefined) {
        if (replayRefusal(eEmit, refusal, reducer)) return true;
        continue;
      }
      const mock = mocks[eEmit.effect];
      let recorded: RecordedOutcome | undefined;
      if (mock?.policy === "from-log") {
        const match = takeRecorded(logged.get(eEmit.effect), eEmit.args?.[0]);
        if (match) taken.add(match);
        recorded = match?.outcome;
        const dropped = match ? null : takeDropped(eEmit.effect, eEmit.args?.[0]);
        if (dropped) {
          const { reason } = dropped;
          const at = { episodeId: ep.id, stepIndex: 0, name: eEmit.effect };
          const args = eEmit.args ?? [];
          if (reason && emit({ kind: "effect-skip", ...at, args, reason })) return true;
          continue;
        }
      }
      if (
        replayStart(recorded, {
          kind: "effect-start",
          episodeId: ep.id,
          stepIndex: 0,
          name: eEmit.effect,
          args: eEmit.args ?? [],
        })
      ) {
        return true;
      }
      // The run released this emit before it had a result, so nothing follows its cancel.
      if (recorded?.kind === "cancelled") continue;
      // What a stream handed over is in episodes of its own, which replay runs in their turn.
      if (mock?.policy === "from-log" && own(app.effects, effect)?.stream) continue;
      if (!mock || mock.policy === "ignore") {
        if (
          emit({
            kind: "effect-end",
            episodeId: ep.id,
            stepIndex: 0,
            name: eEmit.effect,
            outcome: null,
            value: null,
            source: "ignored",
          })
        ) {
          return true;
        }
        continue;
      }
      let outcome: "ok" | "err";
      let value: unknown;
      let source: "from-log" | "fixed";
      if (mock.policy === "from-log") {
        if (!recorded) {
          if (
            emit({
              kind: "effect-end",
              episodeId: ep.id,
              stepIndex: 0,
              name: eEmit.effect,
              outcome: null,
              value: null,
              source: "missing",
            })
          ) {
            return true;
          }
          continue;
        }
        outcome = recorded.result;
        value = standInValue(app.effects[eEmit.effect], outcome, recorded.value);
        source = "from-log";
      } else {
        outcome = mock.outcome;
        value = standInValue(app.effects[eEmit.effect], outcome, mock.value);
        source = "fixed";
      }
      if (
        emit({
          kind: "effect-end",
          episodeId: ep.id,
          stepIndex: 0,
          name: eEmit.effect,
          outcome,
          value,
          source,
        })
      ) {
        return true;
      }
      const reached = reducersReached(app, eEmit.effect, outcome, value);
      for (const reducer of reached) {
        const result = { effect: eEmit.effect, value, input: eEmit.args?.[0] };
        queue.push({ reducer, payload: resultPayload(reducer, result) });
      }
      const former =
        source === "from-log" && outcome === "err" ? handlerForStatus(app.http, value) : undefined;
      if (former !== undefined && !reached.some((r) => r.name === former)) {
        unroutedFailures.push({ effect: eEmit.effect, reducer: former });
      }
      if (outcome === "err" && reached.length === 0) unhandledErrors.push({ effect: eEmit.effect });
    }
    return false;
  }

  while (queue.length > 0 && guard++ < CHAIN_LIMIT) {
    const job = queue.shift();
    if (!job) break;
    if (runReducer(job.reducer, job.payload)) return { panics, unhandledErrors, stopped: true };
  }
  // Reported, not passed over: what the chain left queued never ran, so the slots it ends on are
  // not where the chain would have ended.
  const cut = queue[0] && chainCut(queue[0].reducer.name);
  // Returned, not only put on `episode-end`: a stop on the `signal-update` ahead of it would
  // otherwise lose a chain that was already cut.
  const cutOf = cut ? { cut } : {};

  if (dirtyForEpisode.size > 0) {
    if (
      emit({
        kind: "signal-update",
        episodeId: ep.id,
        stepIndex: 0,
        dirty: [...dirtyForEpisode],
      })
    ) {
      return { panics, unhandledErrors, ...cutOf, stopped: true };
    }
  }
  const initResultsNotReplayed = unreplayed.flatMap(({ effect, recorded }) =>
    recorded.outcome?.kind === "result" && !taken.has(recorded)
      ? [`${effect}.${recorded.outcome.result}`]
      : [],
  );
  // Reported, not passed over: a log recorded while every failure was routed by its status ran a
  // status handler on such a failure, and the trace would just leave that run out. A handler the
  // log ran no more often than replay did ran here for every failure it had run on.
  const shortOf = new Map<string, number>();
  const resultsUnrouted = unroutedFailures.filter(({ reducer }) => {
    const short = shortOf.get(reducer) ?? recordedRuns(ep, reducer) - (runs.get(reducer) ?? 0);
    shortOf.set(reducer, short - 1);
    return short > 0;
  });
  emit(
    episodeEnd(ep, {
      ...(cut ? { chainCut: cut } : {}),
      ...(initResultsNotReplayed.length > 0 ? { initResultsNotReplayed } : {}),
      ...(resultsUnrouted.length > 0 ? { resultsUnrouted } : {}),
    }),
  );
  return { panics, unhandledErrors, ...cutOf, stopped: false };
}

type ReplayPanic = ReturnType<typeof executeEpisode>["panics"][number];

/**
 * Whether the run handed a failure of `effect` to no reducer. The page's copy of a bootstrap leaves
 * out the status a failure carried, so one a status handler may have taken is taken as handled
 * where the episode ran that handler.
 */
function failedUnhandled(app: ReplayApp, effect: string, ran: ReadonlySet<string>): boolean {
  if (reducersReached(app, effect, "err", undefined).length > 0) return false;
  const { on401, on403, on5xx } = app.http ?? {};
  const byStatus = app.effects[effect]?.httpError ? [on401, on403, on5xx] : [];
  return !byStatus.some((name) => name !== undefined && ran.has(name));
}

/**
 * Make each write `ep` recorded, in the slots the program still declares, and run nothing: the
 * page's copy of a bootstrap leaves out what its reducers ran on. What failed is reported as the
 * run did. Says whether replay stopped there.
 */
function takeAsRecorded(
  app: ReplayApp,
  ep: EpisodeLogEntry,
  emit: (ev: ReplayEvent) => boolean,
  failed: Pick<ReturnType<typeof executeEpisode>, "panics" | "unhandledErrors">,
): boolean {
  const start = { kind: "episode-start", episodeId: ep.id, trigger: ep.trigger } as const;
  if (emit({ ...start, takenAsRecorded: true })) return true;
  const at = { episodeId: ep.id, stepIndex: 0 };
  const dirty = new Set<string>();
  const ran = new Set(
    ep.steps.flatMap((s) =>
      (s.kind === "reducer" || s.kind === "panic") && s.name !== undefined ? [s.name] : [],
    ),
  );
  for (const s of ep.steps) {
    if (s.kind === "effect-end" && s.result === "err" && failedUnhandled(app, s.name, ran)) {
      failed.unhandledErrors.push({ effect: s.name });
    }
    // A render's panic is reported as the episode ends, as every log's is.
    if (s.kind === "panic" && s.category !== "tile-render") {
      const { message, location, category } = s;
      const panic = {
        message,
        ...(location !== undefined ? { location } : {}),
        ...(category !== undefined ? { category } : {}),
      };
      failed.panics.push(panic);
      if (emit({ kind: "panic", ...at, ...panic })) return true;
    }
    if (s.kind !== "reducer") continue;
    const slotDiffs = (s["slot-diffs"] ?? []).flatMap(({ name, after }) => {
      if (!Object.hasOwn(app.slots, name)) return [];
      const before = app.live[name];
      app.live[name] = after;
      dirty.add(name);
      return [{ name, before, after }];
    });
    const refused = s.refused ? { refused: true as const } : {};
    if (emit({ kind: "reducer", ...at, name: s.name, slotDiffs, ...refused })) return true;
  }
  if (
    dirty.size > 0 &&
    emit({ kind: "signal-update", episodeId: ep.id, stepIndex: 0, dirty: [...dirty] })
  ) {
    return true;
  }
  emit(episodeEnd(ep));
  return false;
}

/** Why a bind step of `ep` cannot be made again: it names no slot, or one the program lacks. */
function unwritableBind(ep: EpisodeLogEntry, app: ReplayApp): MissingEntryReducer | undefined {
  for (const [i, s] of ep.steps.entries()) {
    if (s.kind !== "bind") continue;
    if (typeof s.slot !== "string" || s.slot === "") {
      return { message: `bind step ${i + 1} has no slot` };
    }
    if (!Object.hasOwn(app.slots, s.slot)) {
      return { message: noSlotNamed(s.slot, Object.keys(app.slots)) };
    }
  }
  return undefined;
}

/** A path the replayed slot no longer has is a panic, where the live write leaves the slot. */
function panicAtGap(gap: PathGap): never {
  if ("tag" in gap) throw new KumikiPanic(`${gap.tag} holds no value to write through`);
  const shown = typeof gap.key === "string" ? JSON.stringify(gap.key) : entryKey(gap.key);
  throw new KumikiPanic(`Key ${shown} is not in the Map, so it holds no value to write through`);
}

/**
 * Make each recorded bind write again: the value at its path, over the slot as replay has left
 * it, so a reducer that now writes the rest of the slot differently shows. Writes that joined into
 * one step are made in turn, since one the program's refinement now refuses leaves the slot as the
 * write before it did, as it would live. A path the slot no longer has is a panic. Says whether
 * replay stopped there, at the observer's word or at `untilStep`.
 */
function replayBinds(
  app: ReplayApp,
  ep: EpisodeLogEntry,
  binds: readonly EpisodeBindStep[],
  emit: (ev: ReplayEvent) => boolean,
  panics: ReplayPanic[],
): boolean {
  const dirty = new Set<string>();
  for (const b of binds) {
    const label = bindLabel(b.slot, b.path);
    const before = app.live[b.slot];
    let refused = false;
    try {
      for (const value of b.writes ? writtenValues(b.writes) : [b.value]) {
        const next = b.path?.length
          ? _setPathHelper(app.live[b.slot] ?? {}, b.path, value, panicAtGap)
          : value;
        refused = !slotAccepts(app.slots[b.slot], next, b.path);
        if (!refused) app.live[b.slot] = next;
      }
    } catch (e) {
      // The path names what the replayed slot no longer holds: an index past its end, a key its
      // Map lacks, or the inside of a `None`. Anything else is not the log's doing.
      if (!(e instanceof KumikiPanic)) throw e;
      const rec = panicInfo(e, "bind");
      const location = `bind "${label}"`;
      const panic: ReplayPanic = { message: rec.message, location, category: rec.category };
      if (rec.stack !== undefined) panic.stack = rec.stack;
      if (rec.cause !== undefined) panic.cause = rec.cause;
      panics.push(panic);
      if (emit({ kind: "panic", episodeId: ep.id, stepIndex: 0, ...panic })) return true;
      continue;
    }
    const after = app.live[b.slot];
    const slotDiffs = sameValue(before, after) ? [] : [{ name: b.slot, before, after }];
    for (const d of slotDiffs) dirty.add(d.name);
    const ev: ReplayEvent = {
      kind: "bind",
      episodeId: ep.id,
      stepIndex: 0,
      name: label,
      value: b.value,
      slotDiffs,
      ...(refused ? { refused: true as const } : {}),
    };
    if (emit(ev)) return true;
  }
  if (dirty.size > 0) {
    if (emit({ kind: "signal-update", episodeId: ep.id, stepIndex: 0, dirty: [...dirty] })) {
      return true;
    }
  }
  emit(episodeEnd(ep));
  return false;
}

export function replayEpisodes(input: {
  app: ReplayApp;
  episodes: EpisodeLogEntry[];
  mocks: Record<string, EpisodeMockPolicy>;
  observer: ReplayObserver;
  untilStep?: number;
}): ReplayReport {
  const { app, episodes, mocks, observer, untilStep } = input;
  resetLiveFromSlots(app);
  const panics: { episodeId: string; message: string }[] = [];
  const unhandledErrors: { episodeId: string; effect: string }[] = [];
  const stepCounter = { n: 0 };
  const chainsCut: ReplayReport["chainsCut"] = [];
  const envDrift: EnvDrift = { live: 0, unused: 0, malformed: 0 };
  const entryResultsMissing: ReplayReport["entryResultsMissing"] = [];
  const entryReducersMissing: ReplayReport["entryReducersMissing"] = [];
  const fromLogResultsMissing: ReplayReport["fromLogResultsMissing"] = [];
  const initResultsMissing: ReplayReport["initResultsMissing"] = [];
  const initResultsNotReplayed: ReplayReport["initResultsNotReplayed"] = [];
  const resultsUnrouted: ReplayReport["resultsUnrouted"] = [];
  const takenAsRecorded: ReplayReport["takenAsRecorded"] = [];
  const noting: ReplayObserver = (ev) => {
    if (ev.kind === "episode-start" && ev.takenAsRecorded) takenAsRecorded.push(ev.episodeId);
    if (ev.kind === "episode-start" && ev.entryResultUnrouted !== undefined) {
      resultsUnrouted.push({ episodeId: ev.episodeId, ...ev.entryResultUnrouted });
    }
    if (ev.kind === "episode-start" && ev.entryResultMissing !== undefined) {
      entryResultsMissing.push({ episodeId: ev.episodeId, reducer: ev.entryResultMissing });
    }
    if (ev.kind === "episode-start" && ev.entryReducerMissing !== undefined) {
      entryReducersMissing.push({ episodeId: ev.episodeId, ...ev.entryReducerMissing });
    }
    if (ev.kind === "effect-end" && ev.source === "missing") {
      fromLogResultsMissing.push({ episodeId: ev.episodeId, effect: ev.name });
    }
    if (ev.kind === "episode-start") {
      for (const effect of ev.initResultsMissing ?? []) {
        initResultsMissing.push({ episodeId: ev.episodeId, effect });
      }
    }
    if (ev.kind === "episode-end") {
      for (const result of ev.initResultsNotReplayed ?? []) {
        initResultsNotReplayed.push({ episodeId: ev.episodeId, result });
      }
      for (const unrouted of ev.resultsUnrouted ?? []) {
        resultsUnrouted.push({ episodeId: ev.episodeId, ...unrouted });
      }
    }
    return observer(ev);
  };
  let stopped = false;
  let replayed = 0;
  for (const ep of episodes) {
    const notRun = () => entryReducersMissing.length + takenAsRecorded.length;
    const before = notRun();
    const r = executeEpisode(app, ep, mocks, noting, stepCounter, untilStep, envDrift);
    if (notRun() === before) replayed++;
    for (const p of r.panics) panics.push({ episodeId: ep.id, ...p });
    for (const u of r.unhandledErrors) unhandledErrors.push({ episodeId: ep.id, effect: u.effect });
    if (r.cut) chainsCut.push({ episodeId: ep.id, ...r.cut });
    if (r.stopped) {
      stopped = true;
      break;
    }
  }
  // An assigning loop would drop a slot named "__proto__".
  const finalSlots: Record<string, unknown> = Object.fromEntries(
    Object.keys(app.slots).map((k) => [k, app.live[k]]),
  );
  return {
    panics,
    unhandledErrors,
    stoppedAt: stopped ? stepCounter.n : null,
    finalSlots,
    envDrift,
    entryResultsMissing,
    fromLogResultsMissing,
    initResultsMissing,
    initResultsNotReplayed,
    resultsUnrouted,
    entryReducersMissing,
    chainsCut,
    takenAsRecorded,
    replayed,
  };
}
