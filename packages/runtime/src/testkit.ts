import { CHAIN_LIMIT, chainCut } from "./chain-limit.ts";
import { envStack } from "./core/env.ts";
import { seedInitialValues } from "./core/initial.ts";
import { namedRejections, rejectedBatchText } from "./core/refinement.ts";
import { anyRunning, type Unanswered } from "./core/running.ts";
import { refusedWrites } from "./core/slot-write.ts";
import type { AppShape, EffectOutcome } from "./core/types.ts";
import {
  type EmitSpec,
  emitId,
  isPanic,
  own,
  type ParsedRoute,
  panicInfo,
  type ReducerSpec,
  type RefinementRejection,
  type RefusedWrite,
  reportRejectedBatch,
  userPanicInfo,
} from "./core.ts";
import { reducersReached, resultPayload, STATUS_EVENT, standInValue } from "./effects.ts";
import { type GivenEnv, giveEnv, slotsAnew } from "./given-env.ts";
import { isPositiveInt } from "./positive-int.ts";
import type { EpisodeLogEntry, EpisodeMockPolicy } from "./testkit/episode-log.ts";
import {
  compareReducerExpect,
  type EvaluatedExpect,
  type ReducerExpect,
  reportText,
  type TestResult,
  unevaluatedExpect,
  unexpectedPanic,
} from "./testkit/expect.ts";
import {
  _hashStr,
  _rng,
  type GenDesc,
  genValue,
  putOwn,
  shrinkCounterexample,
} from "./testkit/generate.ts";
import {
  isAppErrorReducer,
  type ReplayApp,
  replayEpisodes,
  type SlotMetaLike,
  seedRoute,
} from "./testkit/replay.ts";
import { sameValue } from "./testkit/same-value.ts";
import { withBothQueries } from "./testkit/seeded-route.ts";
import { serializeTileNode, tileStructEqual } from "./testkit/tile-match.ts";
import { WILD, WILD_ENTRIES, WILD_MEMBERS, WILD_SLOT_KEYS } from "./testkit/wildcard.ts";

// String, not JSON, for a number: JSON writes -0 as 0 and NaN/Infinity as null. A string keeps its
// quotes so "5" reads apart from 5, and a bigint keeps its `n` for the same reason.
function _countStr(v: unknown): string {
  if (typeof v === "bigint") return `${v}n`;
  if (typeof v !== "number") return reportText(v);
  return Object.is(v, -0) ? "-0" : String(v);
}

// `before` must be the whole table `resetLive` built: that is what puts a slot the test neither
// seeds nor writes in the answer. `runReducerTest` and `runReducerStep` share it so the two agree
// on a batch that commits; a `run-reducer` step fails its trial on a rejected one instead.
function settleBatch(
  before: Record<string, unknown>,
  result: Partial<ReturnType<ReducerSpec["apply"]>> | null | undefined,
  slotMetas: Record<string, SlotMetaLike>,
): { refused: RefusedWrite[] } | { slots: Record<string, unknown>; emits: EmitSpec[] } {
  const refused = refusedWrites(result, slotMetas);
  if (refused.length > 0) return { refused };
  return { slots: { ...before, ...(result?.slots ?? {}) }, emits: result?.emits ?? [] };
}

/** A `run-reducer` step whose batch a refinement rejected: its batch did not commit, so the trial fails. */
class RejectedStep extends Error {
  /** The reducer and each refusing slot's predicate, not the values written, which differ per input. */
  readonly way: string;
  constructor(reducer: string, rejected: readonly RefinementRejection[]) {
    super(rejectedBatchText(reducer, rejected));
    this.way = JSON.stringify([reducer, rejected.map((r) => [r.slot, r.kind, r.args])]);
  }
}

/** Why a trial that threw failed, with a panic told apart from any other error. */
function thrownReason(e: unknown): string {
  if (e instanceof RejectedStep) return e.message;
  const message = e instanceof Error ? e.message : String(e);
  return isPanic(e) ? `panicked: ${message}` : `threw: ${message}`;
}

/** The failure a shrink candidate has to repeat: the same refusal, a panic, or another throw. */
function failureWay(e: unknown): string {
  if (e instanceof RejectedStep) return e.way;
  return isPanic(e) ? "panicked" : "threw";
}

