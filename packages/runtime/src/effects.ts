import { keyedPolicy, requestsApartBy } from "./core/emit-id.ts";
import { type FreshOks, isFresh, keepFresh } from "./core/fresh.ts";
import { anyRunning, isUnanswered, type Unanswered } from "./core/running.ts";
import {
  type AppShape,
  type BuiltinEffects,
  type CapabilityProvider,
  type CapabilityRegistry,
  collectThrows,
  type EffectHost,
  type EffectOutcome,
  type EffectResult,
  type EffectRuns,
  type EffectSpec,
  type EmitRefusal,
  type EmitSpec,
  emitId,
  type GiveItem,
  getRenderingApp,
  type HttpError,
  type InitEntry,
  initEmitOf,
  MAX_TIMER_MS,
  NONE,
  overridableInvoke,
  own,
  panicInfo,
  type ReducerSpec,
  type RuntimeDiagnostic,
  reportPanic,
  reportRefusedEmit,
  reportUnhandledEffectError,
  rethrowCollected,
  shownResult,
  type UnmatchableCancel,
  valueEqual,
} from "./core.ts";
import type { SkipReason } from "./episode.ts";
import { STANDARD_EFFECTS, standardProvider } from "./standard-effects.ts";

/** The effects of a mounted app: what its reducers and its `init` emit, run, and their results handed back. */
export function startEffects(host: EffectHost): EffectRuns {
  const { app, episode, applyReducer, asRun, render, fireAppError } = host;
  installLogEffect(app.effects);

  function handleRefusedEmit(effect: string, why: EmitRefusal, token?: string): void {
    const rec = reportRefusedEmit(effect, why);
    fireAppError(rec, rec.location, {}, token);
  }

  // `token` routes the panic step to the episode still waiting on this request; once its result's
  // scope has closed, that episode has committed and the panic names no episode.
  function handleLaunchThrow(effect: string, e: unknown, token?: string): void {
    const location = `effect "${effect}"`;
    reportPanic(location, e);
    fireAppError(panicInfo(e, "effect"), location, {}, token);
  }

  function handleEffectResult(
    effect: string,
    outcome: EffectOutcome,
    value: unknown,
    input: unknown,
    token = "",
  ): void {
    asRun(() => deliverResult(effect, outcome, value, input, token));
  }

  function deliverResult(
    effect: string,
    outcome: EffectOutcome,
    value: unknown,
    input: unknown,
    token: string,
  ): void {
    let exitScope: (() => void) | undefined;
    try {
      // What a stream hands over opens an episode for each reducer it reaches, as an event does: the
      // one that emitted it is long over.
      if (outcome !== "item" && !answersApart(effect)) {
        exitScope = episode?.recordEffectEnd(token, effect, outcome, value);
      }
    } catch (e) {
      // No reducer runs on a result the log could not take, as after any throw past a launch. The
      // claim is released only after the report, so the `panic` step lands on the episode that
      // claimed the request before that episode can commit. What the release throws propagates to
      // the dispatcher, which reports it as it does a throw while the result's scope closes.
      try {
        handleLaunchThrow(effect, e, token);
      } finally {
        episode?.cancelPendingEffect(token, effect);
      }
      return;
    }
    // What throws past a reducer's body here, such as the dispatch of what it emitted or the
    // episode logger recording its render or closing its episode, is not another result: the
    // request already has its one. Each such throw is an error of the app, reported as a reducer
    // panic is. `applyReducer` hands every one of them to `escaped`, which cannot throw, so the
    // effect's other reducers still run after it.
    const location = `effect "${effect}"`;
    const escaped = (e: unknown): void => {
      reportPanic(location, e);
      fireAppError(panicInfo(e, "effect"), location);
    };
    try {
      const reached = reducersReached(app, effect, outcome, value);
      const result = { effect, value, input };
      for (const r of reached) applyReducer(r, resultPayload(r, result), escaped);
      if (outcome === "err" && reached.length === 0) reportUnhandledEffectError(effect, value);
    } finally {
      exitScope?.();
    }
  }

  const answersApart = (effect: string): boolean => own(app.effects, effect)?.stream === true;

  const dispatcher = makeEffectDispatcher(
    app,
    makeCapabilityRegistry(app, withAnalyticsDefault(app, host.providers)),
    handleEffectResult,
    handleRefusedEmit,
    handleLaunchThrow,
    render,
    episode
      ? (effect, input) => episode.recordEffectStart(effect, input, answersApart(effect))
      : undefined,
    episode ? (targetId, released) => episode.recordEffectCancel(targetId, released) : undefined,
    episode ? (token, name) => episode.cancelPendingEffect(token, name) : undefined,
    episode ? (effect, input, why) => episode.recordEffectSkip(effect, input, why) : undefined,
    host.onDiagnostic,
    episode
      ? (kind, run) => {
          episode.beginTrigger({ kind });
          try {
            run();
          } finally {
            episode.endTrigger();
          }
        }
      : undefined,
  );

  // No reducer body emits an `app.init` entry, nor what the server left for the page, so this reads
  // its key, and reports here what computing its arguments threw as the app object was built.
  // Either throw is the program's failure rather than the mount's, so the mount carries on.
  function dispatchInitEntry(entry: InitEntry): void {
    let keyed: EmitSpec;
    try {
      keyed = withPolicyKey(own(app.effects, entry.effect), initEmitOf(entry));
    } catch (e) {
      handleLaunchThrow(entry.effect, e);
      return;
    }
    dispatcher.dispatch(keyed);
  }

  return {
    announce: dispatcher.announce,
    dispatch: dispatcher.dispatch,
    init() {
      for (const entry of app.init) dispatchInitEntry(entry);
    },
    resume(deferred) {
      for (const emit of deferred) {
        const { effect } = emit;
        if (STANDARD_EFFECTS.has(effect) || own(app.effects, effect)) {
          dispatchInitEntry(emit);
        } else {
          console.warn(
            `kumiki: the server left "${effect}" for this page to run, and the app has no such effect, so it was skipped.`,
          );
        }
      }
    },
    stop: dispatcher.stop,
    isRunning: dispatcher.isRunning,
    dispose: dispatcher.dispose,
  };
}

