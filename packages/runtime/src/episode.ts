import { type BindSegment, bindLabel } from "./core/path.ts";
import { type JoinedWrite, joinedWrite } from "./joined-writes.ts";
import { withoutVolatileText } from "./volatile-text.ts";

export type EpisodeTrigger = {
  kind: string;
  /** Tile name, lifecycle name, route pattern — interpretation depends on `kind`. */
  target?: string;
  payload?: unknown;
  ts: number;
};

export type SlotDiff = { name: string; before: unknown; after: unknown };

/** What a reducer's run found in the app's `volatile` slots, and what it wrote to them, refused or not. */
export type VolatileValues = { held: readonly unknown[]; written: readonly unknown[] };

export type EnvReadKind =
  | "now"
  | "random"
  | "fresh-id"
  | "effect-id"
  | "effect-running"
  | "prefers-dark";

/** One environment read and what it answered. */
export type EnvRead = { kind: EnvReadKind; value: unknown };

export type PanicCategory =
  | "reducer"
  | "effect"
  | "capability"
  | "tile-render"
  | "hydrate"
  /** A throw while the route the app mounts at was resolved. */
  | "route"
  /** A throw computing a slot's initial value, which the mount reports. */
  | "slot"
  /** Replay's own: a bound control's write it cannot make again. No recorded step carries it. */
  | "bind"
  | "unknown";

export type PanicCauseLink = { message: string; stack?: string };

export type EpisodeStep =
  | {
      kind: "reducer";
      name: string;
      "slot-diffs": SlotDiff[];
      emits: string[];
      /** A slot's refinement refused a write, so none of the run's was made; absent on any other. */
      refused?: true;
      "env-reads"?: EnvRead[];
      ts: number;
    }
  | {
      kind: "bind";
      /** The slot a bound control wrote. */
      slot: string;
      /** Where in that slot, for a control bound through a path; absent for the slot itself. */
      path?: BindSegment[];
      /** What the control wrote, at `path`: the last of `writes`, where several joined. */
      value: unknown;
      /** Every write that joined into the step, in order; absent on a write of its own. */
      writes?: JoinedWrite[];
      "slot-diffs": SlotDiff[];
      ts: number;
    }
  | {
      kind: "effect-start";
      name: string;
      /** Absent on an episode whose values are {@link Episode.withheld}. */
      args?: unknown;
      ts: number;
    }
  | {
      kind: "effect-end";
      name: string;
      result: "ok" | "err";
      /** Absent on an episode whose values are {@link Episode.withheld}. */
      value?: unknown;
      /**
       * Which of the episode's `effect-start` steps of `name` this answers, counting from 0, when
       * an earlier one still waits for its outcome: two emits of one effect can settle in either
       * order, and the step names neither.
       */
      answers?: number;
      ts: number;
    }
  | {
      kind: "effect-cancel";
      targetId: string;
      /** An `http.cancel` that found nothing to release; absent on a cancel that did release. */
      released?: false;
      /** As on `effect-end`, for a cancel that releases an emit's `effect-start`. */
      answers?: number;
      ts: number;
    }
  | {
      kind: "effect-skip";
      name: string;
      /** Absent on an episode whose values are {@link Episode.withheld}. */
      args?: unknown;
      reason: SkipReason;
      ts: number;
    }
  | {
      kind: "signal-update";
      "dirty-slots": string[];
      "binds-updated": string[];
      ts: number;
    }
  | {
      kind: "panic";
      message: string;
      /** Human-readable source label (`reducer "addTodo"`, `"render"`, ...). */
      location?: string;
      /** The tile a render panic is attributed to; absent where none is known, and on any other. */
      tile?: string;
      name?: string;
      "env-reads"?: EnvRead[];
      /** `Error.stack` of the caught throw, when available. */
      stack?: string;
      /** Flattened `Error.cause` chain, nearest cause first. Omitted when empty. */
      cause?: PanicCauseLink[];
      category?: PanicCategory;
      /** An `error-boundary` caught it; absent on every other panic step. */
      handled?: boolean;
      ts: number;
    };

/** Why an effect's policy sent nothing for an emit. */
export type SkipReason =
  /** A request it stands for was running. */
  | "running"
  /** The last `ok` of its key was still fresh. */
  | "fresh"
  /** Its input had been emitted before, under `once`. */
  | "once"
  /** The window of `throttle` was open. */
  | "throttle";