/** Equal to no input that a program asks about. */
const NO_INPUT = Symbol("no input");

/** A test's emit of an effect of `app`, as what has had no result yet. */
const unansweredOf =
  ({ effects }: Pick<ReplayApp, "effects">) =>
  (emit: { effect: string; args: unknown[] }): Unanswered =>
    emit.args.length > 0
      ? { name: emit.effect, id: emitId(own(effects, emit.effect), emit), input: emit.args[0] }
      : { name: emit.effect, id: "", input: NO_INPUT };

const ROUTE_ERROR = /^route\.error\((.*)\)$/;

/** The one result a test's mock answers an effect with. */
type MockedResult = { outcome: "ok" | "err"; value?: unknown; delayMs?: number };

/** What a test's mock of a stream hands over, and how it ends; with no `end` it stays open. */
type MockedStream = { items: readonly unknown[]; end?: MockedResult };

/** The `given.event` fields an effect's outcome is written as. */
const RESULT_FIELDS = new Set(["value", "error", "key", "effect"]);

// The `$event` a test hands `r`. A panic reducer's trigger types it, so each field the test leaves
// out holds a blank value of its type, a `route.error` reducer's `pattern` is the one it names, and
// an `app.error` reducer reads no `pattern`, which a test writes where an invariant runs reducers of
// both kinds. Neither reads the `value` / `error` / `key` an effect's outcome is written as, which a
// test writes where an invariant also runs an outcome reducer. Any other field the type does not
// declare fails the test rather than being hidden by the blank values, since an `el` value the
// checker cannot type can carry one. Any other reducer reads the written fields.
function testEvent(r: ReducerSpec, written: Record<string, unknown>): Record<string, unknown> {
  if (r.event.kind !== "lifecycle") return written;
  const route = ROUTE_ERROR.exec(r.event.name);
  if (r.event.name !== "app.error" && !route) return written;
  const type = route ? "RouteErrorInfo" : "PanicInfo";
  if (typeof written !== "object" || written === null || Array.isArray(written)) {
    throw new Error(
      `given.event hands reducer "${r.name}" ${reportText(written)}, which is not a ${type}`,
    );
  }
  const blank = userPanicInfo(
    { message: "", location: undefined, stack: undefined, cause: undefined, category: "unknown" },
    "",
    undefined,
  );
  const { pattern, ...rest } = written;
  const fields = Object.fromEntries(Object.entries(rest).filter(([k]) => !RESULT_FIELDS.has(k)));
  const stray = Object.keys(fields).find((k) => !Object.hasOwn(blank, k));
  if (stray !== undefined) {
    throw new Error(
      `given.event hands reducer "${r.name}" the field "${stray}", which ${type} does not declare`,
    );
  }
  if (!route) return { ...blank, ...fields };
  return { ...blank, pattern: pattern ?? (JSON.parse(route[1] as string) as string), ...fields };
}

/** What a key has of the modifiers that a test does not write. */
const NOTHING_HELD = { shift: false, ctrl: false, alt: false, meta: false };