function makeCapabilityRegistry(
  app: AppShape,
  providers?: Record<string, CapabilityProvider>,
): CapabilityRegistry {
  const ok = new Set(app.caps);
  return {
    has: (c) => ok.has(c),
    provider: (c) => providers?.[c] ?? standardProvider(app.effects, c),
  };
}

function withAnalyticsDefault(
  app: AppShape,
  hostProviders?: Record<string, CapabilityProvider>,
): Record<string, CapabilityProvider> | undefined {
  const cfg = app.analytics;
  if (!cfg) return hostProviders;
  if (hostProviders?.["analytics.send"]) return hostProviders;
  const tag = (input: unknown): unknown => {
    if (cfg.appId === undefined) return input;
    if (input && typeof input === "object" && !Array.isArray(input)) {
      return { ...(input as Record<string, unknown>), appId: cfg.appId };
    }
    return { appId: cfg.appId, payload: input };
  };
  const provider: CapabilityProvider =
    cfg.provider === "console"
      ? (input) => {
          console.log("[kumiki:analytics]", tag(input));
          return { kind: "ok", value: null };
        }
      : () => ({ kind: "ok", value: null });
  return { ...(hostProviders ?? {}), "analytics.send": provider };
}

function installLogEffect(effects: BuiltinEffects): void {
  effects.log = {
    name: "log",
    cap: "log.write",
    invoke: overridableInvoke("log.write", async (input) => {
      console.log("[kumiki]", input);
      return { kind: "ok", value: null };
    }),
  };
}

type PolicyKind = NonNullable<EffectSpec["policy"]>["kind"];

/**
 * Whether the dispatcher records an emit's `effect-start` at the emit under each policy, holding
 * the launch back behind it (`debounce`, `queue`), rather than as the request launches. Keyed by
 * every policy kind, so one added to `EffectSpec` is a type error here until listed.
 */
export const CLAIMS_START_AT_EMIT: { readonly [K in PolicyKind]: boolean } = {
  latest: false,
  "latest-per-key": false,
  queue: true,
  debounce: true,
  throttle: false,
  "skip-while-running": false,
  share: false,
  once: false,
};

/**
 * Whether each policy may drop an emit, which then has no `effect-start`. A log written before
 * there was an `effect-skip` says nothing of such an emit.
 */
export const DROPS_EMITS: { readonly [K in PolicyKind]: boolean } = {
  latest: false,
  "latest-per-key": false,
  queue: false,
  debounce: false,
  throttle: true,
  "skip-while-running": true,
  share: true,
  once: true,
};

/**
 * Whether the dispatcher checks `cap` against `app.caps` before it launches a request: an empty
 * cap, a presentation effect such as `scroll-to`, needs no permission, and an `http.cancel` effect
 * releases a request rather than launching one.
 */
export function isGatedCap(cap: string): boolean {
  return cap !== "" && cap !== "http.cancel";
}

/**
 * The standard capabilities that only read, so that aborting a request of one leaves nothing half
 * done. Any other, one a host registered included, may change something.
 */
const READS: ReadonlySet<string> = new Set([
  "http.get",
  "storage.read",
  "session.read",
  "indexed.read",
  "clipboard.read",
  "geo.read",
  "storage.watch",
  "socket.connect",
]);