export type PanicStep = Extract<EpisodeStep, { kind: "panic" }>;

/**
 * A panic step nothing handled. A step without `handled` counts as unhandled, so a log written
 * before the field existed still reports every panic.
 */
export function isUnhandledPanic(step: EpisodeStep): step is PanicStep & { handled?: false } {
  return step.kind === "panic" && step.handled !== true;
}

export type EpisodeStatus = "completed" | "panic" | "cancelled" | "ongoing";

export type Episode = {
  id: string;
  trigger: EpisodeTrigger;
  steps: EpisodeStep[];
  status: EpisodeStatus;
  /**
   * On an episode of a server render only: the effects its chain emitted that only a page answers,
   * in order. The server pass runs none of them, so the page that hydrates it does.
   */
  deferred?: DeferredEmit[];
  /**
   * On the copy of such an episode that a page is served only: what each effect was given and
   * answered, what a reducer read from its environment, and where a panic was thrown are left out.
   */
  withheld?: true;
};

/**
 * `ep` as it may leave the server: without the values of {@link Episode.withheld}, which hold more
 * than the page shows, such as a whole response a reducer kept one field of, and without a write
 * that a later one replaced, which the page shows nothing of either.
 */
export function withheldEpisode(ep: Episode): Episode {
  return { ...ep, steps: withLastWrites(ep.steps).map(withheldStep), withheld: true };
}

/** `steps`, with one write of each slot, where the last was made, from what the first one found. */
function withLastWrites(steps: readonly EpisodeStep[]): EpisodeStep[] {
  const found = new Map<string, unknown>();
  const last = new Map<string, SlotDiff>();
  for (const step of steps) {
    if (step.kind !== "reducer") continue;
    for (const diff of step["slot-diffs"]) {
      if (!found.has(diff.name)) found.set(diff.name, diff.before);
      last.set(diff.name, diff);
    }
  }
  return steps.map((step) =>
    step.kind === "reducer"
      ? {
          ...step,
          "slot-diffs": step["slot-diffs"].flatMap((diff) =>
            last.get(diff.name) === diff ? [{ ...diff, before: found.get(diff.name) }] : [],
          ),
        }
      : step,
  );
}

function withheldStep(step: EpisodeStep): EpisodeStep {
  switch (step.kind) {
    case "effect-start":
    case "effect-skip": {
      const { args: _, ...kept } = step;
      return kept;
    }
    case "effect-end": {
      const { value: _, ...kept } = step;
      return kept;
    }
    case "reducer": {
      const { "env-reads": _, ...kept } = step;
      return kept;
    }
    case "panic": {
      const { "env-reads": _reads, stack: _stack, cause: _cause, ...kept } = step;
      return kept;
    }
    default:
      return step;
  }
}

export type DeferredEmit = {
  effect: string;
  args: unknown[];
  /** The id the reducer that emitted it kept, for a cancel in the page to name it by. */
  id?: string;
  /**
   * On the copy a page is served only: the texts of `args` a `volatile` slot held on the server,
   * which the page's own log is not to hold either.
   */
  volatile?: string[];
  /** On the copy a page is served only: what `args` holds and JSON does not. */
  checks?: HeldCheck[];
};

/** A place in the arguments of an emit that holds the check `name` of {@link AppShape.decoders}. */
export type HeldCheck = { at: readonly string[]; name: string };

export type EpisodeLocalStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type EpisodeLoggerOptions = {
  /** In-memory ring buffer cap, default 100. */
  memoryMax?: number;
  localStorage?: boolean;
  localStorageMax?: number;
  localStorageKey?: string;
  /** Soft byte cap; oldest episodes are evicted until the JSON string fits. */
  localStorageBytes?: number;
  /** Defaults to `globalThis.localStorage` if not provided. */
  localStorageImpl?: EpisodeLocalStorage;
  /** Test seam — wall-clock by default. */
  now?: () => number;
  /** Test seam — ULID-shape default. */
  idGen?: () => string;
  /**
   * Handed each episode as it commits, in the order episodes commit: at once, even while one begun
   * before it still waits on an effect. A `bind` episode is handed again, under the same `id`, for
   * each write that joins it ({@link EpisodeLogger.recordBind}).
   */
  onCommit?: (ep: Episode) => void;
  /**
   * Handed each episode once, in the order its trigger began, once it and every episode begun
   * before it have committed. Each episode after one that still waits is held until it commits, and
   * a `bind` episode until no write can join it. A hook that throws keeps no other episode from
   * being handed over: the commit rethrows its first throw.
   */
  onEpisode?: (ep: Episode) => void;
};