const ROUTE_EVENT = /^route\.(enter|leave|error)\(/;

// What a test hands `r` when its `given.event` writes `written`, with `live` already seeded. An
// effect's outcome reaches its reducer by position, as a delivered result does:
// `<effect>.ok($value, $input)`, `.item($value, $input)` and `.err($error, $input)`, which the test writes as the field
// `value` or `error`, and `key`, and the value of an answered `confirm` as `value`. Any other reducer is handed the written fields as `$el` and
// `$event`, and a route reducer also reads the current route as `$route`, as a live app hands it the
// route it enters, leaves or failed to render. A live app hands no other reducer a `$route`, nor
// does a test. A key has no modifier held but those the test writes.
function testPayload(
  r: ReducerSpec,
  written: Record<string, unknown>,
  live: Record<string, unknown>,
): Record<string, unknown> {
  if (r.event.kind === "effect") {
    const result = r.event.outcome === "err" ? "error" : "value";
    if (!isPlainRecord(written)) {
      throw new Error(
        `given.event hands reducer "${r.name}" ${reportText(written)}, which is not a record of "${result}" and "key"`,
      );
    }
    return { $1: written[result], $2: written.key };
  }
  const el =
    r.event.kind === "ui" && r.event.ev === "key" ? { ...NOTHING_HELD, ...written } : written;
  const payload: Record<string, unknown> = { $el: el, $event: testEvent(r, el) };
  if (r.event.kind === "lifecycle" && STATUS_EVENT.test(r.event.name)) {
    Object.assign(payload, { $1: written.error, $2: written.effect });
  }
  if (r.event.kind === "lifecycle" && r.event.name === "confirm.answer") payload.$1 = written.value;
  if (r.event.kind === "lifecycle" && ROUTE_EVENT.test(r.event.name)) payload.$route = live.route;
  return payload;
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export const _stdlibTest = {
  /** Whether a throw in the code under test is a panic, which is the test's outcome. */
  isPanic: isPanic as typeof isPanic,
  /**
   * Takes a reducer-test's `expect` as a thunk, so a panic in it is caught where the test body
   * evaluates it. That panic is the test's failure, not a throw in its body; anything else points
   * at the compiler or the runtime, so it is a throw in the test's body and keeps its kind.
   */
  reducerExpect(build: () => ReducerExpect): EvaluatedExpect {
    try {
      return build();
    } catch (e) {
      if (!isPanic(e)) throw e;
      return { kind: "unevaluated", panic: e.message || "KumikiPanic" };
    }
  },
  /** The Map-literal wildcard list; codegen lowers the values of `<any-id>` map keys to it. */
  WILD_ENTRIES: WILD_ENTRIES as string,
  /** The Set-literal wildcard count; codegen lowers the `<any-id>` members of a Set literal to it. */
  WILD_MEMBERS: WILD_MEMBERS as string,
  /**
   * The `<slots.X>` members of a Set literal and keys of a Map literal.
   */
  WILD_SLOT_KEYS: WILD_SLOT_KEYS as string,
  /** Build a value-position wildcard sentinel: `wild("any-id")` / `wild("slot", name)`. */
  wild(kind: "any-id" | "slot", slot?: string): Record<string, unknown> {
    return slot === undefined ? { [WILD]: kind } : { [WILD]: kind, slot };
  },
  /** What a test whose `given.event` writes `written` hands the reducer `r`, once `live` is seeded. */
  testPayload: testPayload as typeof testPayload,
  /** Generate one value for a type descriptor (exposed for testing). */
  genValue(desc: GenDesc, rng: () => number): unknown {
    return genValue(desc, rng);
  },
  runReducerStep(
    app: {
      live: Record<string, unknown>;
      slots: Record<string, SlotMetaLike>;
      reducers: ReducerSpec[];
    },
    state: { slots?: Record<string, unknown> } | undefined,
    name: string,
    event: Record<string, unknown>,
  ): { slots: Record<string, unknown> } {
    const { live, slots } = app;
    // A compiled reducer reads `live` itself, so the step runs on it, and then hands it back as the
    // trial seeded it: the invariant may read a slot after the step as well as before it.
    const seeded = Object.entries(live);
    try {
      this.resetLive(live, slots, state?.slots ?? {});
      const r = app.reducers.find((x) => x.name === name);
      if (!r) throw new Error(`reducer "${name}" not found`);
      const settled = settleBatch(live, r.apply(live, testPayload(r, event, live)), slots);
      if ("refused" in settled) {
        throw new RejectedStep(name, namedRejections(settled.refused, slots));
      }
      return { slots: settled.slots };
    } finally {
      for (const k of Object.keys(live)) delete live[k];
      for (const [k, v] of seeded) putOwn(live, k, v);
    }
  },
  runPropertyTest(input: {
    name: string;
    vars: Record<string, GenDesc>;
    trial: (binds: Record<string, unknown>) => boolean;
    count?: number | undefined;
    shrink?: boolean;
    seed?: number;
  }): TestResult {
    const { name, vars, trial } = input;
    const count = input.count === undefined ? 100 : input.count;
    // The parser refuses such a count in source, but a definition built without the parser
    // lands here.
    if (!isPositiveInt(count)) {
      return {
        name,
        pass: false,
        expected: "count is a whole number, 1 or more",
        actual: `count = ${_countStr(count)}`,
        diffAt: "(count)",
        cases: 0,
      };
    }
    const doShrink = input.shrink ?? true;
    const rng = _rng(input.seed ?? _hashStr(name));
    const failure = (b: Record<string, unknown>): { reason?: string; way: string } | undefined => {
      try {
        return trial(b) === true ? undefined : { way: "false" };
      } catch (e) {
        return { reason: thrownReason(e), way: failureWay(e) };
      }
    };
    for (let i = 0; i < count; i++) {
      const binds: Record<string, unknown> = {};
      for (const k of Object.keys(vars)) putOwn(binds, k, genValue(vars[k] as GenDesc, rng));
      const first = failure(binds);
      if (first) {
        // A candidate counts only when it fails the way the generated case did.
        const sameWay = (b: Record<string, unknown>): boolean => failure(b)?.way === first.way;
        const minimal = doShrink ? shrinkCounterexample(vars, sameWay, binds) : binds;
        const reason = failure(minimal)?.reason;
        return {
          name,
          pass: false,
          expected: "invariant holds for all generated inputs",
          actual: `counterexample (case ${i + 1}/${count}): ${reportText(minimal)}${reason ? ` — ${reason}` : ""}`,
          diffAt: "(property)",
          cases: i + 1,
        };
      }
    }
    return { name, pass: true, cases: count };
  },
  /**
   * A seed given as a function is called after the reset, so a seed that reads `live` reads the
   * declared values and the empty route. A seed given as a record was already evaluated by its
   * caller.
   */
  resetLive(
    live: Record<string, unknown>,
    slots: Record<string, { value: unknown }>,
    seed: Record<string, unknown> | (() => Record<string, unknown>),
  ): void {
    for (const k of Object.keys(live)) delete live[k];
    seedInitialValues(live, envStack.given ? slotsAnew(slots as AppShape["slots"]) : slots);
    seedRoute(live);
    const base = live.route;
    const given = typeof seed === "function" ? seed() : seed;
    Object.assign(live, given);
    const seeded = given.route;
    if (seeded && typeof seeded === "object" && !Array.isArray(seeded)) {
      live.route = { ...(base as ParsedRoute), ...withBothQueries(seeded as Partial<ParsedRoute>) };
    }
  },
  /**
   * Runs `test` in the environment of `env`, which reads the live one and the declared values of
   * the slots.
   */
  underGiven<T>(
    { live, slots }: Pick<ReplayApp, "live" | "slots">,
    env: () => GivenEnv,
    test: () => T,
  ): T {
    this.resetLive(live, slots, {});
    const restore = giveEnv(env());
    try {
      return test();
    } finally {
      restore();
    }
  },
  /** Has `emits` running as a test starts, one with no argument given for an input of its own. */
  startRunning(
    app: Pick<ReplayApp, "effects" | "_running">,
    emits: readonly { effect: string; args: unknown[] }[],
  ): void {
    const given = emits.map(unansweredOf(app));
    app._running = (effect, about) => anyRunning(app, given, effect, about);
  },
  runReducerTest(input: {
    name: string;
    target: string;
    givenSlots: Record<string, unknown>;
    slotMetas: Record<string, SlotMetaLike>;
    result: {
      slots: Record<string, unknown>;
      emits: { effect: string; args: unknown[] }[];
      rejected?: RefusedWrite[];
    } | null;
    panic: string | null;
    expect: EvaluatedExpect;
  }): TestResult {
    const { name, target, givenSlots, slotMetas, result, panic, expect } = input;
    // No `?? {}` fallback: without `slotMetas`, a batch that writes a slot must throw here. A compiled reducer lists its refused writes in `rejected`, but a result without that list is checked only against `slotMetas`.
    const settled = settleBatch(givenSlots, result, slotMetas);
    if ("refused" in settled) reportRejectedBatch(target, settled.refused, slotMetas);
    if (expect.kind === "unevaluated") return unevaluatedExpect(name, expect.panic);
    if (!("refused" in settled)) {
      return compareReducerExpect(name, settled.slots, settled.emits, panic, expect);
    }
    return compareReducerExpect(name, { ...givenSlots }, [], panic, expect);
  },
  runReducerTestFlow(input: {
    name: string;
    app: ReplayApp;
    target: string;
    el: Record<string, unknown>;
    mocks: Record<string, MockedResult | MockedStream>;
    expect: EvaluatedExpect;
  }): TestResult {
    const { name, app, target, el, mocks, expect } = input;
    const { live, slots } = app;
    const residual: { effect: string; args: unknown[] }[] = [];
    // `input` is what a mount binds as a result reducer's `$2`: the emit's argument.
    const queue: { effect: string; outcome: EffectOutcome; value: unknown; input: unknown }[] = [];
    const leftOpen: { effect: string; args: unknown[] }[] = [];
    const ended: { panic: string | null; unhandledErr: string | null; cut: string | null } = {
      panic: null,
      unhandledErr: null,
      cut: null,
    };

    const writeSlots = (
      reducerName: string,
      res: { slots?: Record<string, unknown>; rejected?: RefusedWrite[] } | undefined,
    ): boolean => {
      const refused = refusedWrites(res, slots);
      if (refused.length > 0) {
        reportRejectedBatch(reducerName, refused, slots);
        return false;
      }
      for (const [k, v] of Object.entries(res?.slots ?? {})) live[k] = v;
      return true;
    };
    const enqueue = (emits: { effect: string; args: unknown[] }[] | undefined): void => {
      for (const emit of emits ?? []) {
        const { effect, args } = emit;
        const m = mocks[effect];
        if (m === undefined) {
          residual.push(emit);
          continue;
        }
        const [input] = args;
        const items = "items" in m ? m.items : [];
        for (const value of items) queue.push({ effect, outcome: "item", value, input });
        const end = "items" in m ? m.end : m;
        if (end === undefined) {
          leftOpen.push(emit);
          continue;
        }
        const value = standInValue(app.effects[effect], end.outcome, end.value);
        queue.push({ effect, outcome: end.outcome, value, input });
      }
    };

    const started = app._running;
    app._running = (effect, about) => {
      const mocked = queue.map((job) => ({ effect: job.effect, args: [job.input] }));
      const unanswered = [...mocked, ...leftOpen, ...residual].map(unansweredOf(app));
      return started?.(effect, about) === true || anyRunning(app, unanswered, effect, about);
    };
    let ran = 0;
    // As a mounted app does, a panic takes back its own reducer's batch and nothing else: the
    // `app.error` reducers are told there and then, and the rest of the chain still runs.
    const run = (r: ReducerSpec, payload: Record<string, unknown>): void => {
      if (ended.cut !== null) return;
      if (ran === CHAIN_LIMIT) {
        ended.cut = r.name;
        return;
      }
      ran++;
      let res: ReturnType<ReducerSpec["apply"]>;
      try {
        res = r.apply(live, payload);
      } catch (e) {
        // Only a panic is the test's outcome: anything else points at the compiler or the runtime,
        // so it is a throw in the test's body and keeps its kind.
        if (!isPanic(e)) throw e;
        ended.panic ??= e.message || "KumikiPanic";
        if (isAppErrorReducer(r)) return;
        const $event = userPanicInfo(panicInfo(e, "reducer"), `reducer "${r.name}"`, undefined);
        for (const told of app.reducers.filter(isAppErrorReducer)) run(told, { $event });
        return;
      }
      if (writeSlots(r.name, res)) enqueue(res.emits);
    };

    const tr = app.reducers.find((r) => r.name === target);
    if (!tr) throw new Error(`reducer ${target} not found`);
    run(tr, testPayload(tr, el, live));
    for (let job = queue.shift(); job !== undefined && ended.cut === null; job = queue.shift()) {
      const { effect, outcome, value, input } = job;
      const handlers = reducersReached(app, effect, outcome, value);
      if (outcome === "err" && handlers.length === 0) ended.unhandledErr ??= effect;
      for (const r of handlers) run(r, resultPayload(r, { effect, value, input }));
    }
    const { panic, unhandledErr, cut } = ended;
    // After the chain, as a test without mocks runs its reducer before its `expect`: a throw that is
    // not a panic keeps its kind either way, and this failure takes the place of a panic or a cut.
    if (expect.kind === "unevaluated") return unevaluatedExpect(name, expect.panic);
    // Ahead of every `expect`: the slots and the effects are where the chain was stopped, not
    // where it would have ended, so a slot mismatch would name the symptom.
    if (cut !== null) {
      return {
        name,
        pass: false,
        expected: "the effect chain ended",
        actual: chainCut(cut).message,
        diffAt: "(effect chain cut)",
      };
    }
    return compareReducerExpect(name, { ...live }, residual, panic, expect, unhandledErr);
  },
  runEpisodeTest(input: {
    name: string;
    app: ReplayApp;
    episodes: EpisodeLogEntry[];
    mocks: Record<string, EpisodeMockPolicy>;
    expect: {
      slotsEqual?: "from-log" | Record<string, unknown>;
      noPanics?: boolean;
      noErrors?: boolean;
    };
  }): TestResult {
    const { name, app, episodes, mocks, expect } = input;
    // Replaying no episode leaves every slot at its initial value, which is what `from-log` expects
    // of an empty log, and raises nothing, so `from-log`, `no-panics` and `no-errors` would all hold.
    if (episodes.length === 0) {
      return {
        name,
        pass: false,
        expected: "at least one episode in the log",
        actual: "the log holds no episodes, so nothing was replayed",
        diffAt: "load",
      };
    }
    const report = replayEpisodes({ app, episodes, mocks, observer: () => "continue" });

    // Ahead of every `expect`: an episode that was not replayed moved no slot and raised
    // nothing, so each expectation would be judged on its absence, and a slot mismatch
    // would name the symptom rather than the missing reducer.
    if (report.entryReducersMissing.length > 0) {
      return {
        name,
        pass: false,
        expected: "every episode replayed",
        actual: report.entryReducersMissing.map((m) => `${m.episodeId}: ${m.message}`).join("; "),
        diffAt: "episodes",
      };
    }
    // Every `expect` holds over writes made as the log has them, whatever the program now does.
    if (report.replayed === 0) {
      return {
        name,
        pass: false,
        expected: "at least one episode replayed",
        actual: `${report.takenAsRecorded.join(", ")}: the copy of a bootstrap a page is served, which holds no effect's value to replay on`,
        diffAt: "episodes",
      };
    }
    // An entry reducer whose result the log lacks ran with no `$1`, so the slots it wrote and any
    // panic it raised come from the missing value, not the program: each `expect` would hold over
    // it, or name a slot or a panic rather than the missing result.
    if (report.entryResultsMissing.length > 0) {
      return {
        name,
        pass: false,
        expected: "a recorded result for every entry reducer",
        actual: report.entryResultsMissing
          .map((m) => `${m.episodeId}: no recorded result for ${m.reducer}`)
          .join("; "),
        diffAt: "episodes",
      };
    }
    // A status handler the run ran on a failure the program no longer routes to it does not run on
    // it here, or, entering a bootstrap, runs on it as the program now would not: each `expect`
    // would judge that difference rather than name it.
    if (report.resultsUnrouted.length > 0) {
      return {
        name,
        pass: false,
        expected: "every recorded result routed as it was recorded",
        actual: report.resultsUnrouted
          .map(
            (u) =>
              `${u.episodeId}: recorded result of ${u.effect} is no longer routed to ${u.reducer}`,
          )
          .join("; "),
        diffAt: "episodes",
      };
    }
    // A bootstrap's `app.init` result the log lacks, or one replay handed to no reducer, ran none of
    // the reducers it reached: each `expect` would pass over it, or name a slot they left unwritten.
    if (report.initResultsMissing.length > 0) {
      return {
        name,
        pass: false,
        expected: "a recorded result for every app.init emit",
        actual: report.initResultsMissing
          .map((m) => `${m.episodeId}: no recorded result for app.init ${m.effect}`)
          .join("; "),
        diffAt: "episodes",
      };
    }
    if (report.initResultsNotReplayed.length > 0) {
      return {
        name,
        pass: false,
        expected: "every app.init result replayed",
        actual: report.initResultsNotReplayed
          .map((m) => `${m.episodeId}: ${m.result} not replayed`)
          .join("; "),
        diffAt: "episodes",
      };
    }
    // An emit a `from-log` mock found no recorded result left for got none, as under `ignore`, so
    // no `.ok` / `.err` reducer ran on it: each `expect` would pass over the lost result, or name
    // a slot those reducers left unwritten rather than the result.
    if (report.fromLogResultsMissing.length > 0) {
      return {
        name,
        pass: false,
        expected: "a recorded result for every emit a from-log mock answers",
        actual: report.fromLogResultsMissing
          .map((m) => `${m.episodeId}: no recorded result left for ${m.effect}`)
          .join("; "),
        diffAt: "mocks",
      };
    }
    // Ahead of every `expect`, as an episode that was not replayed is: the slots are where its
    // chain was stopped, not where it would have ended.
    if (report.chainsCut.length > 0) {
      return {
        name,
        pass: false,
        expected: "every effect chain ended",
        actual: report.chainsCut.map((c) => `${c.episodeId}: ${c.message}`).join("; "),
        diffAt: "episodes",
      };
    }

    let expectedSlots: Record<string, unknown> | null = null;
    if (expect.slotsEqual === "from-log") {
      const fromLog = new Map<string, unknown>();
      // The program's log records no write to a `volatile` slot, so it says nothing of where one
      // ends; an older log that does is about a slot the program has since taken out of it.
      const logged = (slot: string) => !app.slots[slot]?.volatile;
      for (const [k, m] of Object.entries(app.slots)) if (logged(k)) fromLog.set(k, m.value);
      for (const ep of episodes) {
        for (const s of ep.steps) {
          if (s.kind === "reducer" || s.kind === "bind") {
            const diffs = s["slot-diffs"] ?? [];
            for (const d of diffs) if (logged(d.name)) fromLog.set(d.name, d.after);
          }
        }
      }
      // An assigning loop would drop a slot named "__proto__".
      expectedSlots = Object.fromEntries(fromLog);
    } else if (expect.slotsEqual && typeof expect.slotsEqual === "object") {
      expectedSlots = expect.slotsEqual as Record<string, unknown>;
    }

    // A panic or a dropped err leaves the slots it would have written at their old values, so
    // compared first those slots would be reported in its place.
    if (expect.noPanics && report.panics.length > 0) {
      return {
        name,
        pass: false,
        expected: "no panics",
        actual: report.panics.map((p) => `${p.episodeId}: ${p.message}`).join("; "),
        diffAt: "panics",
      };
    }
    if (expect.noErrors && report.unhandledErrors.length > 0) {
      return {
        name,
        pass: false,
        expected: "no unhandled effect errors",
        actual: report.unhandledErrors.map((u) => u.effect).join(", "),
        diffAt: "errors",
      };
    }
    if (expectedSlots) {
      for (const [k, v] of Object.entries(expectedSlots)) {
        if (!sameValue(app.live[k], v)) {
          return {
            name,
            pass: false,
            expected: reportText(expectedSlots),
            actual: reportText(app.live),
            diffAt: `slots.${k}`,
            leaf: { expected: v, actual: app.live[k] },
          };
        }
      }
    }
    return { name, pass: true };
  },
  /** A tile-test has no form that expects a panic, so a panic as its target renders is always unexpected. */
  runTileTest(input: {
    name: string;
    actual: unknown;
    panic: string | null;
    expected: unknown;
  }): TestResult {
    if (input.panic !== null) {
      return unexpectedPanic(input.name, serializeTileNode(input.expected), input.panic);
    }
    const cmp = tileStructEqual(input.expected, input.actual);
    return {
      name: input.name,
      pass: cmp.ok,
      expected: serializeTileNode(input.expected),
      actual: serializeTileNode(input.actual, input.expected),
      ...(cmp.path ? { diffAt: cmp.path } : {}),
      ...(cmp.expectedLeaf !== undefined || cmp.actualLeaf !== undefined
        ? { leaf: { expected: cmp.expectedLeaf, actual: cmp.actualLeaf } }
        : {}),
    };
  },
};
export type { EpisodeLogEntry, EpisodeMockPolicy } from "./testkit/episode-log.ts";
export { reportText, type TestResult } from "./testkit/expect.ts";
export type { GenDesc } from "./testkit/generate.ts";
export {
  type EnvDrift,
  type RecordedRenderPanic,
  type ReplayApp,
  type ReplayEvent,
  type ReplayObserver,
  type ReplayReport,
  replayEpisodes,
} from "./testkit/replay.ts";