/** Why no emit can have yielded `id`, or nothing when one may have, `keysRun` being those that ran. */
function unmatchable(
  id: string,
  effects: AppShape["effects"],
  keysRun: ReadonlySet<string>,
  inflight: Iterable<string>,
): UnmatchableCancel | undefined {
  const at = id.search(/[:#]/);
  const effect = at < 0 ? id : id.slice(0, at);
  const eff = own(effects, effect);
  if (!eff) return { reason: "unknown-effect", effect };
  const apart = requestsApartBy(eff.policy);
  const yielded =
    apart === "effect" ? id === `${effect}:_` : id.charAt(at) === (apart === "key" ? ":" : "#");
  if (!yielded) return { reason: "policy-mismatch", effect };
  if (apart !== "key" || keysRun.has(id)) return undefined;
  const running = [...inflight].filter((other) => other.startsWith(`${effect}:`));
  return running.length > 0 ? { reason: "key-never-run", effect, running } : undefined;
}

/** Every `Text` in `value`, a Map's keys included. */
function* textsIn(value: unknown): Generator<string> {
  if (typeof value === "string") yield value;
  if (typeof value !== "object" || value === null) return;
  for (const [key, part] of Object.entries(value)) {
    yield key;
    yield* textsIn(part);
  }
}

/** `emit` carrying the key its effect's policy reads, as a reducer body's emit does. */
function withPolicyKey(eff: Pick<EffectSpec, "policy"> | undefined, emit: EmitSpec): EmitSpec {
  const keyed = keyedPolicy(eff?.policy);
  if (!keyed || emit.key !== undefined) return emit;
  return { ...emit, key: keyed.keyOf(emit.args[0]) };
}

type Dispatcher = {
  /**
   * Hand over a reducer's batch before dispatching the first of its emits: the batch's slot writes
   * have committed, so a reducer one emit runs can already cancel a later one by the id kept of it.
   */
  announce(emits: readonly EmitSpec[]): void;
  dispatch(emit: EmitSpec): void;
  stop: EffectRuns["stop"];
  isRunning: EffectRuns["isRunning"];
  dispose(): void;
};

/**
 * Whether `eff` writes to the browser's storage, which is done as it launches, so that it is worth
 * launching as the page goes away.
 */
const isStorageWrite = ({ cap }: EffectSpec): boolean =>
  cap === "storage.write" || cap === "session.write";

function makeEffectDispatcher(
  app: AppShape,
  caps: CapabilityRegistry,
  onResult: (
    effect: string,
    outcome: EffectOutcome,
    value: unknown,
    input: unknown,
    token: string,
  ) => void,
  onRefusal: (effect: string, why: EmitRefusal, token?: string) => void,
  onThrow: (effect: string, e: unknown, token?: string) => void,
  render: () => void,
  onLaunch?: (effect: string, input: unknown) => string,
  onCancel?: (targetId: string, released: boolean) => void,
  onPolicyCancel?: (token: string, effectName: string) => void,
  onSkip?: (effect: string, input: unknown, why: SkipReason) => void,
  onDiagnostic?: (d: RuntimeDiagnostic) => void,
  inEpisode: (trigger: string, run: () => void) => void = (_, run) => run(),
): Dispatcher {
  type Timer = ReturnType<typeof setTimeout>;
  type TimerEntry =
    | ({ kind: "debounce"; h: Timer; token: string; run: () => void } & Unanswered)
    | { kind: "throttle"; h: Timer; id: string };
  type QueueEntry = Unanswered & { token: string; run: () => Promise<unknown> };
  type Queue = { tail: Promise<void>; pending: QueueEntry[] };
  type Run = Unanswered & {
    token: string;
    ctl: AbortController;
    outlives: boolean;
    betweenAttempts: boolean;
  };
  // What a launch is handed beside its request: the `effect-start` token a policy recorded at the
  // emit, or, under `once`, what gives the input back should recording it at the launch throw.
  type Start = { token: string; unspend?: never } | { token?: never; unspend: () => void };
  type RunState = {
    // Keyed by `EffectId`: what `http.cancel` names and `latest` replaces.
    inflight: Map<string, AbortController>;
    // Every launched request whose result has not been delivered, including one a cancel already
    // took out of `inflight`. Only a run still here delivers its result, so `dispose` empties it.
    runs: Set<Run>;
    // The id of an emit a policy dropped, to the id of the request that absorbed it, so a cancel
    // through either one reaches that request. An entry goes when that request settles.
    absorbedBy: Map<string, string>;
    // Keyed by effect name: a debounce or throttle window, a once table and a queue belong to the
    // effect, not to one emit.
    timers: Map<string, TimerEntry>;
    onceSeen: Map<string, { input: unknown; id: string }[]>;
    fresh: FreshOks;
    queues: Map<string, Queue>;
    // The id of a `debounce` emit releasing the request it replaced, before it sets its own timer,
    // to its effect's name. A reducer the release's report runs can cancel it or emit the effect
    // again before that timer exists.
    releasing: Map<string, string>;
  };
  const state: RunState = {
    inflight: new Map(),
    runs: new Set(),
    absorbedBy: new Map(),
    timers: new Map(),
    onceSeen: new Map(),
    fresh: new Map(),
    queues: new Map(),
    releasing: new Map(),
  };
  // The ids that emits of a policy with a key ran under, kept only for a sink to be told from.
  const keysRun = new Set<string>();
  // One a slot already holds as the app mounts can be an emit's of the mount its value came from:
  // the one before a hot reload, or the server's.
  if (onDiagnostic) {
    for (const text of textsIn(app.live)) {
      const effect = own(app.effects, text.slice(0, Math.max(0, text.indexOf(":"))));
      if (keyedPolicy(effect?.policy)) keysRun.add(text);
    }
  }
  // Set by `dispose`, so an emit that reaches the dispatcher afterwards (a reducer's later emits,
  // when an invoke disposed the app during its dispatch) launches nothing.
  let disposed = false;
  // Set while the app stops: nothing is held back, as no later moment comes to launch it, and what
  // launches goes on without the app.
  let stopping = false;

  // The effects the page has asked `.running` of, each with whether it is still shown as it is. What
  // changes as a reducer's emits are dispatched is drawn by the render after them.
  const shown = new Map<string, boolean>();
  const changed = (name: string): void => {
    if (shown.has(name)) shown.set(name, false);
  };
  const redraw = (): void => {
    if (disposed || ![...shown.values()].includes(false)) return;
    shown.clear();
    render();
  };

  // `dropped` now names the request `into` names, and so does every id that named `dropped`.
  const absorb = (dropped: string, into: string): void => {
    for (const [from, to] of state.absorbedBy) {
      if (to === dropped) state.absorbedBy.set(from, into);
    }
    state.absorbedBy.set(dropped, into);
  };
  // The request under `id` is over, so the ids it absorbed name nothing any more.
  const settle = (id: string): void => {
    for (const [from, to] of state.absorbedBy) {
      if (to === id) state.absorbedBy.delete(from);
    }
  };

  // Records a request's `effect-start`: at the emit under a policy that defers the launch, and as
  // it launches under the others. What that throws goes to `onThrow`, as what throws inside
  // `launch` does, and not to the reducer that emitted; the request does not run, which
  // `undefined` says. `unspend` runs first, so a reducer the report runs, such as an `app.error`
  // reducer, finds the policy's state as a later emit should: under `once` it gives the input
  // back, so that reducer can emit it again, and under `debounce` it settles the request's id,
  // which names nothing once the request leaves no timer.
  const claim = (eff: EffectSpec, input: unknown, unspend?: () => void): string | undefined => {
    try {
      return onLaunch?.(eff.name, input) ?? "";
    } catch (e) {
      unspend?.();
      onThrow(eff.name, e);
      return undefined;
    }
  };

  const renewals = app.http?.renewal?.start((effect, status) => {
    const eff = own(app.effects, effect);
    if (!eff) return;
    const id = emitId(eff, { effect, args: [] });
    inEpisode(`app.http-${status}`, () => void launch(eff, undefined, id));
    redraw();
  });

  const launch = (
    eff: EffectSpec,
    input: unknown,
    id: string,
    start?: Start,
  ): Promise<EffectResult["kind"] | undefined> => {
    const outcome = run(eff, input, id, start);
    renewals?.follow(eff.name, outcome);
    return outcome;
  };

  // What throws past a launch, outside the reducers its result runs, such as a host's episode
  // logger recording the request, goes to `onThrow`: a promise nothing handles would drop it, and
  // under `queue` the next entry would run as its rejection handler and discard it.
  const run = async (
    eff: EffectSpec,
    input: unknown,
    id: string,
    start?: Start,
  ): Promise<EffectResult["kind"] | undefined> => {
    if (disposed) return undefined;
    const presetToken = start?.token;
    let token = presetToken;
    try {
      if (isGatedCap(eff.cap) && !caps.has(eff.cap)) {
        changed(eff.name);
        settle(id);
        try {
          onRefusal(eff.name, { category: "capability", cap: eff.cap }, presetToken);
        } finally {
          if (presetToken) onPolicyCancel?.(presetToken, eff.name);
        }
        return undefined;
      }
      token = presetToken ?? claim(eff, input, start?.unspend);
      if (token === undefined) return undefined;
      const ctl = new AbortController();
      const run: Run = {
        name: eff.name,
        id,
        input,
        token,
        ctl,
        outlives: stopping,
        betweenAttempts: false,
      };
      state.inflight.set(id, ctl);
      state.runs.add(run);
      changed(eff.name);
      // An invoke that throws, or resolves to no result, is already this request's err here.
      const onWait = (waiting: boolean): void => {
        run.betweenAttempts = waiting;
        // An app that stopped let this attempt finish, and makes no further one.
        if (waiting && disposed) ctl.abort();
      };
      // In a moment of its own, as every result is: a provider can have an item at once, and the
      // reducer that emitted this is then still at work.
      const onItem = (item: unknown): void =>
        queueMicrotask(() => {
          if (!state.runs.has(run) || ctl.signal.aborted) return;
          try {
            onResult(eff.name, "item", item, input, run.token);
          } catch (e) {
            onThrow(eff.name, e);
          } finally {
            redraw();
          }
        });
      const send = () => runEffect(eff, input, caps, ctl.signal, onWait, onItem);
      const result = await (renewals?.through(eff, send, ctl.signal, onWait) ?? send());
      const { kind: outcome, value } = result;
      if (result.kind === "err" && result.noProvider) {
        onDiagnostic?.({ kind: "capability-without-provider", effect: eff.name, cap: eff.cap });
      }
      // Released before its result is delivered, so a cancel the `.ok` / `.err` reducers emit
      // finds a request that is over. Under `latest` a newer request may hold the id by now.
      if (state.inflight.get(id) === ctl) {
        state.inflight.delete(id);
        settle(id);
      }
      // Outside runEffect's catch: this is the request's one result, and what its delivery
      // throws is the app's to report, not a second result.
      if (!state.runs.delete(run)) return undefined;
      changed(eff.name);
      if (result.kind === "err" && result.unheld) {
        release(token, eff.name, noErrorFor(result));
        return outcome;
      }
      if (outcome === "ok") keepFresh(state.fresh, eff.policy, id);
      onResult(eff.name, outcome, value, input, token);
      return outcome;
    } catch (e) {
      onThrow(eff.name, e, token);
      return undefined;
    } finally {
      redraw();
    }
  };

  // Releasing a request a policy deferred can commit the episode that claimed it, which hands it to
  // the logger's hooks. What they throw goes to `onThrow`, not to the reducer whose emit released
  // it, so the dispatch carries on: a `debounce` still schedules the emit that replaced the request,
  // unless a reducer the report runs emits the same effect (whose emit replaces it), cancels it, or
  // disposes the app.
  // `thrown` is reported ahead of it, so that it lands on the episode that claimed the request.
  const release = (token: string, name: string, thrown?: Error): void => {
    try {
      if (thrown) onThrow(name, thrown, token);
    } finally {
      try {
        onPolicyCancel?.(token, name);
      } catch (e) {
        onThrow(name, e);
      }
    }
  };

  // Runs `launchNewer` in place of the requests `isOlder` holds of, whose results no reducer gets
  // now, and has their ids name the request `by` names. One the program cancelled is left alone: it
  // still owes its `.err` reducer that answer.
  const supersede = (
    isOlder: (run: Run) => boolean,
    by: string,
    launchNewer: () => Promise<unknown>,
  ): void => {
    const older = [...state.runs].filter(
      (run) => isOlder(run) && state.inflight.get(run.id) === run.ctl,
    );
    for (const run of older) {
      run.ctl.abort();
      state.runs.delete(run);
      changed(run.name);
      state.inflight.delete(run.id);
      if (run.id !== by) absorb(run.id, by);
    }
    void launchNewer();
    // Last, so that a reducer the release's report runs finds the newer request running.
    for (const run of older) if (run.token) release(run.token, run.name);
  };

  // A cancelled request is over for the program, which its `.err` reducer hears of in a moment.
  function* unanswered(): Generator<Unanswered> {
    for (const run of state.runs) if (!run.ctl.signal.aborted) yield run;
    for (const t of state.timers.values()) if (t.kind === "debounce") yield t;
    for (const { pending } of state.queues.values()) yield* pending;
  }

  const noteKey = (eff: EffectSpec, id: string): void => {
    if (onDiagnostic && keyedPolicy(eff.policy)) keysRun.add(id);
  };

  const whileStopping = (run: () => void): void => {
    stopping = true;
    try {
      run();
    } finally {
      stopping = false;
    }
  };

  const flush = (): void =>
    whileStopping(() => {
      for (const [name, t] of state.timers) {
        const eff = own(app.effects, name);
        if (t.kind !== "debounce" || !eff || !isStorageWrite(eff)) continue;
        clearTimeout(t.h);
        t.run();
      }
      for (const [name, q] of state.queues) {
        const eff = own(app.effects, name);
        if (eff && isStorageWrite(eff)) for (const e of q.pending.splice(0)) void e.run();
      }
    });

  // `pagehide` comes after `beforeunload`, where the `app.stop` reducers run, and alone where a phone
  // puts the page away.
  const holding = (eff: EffectSpec): void => {
    if (isStorageWrite(eff)) window.addEventListener("pagehide", flush);
  };

  return {
    // What waits goes first, so that it does not overwrite what the reducers write to the same key.
    stop(reducers): void {
      flush();
      whileStopping(reducers);
    },
    announce(emits: readonly EmitSpec[]): void {
      for (const emit of emits) {
        const eff = own(app.effects, emit.effect);
        if (eff && emit.id !== undefined) noteKey(eff, emit.id);
      }
    },
    dispatch(emit: EmitSpec): void {
      if (disposed) return;
      const eff = own(app.effects, emit.effect);
      if (!eff) {
        // No token: with no effect there is no policy to defer this emit, so it is reported now, on
        // the episode in focus.
        onRefusal(emit.effect, { category: "effect" });
        return;
      }
      if (eff.cap === "http.cancel") {
        const named = String(emit.args[0] ?? "");
        let released = false;
        if (named.length > 0) {
          const target = state.absorbedBy.get(named) ?? named;
          const ic = state.inflight.get(target);
          if (ic) {
            ic.abort();
            state.inflight.delete(target);
            released = true;
          }
          for (const [name, q] of state.queues) {
            const i = q.pending.findIndex((e) => e.id === target);
            if (i === -1) continue;
            const [e] = q.pending.splice(i, 1);
            if (e?.token) release(e.token, name);
            released = true;
            break;
          }
          // A throttle timer marks an open window, not a pending launch, so it is not released.
          for (const [name, t] of state.timers) {
            if (t.kind !== "debounce" || t.id !== target) continue;
            clearTimeout(t.h);
            state.timers.delete(name);
            released = true;
            if (t.token) release(t.token, name);
            break;
          }
          // An emit still releasing the request it replaced has no timer yet, so this keeps it from
          // setting one.
          if (state.releasing.delete(target)) released = true;
          settle(target);
        }
        onCancel?.(named, released);
        if (onDiagnostic && !released && named.length > 0) {
          const why = unmatchable(named, app.effects, keysRun, state.inflight.keys());
          if (why) onDiagnostic({ kind: "unmatchable-cancel", targetId: named, ...why });
        }
        return;
      }
      const input = emit.args[0];
      const policy = eff.policy ?? { kind: "default" as const };
      const id = emitId(eff, emit);
      noteKey(eff, id);
      if (policy.kind === "once") {
        // A list, not a keyed table: no text key holds `==`, under which a File equals only itself
        // and NaN equals nothing.
        const seen = state.onceSeen.get(eff.name) ?? [];
        const spent = input ?? null;
        const first = seen.find((e) => valueEqual(e.input, spent));
        if (first !== undefined) {
          if (state.inflight.has(first.id)) absorb(id, first.id);
          onSkip?.(eff.name, input, "once");
          return;
        }
        const entry = { input: spent, id };
        seen.push(entry);
        state.onceSeen.set(eff.name, seen);
        // Only a throw as `effect-start` is recorded gives the input back: that is the host's
        // logger failing, not an outcome of the request.
        void launch(eff, input, id, {
          unspend: () => {
            const at = seen.indexOf(entry);
            if (at >= 0) seen.splice(at, 1);
          },
        });
        return;
      }
      if (policy.kind === "skip-while-running") {
        if (isUnanswered(unanswered(), id)) onSkip?.(eff.name, input, "running");
        else void launch(eff, input, id);
        return;
      }
      if (policy.kind === "share") {
        if (emit.refetch) {
          state.fresh.delete(id);
          supersede(
            (run) => run.id === id,
            id,
            () => launch(eff, input, id),
          );
        } else if (isUnanswered(unanswered(), id)) onSkip?.(eff.name, input, "running");
        else if (isFresh(state.fresh, id)) onSkip?.(eff.name, input, "fresh");
        else void launch(eff, input, id);
        return;
      }
      if (policy.kind === "debounce") {
        // Each step leaves the timers as a later emit should find them before it can report a
        // throw, since a reducer the report runs, such as an `app.error` reducer, can emit again.
        // This emit replaces one still releasing the request it replaced, so a cancel through that
        // emit's id reaches this one, and that emit sets no timer.
        for (const [held, name] of state.releasing) {
          if (name !== eff.name) continue;
          absorb(held, id);
          state.releasing.delete(held);
        }
        const prev = state.timers.get(eff.name);
        if (prev?.kind === "debounce") {
          clearTimeout(prev.h);
          state.timers.delete(eff.name);
          absorb(prev.id, id);
          state.releasing.set(id, eff.name);
          if (prev.token) release(prev.token, eff.name);
          // A reducer the release's report ran took this emit out: a cancel, which settled what it
          // names, or an emit of the same effect, which replaced it even when that emit left no
          // timer, because its own `effect-start` threw or the report cancelled it.
          const takenOut = !state.releasing.delete(id);
          if (disposed || takenOut) return;
        }
        const token = claim(eff, input, () => settle(id));
        if (token === undefined) return;
        const run = (): void => {
          state.timers.delete(eff.name);
          const isOlder = (run: Run) => READS.has(eff.cap) && run.name === eff.name;
          supersede(isOlder, id, () => launch(eff, input, id, { token }));
        };
        if (stopping) run();
        else {
          const h = setTimeout(() => {
            run();
            redraw();
          }, policy.ms);
          const { name } = eff;
          state.timers.set(name, { kind: "debounce", h, name, id, input, token, run });
          holding(eff);
        }
        return;
      }
      if (policy.kind === "queue") {
        const token = claim(eff, input);
        if (token === undefined) return;
        const run = (): Promise<unknown> => launch(eff, input, id, { token });
        if (stopping) {
          void run();
          return;
        }
        const entry: QueueEntry = { name: eff.name, id, input, token, run };
        const q = state.queues.get(eff.name) ?? { tail: Promise.resolve(), pending: [] };
        q.pending.push(entry);
        holding(eff);
        const runNext = async (): Promise<void> => {
          const idx = q.pending.indexOf(entry);
          if (idx === -1) return;
          q.pending.splice(idx, 1);
          await run();
        };
        q.tail = q.tail.then(runNext, runNext);
        state.queues.set(eff.name, q);
        return;
      }
      if (policy.kind === "throttle") {
        const open = state.timers.get(eff.name);
        if (open && !stopping) {
          if (state.inflight.has(open.id)) absorb(id, open.id);
          onSkip?.(eff.name, input, "throttle");
          return;
        }
        if (!open) {
          const h = setTimeout(() => state.timers.delete(eff.name), policy.ms);
          state.timers.set(eff.name, { kind: "throttle", h, id });
        }
        void launch(eff, input, id);
        return;
      }
      if (policy.kind === "latest" || policy.kind === "latest-per-key") {
        const isOlder = (run: Run) => run.id === id;
        supersede(isOlder, id, () => launch(eff, input, id));
        return;
      }
      void launch(eff, input, id);
    },
    isRunning(effect, about): boolean {
      if (getRenderingApp() === app) shown.set(effect, true);
      return anyRunning(app, unanswered(), effect, about);
    },
    // Ends everything first and records after: recording a cancel can commit an episode, which
    // runs the logger's `onCommit` and `onEpisode`, and nothing that does may leave an effect
    // running. A commit that throws does not keep the others from committing, and what each commit
    // threw is thrown after.
    dispose(): void {
      flush();
      window.removeEventListener("pagehide", flush);
      disposed = true;
      const cancelled: [token: string, name: string][] = [];
      for (const [name, t] of state.timers) {
        clearTimeout(t.h);
        if (t.kind === "debounce") cancelled.push([t.token, name]);
      }
      for (const [name, q] of state.queues) {
        for (const e of q.pending.splice(0)) cancelled.push([e.token, name]);
      }
      // A launch is cancelled whether it is running or waiting between retry attempts, and so is
      // one a cancel already aborted whose result has not come back. One made as the app stopped
      // finishes the attempt it is in.
      for (const run of state.runs) {
        if (!run.outlives || run.betweenAttempts) run.ctl.abort();
        cancelled.push([run.token, run.name]);
      }
      for (const m of [state.timers, state.queues, state.runs, state.inflight, state.absorbedBy]) {
        m.clear();
      }
      const failed: unknown[] = [];
      for (const [token, name] of cancelled) {
        if (token) collectThrows(failed, () => onPolicyCancel?.(token, name));
      }
      rethrowCollected("throws recording the effects disposing cancelled", failed);
    },
  };
}

/** Pull `status` off an HttpError-shaped err value; returns null otherwise. */
export function readStatus(value: unknown): number | null {
  if (!value || typeof value !== "object") return null;
  const s = (value as { status?: unknown }).status;
  return typeof s === "number" ? s : null;
}

/** The status handlers `app.http` names: the reducers a failed result with that status reaches. */
export type StatusHandlers = Pick<NonNullable<AppShape["http"]>, "on401" | "on403" | "on5xx">;

/** The status handlers an app names, and the effects whose failures may reach them. */
export type StatusRouting = {
  http?: StatusHandlers | undefined;
  effects: Record<string, Pick<EffectSpec, "httpError">>;
};

/** The reducer `http` names for the status `value` carries, whichever effect failed with it. */
export function handlerForStatus(
  http: StatusHandlers | undefined,
  value: unknown,
): string | undefined {
  const status = http ? readStatus(value) : null;
  if (status === null) return undefined;
  if (status === 401) return http?.on401;
  if (status === 403) return http?.on403;
  return status >= 500 ? http?.on5xx : undefined;
}

/**
 * The reducer `app.http` names for the status a failure of `effect` carries, when `effect` is
 * flagged `httpError`: codegen flags an effect whose `out=` fails with an `HttpError`, and a
 * failure of any other effect reaches no status handler.
 */
export function statusHandler(
  app: StatusRouting,
  effect: string,
  value: unknown,
): string | undefined {
  return app.effects[effect]?.httpError === true ? handlerForStatus(app.http, value) : undefined;
}

/**
 * The reducers a result of `effect` reaches, in the order a run hands it to them: those declared
 * on its effect and outcome, then, for a failed one, the reducer `app.http` names for its status,
 * unless it is already one of them, so that it runs once, where it is declared. The live
 * dispatcher, the server pass, replay and the reducer-test runner all take a result's reducers
 * from here, so the four hand it to the same reducers in the same order.
 */
export function reducersReached<R extends Pick<ReducerSpec, "name" | "event">>(
  app: StatusRouting & { readonly reducers: readonly R[] },
  effect: string,
  outcome: EffectOutcome,
  value: unknown,
): R[] {
  const declared = app.reducers.filter(
    (r) => r.event.kind === "effect" && r.event.effect === effect && r.event.outcome === outcome,
  );
  const name = outcome === "err" ? statusHandler(app, effect, value) : undefined;
  const handler = name ? app.reducers.find((r) => r.name === name) : undefined;
  return handler && !declared.includes(handler) ? [...declared, handler] : declared;
}

/**
 * What a result hands `r`, which it reaches: `$1`, what the effect answered, and `$2`, the input it
 * was emitted with, which is `()` for an emit that passes nothing. The effects whose failures reach
 * a reducer on a status take inputs of any type, so to that reducer `$2` is the effect's name.
 */
export function resultPayload(
  r: Pick<ReducerSpec, "event">,
  { effect, value, input }: { effect: string; value: unknown; input: unknown },
): { $1: unknown; $2: unknown } {
  const onStatus = r.event.kind === "lifecycle" && STATUS_EVENT.test(r.event.name);
  return { $1: value, $2: onStatus ? effect : (input ?? null) };
}

/** The lifecycle events a failed result raises for its status. */
export const STATUS_EVENT: RegExp = /^app\.http-/;

const NO_RESPONSE = { status: 0, body: NONE, headers: {} };

export function abortedHttpError(): HttpError {
  return { ...NO_RESPONSE, message: "aborted" };
}

// The value `.ok` / `.err` receives from a result that stands in for `eff`'s invoke: an err on
// an effect with an `errOf` reads through it, as that invoke's own err does.
// Any other value goes through unchanged, and a missing one becomes `null`.
export function standInValue(
  eff: Pick<EffectSpec, "errOf"> | undefined,
  outcome: "ok" | "err",
  value: unknown,
): unknown {
  return outcome === "err" && eff?.errOf ? eff.errOf(value) : (value ?? null);
}

/**
 * The result one run of `eff` delivers: its invoke, attempted again as `eff.retry` says, with an
 * attempt that throws or resolves to no result read as its err. It never rejects. The live
 * dispatcher and the server pass both run an effect through here, so the two deliver the same
 * result. `onWait` is told as the wait before a further attempt begins, and as it ends, and `onItem`
 * of each item of a stream.
 */
export async function runEffect(
  eff: EffectSpec,
  input: unknown,
  caps: CapabilityRegistry,
  signal: AbortSignal,
  onWait?: (waiting: boolean) => void,
  onItem?: GiveItem,
): Promise<EffectResult> {
  const aborted = (): EffectResult => held(eff, { kind: "err", value: abortedErr(eff) });
  if (signal.aborted) return aborted();
  const ctl = new AbortController();
  const cancelled = new Promise<undefined>((resolve) => {
    const cancel = (): void => {
      ctl.abort(signal.reason);
      resolve(undefined);
    };
    signal.addEventListener("abort", cancel, { once: true });
  });
  const result = await new Promise<EffectResult | undefined>((resolve) => {
    const giveItem: GiveItem = (value) => {
      if (ctl.signal.aborted) return;
      const item = held(eff, { kind: "ok", value });
      if (item.kind === "ok") return onItem?.(item.value);
      resolve(item);
      ctl.abort();
    };
    const answered = attempts(eff, input, caps, ctl.signal, onWait, giveItem);
    Promise.race([answered, cancelled]).then(resolve);
  });
  // A provider need not look at the signal: it may answer a cancelled request late, or never.
  if (result === undefined || signal.aborted) return aborted();
  if (eff.stream && (ctl.signal.aborted || result.kind === "ok")) return result;
  return held(eff, result);
}

/** `result` as the `out=` of `eff` declares it. */
function held(eff: EffectSpec, result: EffectResult): EffectResult {
  const whole =
    eff.httpError && result.kind === "err"
      ? { ...result, value: wholeHttpError(result.value) }
      : result;
  return eff.holds?.(whole) ?? whole;
}

// A provider or a script may answer an `HttpError` without its `headers`, and one that throws
// leaves only a `message`.
export function wholeHttpError(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  const { headers } = value as { headers?: unknown };
  const given = headers !== null && typeof headers === "object" ? headers : {};
  const named = headersUnderSmallNames(Object.entries(given));
  return { ...NO_RESPONSE, ...value, headers: named };
}

/** A name of a header is the same in any case, so a program reads each under one. */
export const headersUnderSmallNames = (
  headers: Iterable<readonly [name: string, value: string]>,
): Record<string, string> =>
  Object.fromEntries([...headers].map(([name, value]) => [name.toLowerCase(), value]));

async function attempts(
  eff: EffectSpec,
  input: unknown,
  caps: CapabilityRegistry,
  signal: AbortSignal,
  onWait?: (waiting: boolean) => void,
  onItem?: GiveItem,
): Promise<EffectResult> {
  let attempt = 1;
  const item: GiveItem = (value) => {
    if (!eff.stream) {
      throw new Error(`effect "${eff.name}" answers once, as its out= is no Stream`);
    }
    // An attempt that got this far is the first of those that go on from here.
    attempt = 1;
    onItem?.(value);
  };
  try {
    const policy = eff.retry;
    for (; ; attempt++) {
      const last = resultOf(eff, await eff.invoke(input, caps, signal, item));
      if (!policy || attempt >= policy.n || signal.aborted || !isRetriable(last)) return last;
      const delay =
        policy.kind === "linear" ? policy.ms : policy.ms * policy.factor ** (attempt - 1);
      onWait?.(true);
      const goesOn = await sleep(delay, signal);
      onWait?.(false);
      if (!goesOn) return last;
    }
  } catch (e) {
    // An invoke that throws is this request's err: a `Text` for an effect that fails with `Text`,
    // `{message}` for any other.
    return { kind: "err", value: standInValue(eff, "err", { message: String(e) }) };
  }
}

function isRetriable(result: EffectResult): boolean {
  if (result.kind !== "err") return false;
  if (result.final !== undefined) return !result.final;
  const status = readStatus(result.value);
  return status === null || status === 0 || status >= 500;
}

// A host provider is not type-checked, so what it resolves to may be no result at all, such as
// `{ok: true}` or the `undefined` of one with no `return`. That is thrown, to be the attempt's err
// as a throw is. The message names the effect, not a provider: a scenario's scripted outcome is
// read here too, with no provider involved.
function resultOf(eff: EffectSpec, got: unknown): EffectResult {
  const kind = (got as { kind?: unknown } | null | undefined)?.kind;
  if (kind === "ok" || kind === "err") return got as EffectResult;
  throw new Error(
    `effect "${eff.name}" (${eff.cap}) resolved to ${shownResult(got)}, not {kind, value}`,
  );
}

/** What is thrown for a failure that an effect declares no error for, so that no reducer takes it. */
export const noErrorFor = ({ value }: EffectResult): Error =>
  new Error((value as { message: string }).message);

/**
 * The err of a cancelled request: the aborted `HttpError` on an effect that fails with one, and on
 * any other the `{message}` an invoke that throws delivers, through its `errOf`.
 */
function abortedErr(eff: EffectSpec): unknown {
  if (eff.httpError || eff.cap.startsWith("http.")) return abortedHttpError();
  return standInValue(eff, "err", { message: "aborted" });
}

/**
 * `true` when the wait ran its course, `false` when `signal` aborted it first. A wait a timer cannot
 * hold, as an exponential backoff grows to, is the longest it can.
 */
export function sleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  // An abort that already happened fires no `abort` event.
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const h = setTimeout(
      () => {
        signal?.removeEventListener("abort", onAbort);
        resolve(true);
      },
      Math.min(ms, MAX_TIMER_MS),
    );
    const onAbort = (): void => {
      clearTimeout(h);
      resolve(false);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