/** A write a bound control made, as {@link EpisodeLogger.recordBind} journals it. */
export type BindWrite = {
  /** The control that wrote: the event a choice writes on is `change`, the rest `input`. */
  control: Element;
  slot: string;
  /** Where in the slot, for a control bound through a path; absent or empty for the slot itself. */
  path?: readonly BindSegment[] | undefined;
  /** What the control wrote, at `path`. */
  written: unknown;
  /** The whole slot before the write. */
  before: unknown;
  /** The whole slot after it. */
  after: unknown;
  /** The slot is `volatile`: the write is not journalled. */
  volatile?: boolean | undefined;
};

/** An episode the ring holds, and its place among the episodes its logger opened. */
type Kept = { seq: number; ep: Episode };

/**
 * The `bind` episode later writes can still join: the slot before its first write and after its
 * last, what that last one wrote, and every write so far.
 */
type BindRun = {
  readonly kept: Kept;
  readonly before: unknown;
  after: unknown;
  written: unknown;
  writes: JoinedWrite[];
};

/** A caught throw, as {@link EpisodeLogger.recordPanic} journals it. */
export type PanicReport = {
  message: string;
  location?: string | undefined;
  tile?: string | undefined;
  stack?: string | undefined;
  cause?: PanicCauseLink[] | undefined;
  category?: PanicCategory | undefined;
  /** The reducer that threw, when the throw came from a reducer body. */
  name?: string | undefined;
  /** What that body read from the environment before it threw. */
  envReads?: readonly EnvRead[] | undefined;
  /** The texts in it are not written to the log ({@link VolatileValues}). */
  volatile?: VolatileValues | undefined;
  /** An `error-boundary` caught it; the step carries `handled: true` only when this is `true`. */
  handled?: boolean | undefined;
};

export type EpisodeLogger = {
  beginTrigger(t: Omit<EpisodeTrigger, "ts"> & { ts?: number }): string;
  endTrigger(): void;
  recordReducer(
    name: string,
    slotDiffs: SlotDiff[],
    emits: string[],
    envReads?: readonly EnvRead[],
    /** The texts in it are not written to the log ({@link VolatileValues}). */
    volatile?: VolatileValues,
    /** A slot's refinement refused a write, so the run wrote and emitted nothing. */
    refused?: boolean,
  ): void;
  /**
   * Journal a write a bound control made, once the slot has taken it, as an episode of its own
   * that commits as it opens. A write that follows it to the same place, on the same event and with
   * no episode begun in between, joins it: the episode keeps the slot's `before` and takes the new
   * write's `value` and `after`. A write to a `volatile` slot is not journalled.
   */
  recordBind(write: BindWrite): void;
  /**
   * Let no further write join the newest `bind` episode, and hand it to `onEpisode`. Beginning
   * another episode does the same; an app's dispose calls this, since nothing follows it.
   */
  endBindRun(): void;
  /**
   * Record an emit's `effect-start` on the open episode, and hand back the token its result names it
   * by. `apart` is set for one whose results are in episodes of their own, as a stream's are: the
   * open one waits for none of them, and the token is empty.
   */
  recordEffectStart(name: string, args: unknown, apart?: boolean): string;
  /**
   * Record a request's `effect-end` on the episode that claimed its `effect-start`, or on the open
   * one when no request in flight has `token`, and open the scope its result runs in, where that
   * episode is the open one. The call handed back closes the scope and settles the episode.
   */
  recordEffectEnd(token: string, name: string, result: "ok" | "err", value: unknown): () => void;
  /**
   * Record, on the open episode, what an `http.cancel` emit named and whether anything was
   * `released`, by default something was.
   */
  recordEffectCancel(targetId: string, released?: boolean): void;
  /** Record, on the open episode, an emit for which the effect's policy sent nothing. */
  recordEffectSkip(name: string, args: unknown, reason: SkipReason): void;
  /**
   * Release the request `token` names without a result: record `effect-cancel` (`targetId = name`)
   * on the episode that claimed its `effect-start`, and settle that episode. Called for a claimed
   * launch dropped before it ran, and after `recordEffectEnd` threw for `token`; when that
   * `effect-end` was recorded before the throw, close the scope it returned instead. Any other
   * token is ignored. What committing the episode throws goes on to the caller.
   */
  cancelPendingEffect(token: string, name: string): void;
  /**
   * Put on the episode that claimed the request `token` names, or on the open one, the emits the
   * server pass leaves to the page ({@link Episode.deferred}): those in `emits` as it commits.
   */
  recordDeferred(emits: DeferredEmit[], token?: string): void;
  /** Append a `{kind: "signal-update", ...}` step to the open episode. */
  recordSignalUpdate(dirtySlots: string[], bindsUpdated?: string[]): void;
  recordPanic(info: PanicReport, token?: string): string | undefined;
  /**
   * Keep the bootstrap a page was served, without the texts its `deferred` emits name as volatile,
   * which no later episode holds either.
   */
  ingestBootstrap(ep: Episode): void;
  /** Snapshot of currently retained episodes, in the order their triggers began. */
  list(): Episode[];
  hasOpenEpisode(): boolean;
  currentId(): string | undefined;
};

/** The event a bound control writes on: `change` for a choice (a select, a box, a radio), `input` for the rest. */
function bindTrigger(control: Element): "ui.input" | "ui.change" {
  const type = (control as HTMLInputElement).type;
  return control.tagName === "SELECT" || type === "checkbox" || type === "radio"
    ? "ui.change"
    : "ui.input";
}

function defaultIdGen(): () => string {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  let lastTs = 0;
  let counter = 0;
  return () => {
    const ts = Date.now();
    if (ts === lastTs) counter++;
    else {
      counter = 0;
      lastTs = ts;
    }
    let s = "";
    let t = ts;
    for (let i = 0; i < 10; i++) {
      s = alphabet[t % 32] + s;
      t = Math.floor(t / 32);
    }
    let r = counter;
    for (let i = 0; i < 16; i++) {
      const idx = (r & 0x1f) ^ Math.floor(Math.random() * 32);
      s += alphabet[idx & 0x1f];
      r = Math.floor(r / 2);
    }
    return `ep_${s}`;
  };
}

export function createEpisodeLogger(opts: EpisodeLoggerOptions = {}): EpisodeLogger {
  const memoryMax = Math.max(1, opts.memoryMax ?? 100);
  const useLs = !!opts.localStorage;
  const lsMax = Math.max(1, opts.localStorageMax ?? 20);
  const lsKey = opts.localStorageKey ?? "kumiki.episodes";
  const lsBytes = opts.localStorageBytes ?? 5 * 1024 * 1024;
  const lsImpl: EpisodeLocalStorage | null =
    opts.localStorageImpl ??
    (useLs && typeof globalThis !== "undefined"
      ? ((globalThis as unknown as { localStorage?: EpisodeLocalStorage }).localStorage ?? null)
      : null);
  const now = opts.now ?? (() => Date.now());
  const idGen = opts.idGen ?? defaultIdGen();

  const memory: Kept[] = [];
  const stack: Episode[] = [];
  /** Effect-end attribution by token — survives across async boundaries. */
  const inflight = new Map<string, Episode>();
  /**
   * The scope each recorded `effect-end` opened, by token, until it closes. `cancelPendingEffect`
   * closes one whose caller never got it back, as when a logger wrapping this one throws after it.
   */
  const ending = new Map<string, () => void>();
  /** What the reducers of each open episode found in `volatile` slots, and wrote to them. */
  const volatileOf = new WeakMap<Episode, VolatileValues[]>();
  /** The texts the server's `volatile` slots held that it handed the page. */
  const servedTexts: string[] = [];
  /** Per-episode count of effect-starts whose effect-end has not landed yet. */
  const pending = new Map<Episode, number>();
  /**
   * Per episode and effect, how many `effect-start`s it has recorded, and the tokens of those still
   * waiting for an outcome, in the order they started.
   */
  const starts = new WeakMap<Episode, Map<string, { count: number; waiting: string[] }>>();
  /** Each waiting token's effect, and the place of its `effect-start` among that effect's. */
  const startOf = new Map<string, { name: string; place: number }>();

  /**
   * What an outcome for `token` carries to say which `effect-start` it answers: nothing when that
   * is the earliest of its effect still waiting, as a reader pairs an outcome by default. The start
   * no longer waits.
   */
  function answering(ep: Episode, token: string): { answers?: number } {
    const start = startOf.get(token);
    startOf.delete(token);
    const waiting = start && starts.get(ep)?.get(start.name)?.waiting;
    const at = waiting?.indexOf(token) ?? -1;
    if (!start || !waiting || at < 0) return {};
    waiting.splice(at, 1);
    return at === 0 ? {} : { answers: start.place };
  }
  /** Episodes whose `endTrigger` fired while effects were still in flight. */
  const closedAwaiting = new Set<Episode>();
  /** Each opened episode's place, until it commits. */
  const openedAs = new Map<Episode, Kept>();
  let opened = 0;
  /**
   * With `onEpisode` only: the opened episodes it has not been handed yet, in the order their
   * triggers began, and those of them that have committed. One that commits while an earlier one
   * still waits on an effect waits behind it, so a file appended from the hook lists the triggers
   * in the order they came without inserting a line. Without the hook nothing waits here, so an
   * effect that never settles keeps no later episode alive once the ring has dropped it.
   */
  const unsent: Kept[] = [];
  const held = new Set<Kept>();
  /** Always the episode opened last, since opening one ends the run. */
  let bindRun: BindRun | null = null;
  /**
   * What `onEpisode` threw as an episode began and ended the run before it, until the next commit
   * rethrows it: a throw from the trigger's beginning would cost that trigger its episode.
   */
  const owed: unknown[] = [];

  function topEpisode(): Episode | null {
    return stack.length > 0 ? (stack[stack.length - 1] as Episode) : null;
  }

  function persistLocalStorage(): void {
    if (!useLs || !lsImpl) return;
    let slice = memory.slice(Math.max(0, memory.length - lsMax)).map((kept) => kept.ep);
    let raw = JSON.stringify(slice);
    while (raw.length > lsBytes && slice.length > 1) {
      slice = slice.slice(1);
      raw = JSON.stringify(slice);
    }
    try {
      lsImpl.setItem(lsKey, raw);
    } catch {
      // Quota / serialization issues are non-fatal — logging is best-effort.
    }
  }

  function open(ep: Episode): Kept {
    letBindRunGo();
    const kept: Kept = { seq: opened++, ep };
    openedAs.set(ep, kept);
    if (opts.onEpisode) unsent.push(kept);
    return kept;
  }

  function hand(hook: (ep: Episode) => void, ep: Episode, thrown: unknown[]): void {
    try {
      hook(ep);
    } catch (error) {
      thrown.push(error);
    }
  }

  /** Hand `onEpisode` each episode that has nothing before it left to wait for. */
  function release(kept: Kept, thrown: unknown[]): void {
    const onEpisode = opts.onEpisode;
    if (!onEpisode) return;
    held.add(kept);
    for (let head = unsent[0]; head !== undefined && held.delete(head); head = unsent[0]) {
      unsent.shift();
      hand(onEpisode, head.ep, thrown);
    }
  }

  /**
   * The run a write at `trigger` joins. A slot that no longer holds what the run left was written
   * with nothing journalled, as a host's `setSlot` does, and that write is not the control's.
   */
  function joinable(trigger: EpisodeTrigger, before: unknown): BindRun | null {
    const last = bindRun?.kept.ep.trigger;
    return last?.kind === trigger.kind &&
      last.target === trigger.target &&
      Object.is(bindRun?.after, before)
      ? bindRun
      : null;
  }

  function letBindRunGo(): void {
    // Again while there is one: the hook a run is handed to can itself cause a bound write.
    while (bindRun) {
      const { kept } = bindRun;
      bindRun = null;
      release(kept, owed);
    }
  }

  function rethrowFirst(thrown: unknown[]): void {
    if (thrown.length > 0) throw thrown[0];
  }

  /** Put an opened episode in the ring at its trigger's place, and hand it to `onCommit`. */
  function keep(ep: Episode, thrown: unknown[]): Kept {
    const kept = openedAs.get(ep);
    if (!kept) throw new Error(`episode ${ep.id} committed without being opened`);
    openedAs.delete(ep);
    kept.ep = withoutVolatileText(ep, [
      ...(volatileOf.get(ep) ?? []),
      { held: servedTexts, written: servedTexts },
    ]);
    const at = memory.reduce((i, m, k) => (m.seq < kept.seq ? k + 1 : i), 0);
    memory.splice(at, 0, kept);
    while (memory.length > memoryMax) memory.shift();
    persistLocalStorage();
    if (opts.onCommit) hand(opts.onCommit, kept.ep, thrown);
    return kept;
  }

  function store(ep: Episode): void {
    const thrown = owed.splice(0);
    release(keep(ep, thrown), thrown);
    rethrowFirst(thrown);
  }

  function commit(ep: Episode): void {
    if (ep.status === "ongoing") ep.status = "completed";
    store(ep);
  }

  function settle(ep: Episode): void {
    const count = pending.get(ep) ?? 0;
    if (count > 0) return;
    pending.delete(ep);
    if (closedAwaiting.has(ep)) {
      closedAwaiting.delete(ep);
      commit(ep);
    }
  }

  function noteVolatile(ep: Episode, volatile: VolatileValues | undefined): void {
    if (!volatile) return;
    const found = volatileOf.get(ep) ?? [];
    found.push(volatile);
    volatileOf.set(ep, found);
  }

  return {
    beginTrigger(t) {
      const ts = t.ts ?? now();
      const trigger: EpisodeTrigger = { kind: t.kind, ts };
      if (t.target !== undefined) trigger.target = t.target;
      if (t.payload !== undefined) trigger.payload = t.payload;
      const ep: Episode = { id: idGen(), trigger, steps: [], status: "ongoing" };
      // Opened first: that ends the typing before it, and what the hook then journals is not this
      // episode's.
      open(ep);
      stack.push(ep);
      return ep.id;
    },
    endTrigger() {
      const ep = stack.pop();
      if (!ep) return;
      const count = pending.get(ep) ?? 0;
      if (count > 0) {
        closedAwaiting.add(ep);
      } else {
        commit(ep);
      }
    },
    recordReducer(name, slotDiffs, emits, envReads, volatile, refused) {
      const ep = topEpisode();
      if (!ep) return;
      noteVolatile(ep, volatile);
      ep.steps.push({
        kind: "reducer",
        name,
        "slot-diffs": slotDiffs,
        emits,
        ...(refused ? { refused } : {}),
        ...(envReads !== undefined && envReads.length > 0 ? { "env-reads": envReads.slice() } : {}),
        ts: now(),
      });
    },
    recordBind({ control, slot, path = [], written, before, after, volatile }) {
      if (volatile) return;
      const ts = now();
      const trigger = { kind: bindTrigger(control), target: bindLabel(slot, path), ts };
      const run = joinable(trigger, before);
      const writes = run ? [...run.writes, joinedWrite(written, run.written)] : [];
      const step: EpisodeStep = {
        kind: "bind",
        slot,
        ...(path.length > 0 ? { path: [...path] } : {}),
        value: written,
        ...(run ? { writes } : {}),
        "slot-diffs": [{ name: slot, before: run ? run.before : before, after }],
        ts,
      };
      if (run) {
        Object.assign(run, { after, written, writes });
        run.kept.ep = { ...run.kept.ep, steps: [step] };
        persistLocalStorage();
        const thrown = owed.splice(0);
        if (opts.onCommit) hand(opts.onCommit, run.kept.ep, thrown);
        rethrowFirst(thrown);
        return;
      }
      // Committed as it opens: a bind runs no reducer and emits nothing, so nothing of its own
      // follows it.
      const ep: Episode = { id: idGen(), trigger, steps: [step], status: "completed" };
      bindRun = { kept: open(ep), before, after, written, writes: [{ value: written }] };
      const thrown = owed.splice(0);
      keep(ep, thrown);
      rethrowFirst(thrown);
    },
    endBindRun() {
      letBindRunGo();
      rethrowFirst(owed.splice(0));
    },
    recordEffectStart(name, args, apart = false) {
      const ep = topEpisode();
      if (!ep) return "";
      const token = apart ? "" : idGen();
      ep.steps.push({ kind: "effect-start", name, args, ts: now() });
      if (apart) return token;
      const byName = starts.get(ep) ?? new Map<string, { count: number; waiting: string[] }>();
      starts.set(ep, byName);
      const started = byName.get(name) ?? { count: 0, waiting: [] };
      byName.set(name, started);
      startOf.set(token, { name, place: started.count++ });
      started.waiting.push(token);
      inflight.set(token, ep);
      pending.set(ep, (pending.get(ep) ?? 0) + 1);
      return token;
    },
    recordEffectEnd(token, name, result, value) {
      const ep = inflight.get(token) ?? topEpisode();
      if (!ep) return () => {};
      // Read before anything changes, so a clock that throws leaves the request in flight, where
      // `cancelPendingEffect` can still release it.
      const ts = now();
      inflight.delete(token);
      ep.steps.push({ kind: "effect-end", name, result, value, ...answering(ep, token), ts });
      stack.push(ep);
      let exited = false;
      const exit = (): void => {
        if (exited) return;
        exited = true;
        ending.delete(token);
        const idx = stack.lastIndexOf(ep);
        if (idx >= 0) stack.splice(idx, 1);
        const count = pending.get(ep) ?? 0;
        if (count > 0) pending.set(ep, count - 1);
        settle(ep);
      };
      if (token !== "") ending.set(token, exit);
      return exit;
    },
    recordEffectCancel(targetId, released = true) {
      const ep = topEpisode();
      if (!ep) return;
      ep.steps.push({
        kind: "effect-cancel",
        targetId,
        ...(released ? {} : { released }),
        ts: now(),
      });
    },
    recordEffectSkip(name, args, reason) {
      topEpisode()?.steps.push({ kind: "effect-skip", name, args, reason, ts: now() });
    },
    cancelPendingEffect(token, name) {
      const ep = inflight.get(token);
      if (!ep) {
        // Not in flight: its `effect-end` was recorded, or it was released already. Close the scope
        // that end opened, if it is still open.
        ending.get(token)?.();
        return;
      }
      inflight.delete(token);
      // Settled even when the clock throws: nothing would release the request again.
      try {
        const pairing = answering(ep, token);
        ep.steps.push({ kind: "effect-cancel", targetId: name, ...pairing, ts: now() });
      } finally {
        const count = pending.get(ep) ?? 0;
        if (count > 0) pending.set(ep, count - 1);
        settle(ep);
      }
    },
    recordDeferred(emits, token) {
      const ep = (token !== undefined ? inflight.get(token) : undefined) ?? topEpisode();
      if (ep) ep.deferred = emits;
    },
    recordSignalUpdate(dirtySlots, bindsUpdated) {
      const ep = topEpisode();
      if (!ep) return;
      ep.steps.push({
        kind: "signal-update",
        "dirty-slots": dirtySlots,
        "binds-updated": bindsUpdated ?? [],
        ts: now(),
      });
    },
    ingestBootstrap(served) {
      servedTexts.push(...(served.deferred ?? []).flatMap((d) => d.volatile ?? []));
      const { deferred, ...kept } = served;
      const ep: Episode = deferred
        ? { ...kept, deferred: deferred.map(({ volatile: _, ...emit }) => emit) }
        : served;
      open(ep);
      store(ep);
    },
    recordPanic(info, token) {
      const ep = (token !== undefined ? inflight.get(token) : undefined) ?? topEpisode();
      if (!ep) return undefined;
      noteVolatile(ep, info.volatile);
      const step: EpisodeStep = { kind: "panic", message: info.message, ts: now() };
      if (info.location !== undefined) step.location = info.location;
      if (info.tile !== undefined) step.tile = info.tile;
      if (info.name !== undefined) step.name = info.name;
      if (info.envReads !== undefined && info.envReads.length > 0) {
        step["env-reads"] = info.envReads.slice();
      }
      if (info.stack !== undefined) step.stack = info.stack;
      if (info.cause !== undefined && info.cause.length > 0) step.cause = info.cause;
      if (info.category !== undefined) step.category = info.category;
      if (info.handled === true) step.handled = true;
      ep.steps.push(step);
      ep.status = "panic";
      return ep.id;
    },
    list() {
      return memory.map((kept) => kept.ep);
    },
    hasOpenEpisode() {
      return stack.length > 0;
    },
    currentId() {
      return topEpisode()?.id;
    },
  };
}
