import {
  type AppHttpConfig,
  assertNever,
  type EffectDef,
  type Expr,
  type NamedRef,
  numberLiteral,
  type TestDef,
  type TileExpr,
} from "../ast.ts";
import { type TypeEnv, unaliasType } from "../assignable.ts";
import type { CodegenOptions } from "../codegen.ts";
import { parseEpisodeLogText } from "../episode-log.ts";
import { forAllGenerator, noGeneratorMessage } from "../for-all-generator.ts";
import {
  bareNameAt,
  eventParts,
  expectedEffect,
  expectSection,
  givenSection,
  isSectionName,
  NAMES_NO_EFFECT_MESSAGE,
  recordFieldsAt,
  recordValueAt,
  reducersRunBy,
} from "../test-sections.ts";
import {
  bindRef,
  type EvalCtx,
  fieldKey,
  type GenCtx,
  makeEvalCtx,
  propertyKey,
} from "./context.ts";
import { collectEmits } from "./emit-reducer.ts";
import { tileExprJs } from "./emit-tile.ts";
import { jsOfExpr } from "./expr.ts";

type MockResult = { outcome: "ok" | "err"; value: Expr | undefined };

/** The result a mock value `ok(v)` / `err(e)` / `delay(ms, ok(v)|err(e))` answers with. */
function mockResult(v: Expr): MockResult | undefined {
  const call = v.kind === "Call" && v.callee === "delay" ? v.args[1] : v;
  if (call?.kind === "Call" && (call.callee === "ok" || call.callee === "err")) {
    return { outcome: call.callee, value: call.args[0] };
  }
  return undefined;
}

/** The status an `err` payload's record literal spells in `status`. */
function mockedStatus(payload: Expr | undefined): number | undefined {
  if (payload?.kind !== "RecordLit") return undefined;
  const status = payload.fields.find((f) => f.name === "status");
  return status ? numberLiteral(status.value)?.value : undefined;
}

/**
 * The reducers `http` names for a failure with `status`, and every one it names when `status` is
 * unknown. Kept in step with `statusHandler` in `packages/runtime/src/core/effects.ts`, which routes
 * a run's failures, so coverage counts what a run calls.
 */
function statusHandlerNames(http: AppHttpConfig | undefined, status: number | undefined): string[] {
  if (!http) return [];
  const named = (ref: NamedRef | undefined): string[] => (ref ? [ref.name] : []);
  if (status === undefined) return [http.on401, http.on403, http.on5xx].flatMap(named);
  if (status === 401) return named(http.on401);
  if (status === 403) return named(http.on403);
  return status >= 500 ? named(http.on5xx) : [];
}

/** The primitives a run holds as a number, the only `status` the runtime's `readStatus` routes. */
const NUMBER_PRIMS: ReadonlySet<string> = new Set(["Int", "Float", "Time"]);

/**
 * Whether `effect` is declared to fail with a record whose `status` is a number, which a run routes
 * by that status whatever the record's type. An `HttpError` is one.
 */
function failsWithStatus(effect: EffectDef | undefined, env: TypeEnv): boolean {
  const out = unaliasType(effect?.outType ?? null, env);
  if (out?.kind !== "TypeApp" || out.name !== "Result") return false;
  const error = unaliasType(out.args[1] ?? null, env);
  if (error?.kind !== "TypeRecord") return false;
  const status = error.fields.find((f) => f.name === "status");
  const held = status ? unaliasType(status.type, env) : null;
  return held?.kind === "TypePrim" && NUMBER_PRIMS.has(held.name);
}

export function coverageJs(tests: TestDef[], gen: GenCtx, http: AppHttpConfig | undefined): string {
  const { reducers, tiles, effects, fns } = gen;
  const declaresFn = (name: string) => fns.some((f) => f.name === name);
  const usedReducers = new Set<string>();
  const usedTiles = new Set<string>();
  const usedEffects = new Set<string>();
  const byName = new Map(reducers.map((r) => [r.name, r]));
  const byEffect = new Map(effects.map((e) => [e.name, e]));
  const markReducer = (name: string): void => {
    const r = byName.get(name);
    if (!r) return;
    usedReducers.add(name);
    for (const eff of collectEmits(r.do)) usedEffects.add(eff);
  };
  // A mocked effect result drives its `.ok`/`.err` reducers, so those count too.
  const markEffectReducers = (effect: string, outcome: "ok" | "err"): void => {
    for (const r of reducers) {
      if (r.on.kind === "EffectEvent" && r.on.effect === effect && r.on.outcome === outcome) {
        markReducer(r.name);
      }
    }
  };
  // A failure also reaches the reducer `app.http` names for its status. A failure whose status no
  // literal spells counts every one of them when its effect is declared to fail with a record whose
  // `status` is a number, and none otherwise.
  const markStatusHandlers = (effect: string, status: number | undefined): void => {
    if (status === undefined && !failsWithStatus(byEffect.get(effect), gen)) return;
    for (const name of statusHandlerNames(http, status)) markReducer(name);
  };
  const markMocked = (effect: string, mock: Expr): void => {
    const result = mockResult(mock);
    if (!result) return;
    markEffectReducers(effect, result.outcome);
    if (result.outcome === "err") markStatusHandlers(effect, mockedStatus(result.value));
  };
  for (const t of tests) {
    if (t.testKind === "reducer-test") {
      if (t.target) markReducer(t.target);
      const mocks = givenSection<"reducer-test">(t, "mocks");
      if (mocks?.kind === "RecordLit") {
        for (const f of mocks.fields) {
          usedEffects.add(f.name);
          markMocked(f.name, f.value);
        }
      }
    } else if (t.testKind === "tile-test") {
      if (t.target) usedTiles.add(t.target);
    } else if (t.testKind === "property-test") {
      for (const { reducer } of reducersRunBy(t.invariant, declaresFn)) {
        if (reducer !== undefined) markReducer(reducer);
      }
    } else if (t.testKind === "episode-test") {
      // episode-test replays a log: every effect mocked is one the test exercises.
      if (t.mocks?.kind === "RecordLit") {
        for (const f of t.mocks.fields) {
          usedEffects.add(f.name);
          if (f.value.kind === "Ref" && f.value.name === "from-log") {
            markEffectReducers(f.name, "ok");
            markEffectReducers(f.name, "err");
            markStatusHandlers(f.name, undefined);
          } else {
            markMocked(f.name, f.value);
          }
        }
      }
    }
  }
  const cat = (all: string[], used: Set<string>): string =>
    `{ total: ${JSON.stringify(all)}, used: ${JSON.stringify(all.filter((n) => used.has(n)))} }`;
  return `{ reducers: ${cat(
    reducers.map((r) => r.name),
    usedReducers,
  )}, tiles: ${cat(
    tiles.map((t) => t.name),
    usedTiles,
  )}, effects: ${cat(
    effects.map((e) => e.name),
    usedEffects,
  )} }`;
}

export function genTest(t: TestDef, gen: GenCtx, opts: CodegenOptions): string {
  const ctx = makeEvalCtx(gen, new Set());
  const nameJs = JSON.stringify(t.name);
  if (t.testKind === "episode-test") {
    const mocksJsStr = t.mocks ? episodeMockJs(t.mocks, ctx) : "{}";
    const expectJs = t.expect ? episodeExpectJs(t.expect as Expr, ctx) : "{}";
    // Replaying nothing would pass every `from-log` expectation, so an unread log fails the test.
    if (t.load && !opts.readEpisodeLog) {
      const failure = {
        name: t.name,
        pass: false,
        expected: `the episodes in ${JSON.stringify(t.load)}`,
        actual:
          "no episode log was read: compile was given no readEpisodeLog, so nothing was replayed",
        diffAt: "load",
      };
      return `  {
    name: ${nameJs},
    kind: "episode-test",
    run: () => (${JSON.stringify(failure)}),
  },`;
    }
    // A JSON string the test parses, not an object literal: in a literal a `"__proto__"` key
    // sets the prototype, so a value the log recorded with that key would lose it.
    const episodesJs =
      opts.readEpisodeLog && t.load
        ? `JSON.parse(${JSON.stringify(JSON.stringify(parseEpisodeLogText(opts.readEpisodeLog(t.load))))})`
        : "[]";
    return `  {
    name: ${nameJs},
    kind: "episode-test",
    run: () => _s.runEpisodeTest({
      name: ${nameJs},
      app: App,
      episodes: ${episodesJs},
      mocks: ${mocksJsStr},
      expect: ${expectJs},
    }),
  },`;
  }
  if (t.testKind === "property-test") {
    const forAll = t.forAll ?? [];
    const pctx = makeEvalCtx(gen, new Set(forAll.map((f) => f.name)));
    const varsJs = forAll
      .map((f) => {
        // E0715 refuses this at check time; a caller that skipped `check` gets the code, not a stand-in.
        const g = forAllGenerator(f.type, gen);
        if ("refused" in g) throw new Error(`E0715 ${noGeneratorMessage(f.name, g.refused)}`);
        return `${propertyKey(f.name)}: ${JSON.stringify(g.desc)}`;
      })
      .join(", ");
    const binds = forAll
      .map((f) => `const ${bindRef(pctx, f.name)} = _b[${fieldKey(f.name)}];`)
      .join(" ");
    const givenSlots = givenSection<"property-test">(t, "slots");
    const initSlotsJs = givenSlots
      ? jsOfExpr(recordValueAt(givenSlots, "given.slots"), pctx)
      : "({})";
    const event = givenSection<"property-test">(t, "event");
    const eventJs = eventPayloadJs(event, pctx);
    const invariantJs = t.invariant ? jsOfExpr(t.invariant, pctx) : "true";
    const runOpts = [
      t.count !== undefined ? `count: ${t.count}` : null,
      t.shrink !== undefined ? `shrink: ${t.shrink}` : null,
    ]
      .filter(Boolean)
      .join(", ");
    return `  {
    name: ${nameJs},
    kind: "property-test",
    run: () => _s.runPropertyTest({
      name: ${nameJs},
      vars: { ${varsJs} },
      trial: (_b) => {
        ${binds}
        const _init = { slots: ${initSlotsJs} };
        const _event = ${eventJs};
        return ${invariantJs};
      },${runOpts ? ` ${runOpts},` : ""}
    }),
  },`;
  }
  if (t.testKind === "reducer-test") {
    const slots = givenSection<"reducer-test">(t, "slots");
    const event = givenSection<"reducer-test">(t, "event");
    const slotsJs = slots ? jsOfExpr(recordValueAt(slots, "given.slots"), ctx) : "({})";
    const elJs = eventPayloadJs(event, ctx);
    const panic = expectSection<"reducer-test">(t, "panic");
    let builtJs: string;
    if (panic) {
      builtJs = `{ kind: "panic", message: ${jsOfExpr(panic, ctx)} }`;
    } else {
      const xs = expectSection<"reducer-test">(t, "slots");
      const xe = expectSection<"reducer-test">(t, "effects");
      const xsJs = xs ? jsOfExpr(recordValueAt(xs, "expect.slots"), ctx) : "({})";
      const effectsJs = xe ? effectListJs(xe, ctx) : "[]";
      builtJs = `{ kind: "state", slots: ${xsJs}, effects: ${effectsJs} }`;
    }
    // A panic in the expectation is the test's failure, which the runner reports as the
    // expectation's and not the reducer's.
    const expectJs = `_s.reducerExpect(() => (${builtJs}))`;
    const mocks = givenSection<"reducer-test">(t, "mocks");
    if (mocks) {
      return `  {
    name: ${nameJs},
    kind: "reducer-test",
    run: () => {
      ${resetLiveJs(slotsJs)}
      const _el = ${elJs};
      return _s.runReducerTestFlow({ name: ${nameJs}, app: App, target: ${JSON.stringify(t.target)}, el: _el, mocks: ${mocksJs(mocks, ctx)}, expect: ${expectJs} });
    },
  },`;
    }
    return `  {
    name: ${nameJs},
    kind: "reducer-test",
    run: () => {
      ${resetLiveJs(slotsJs)}
      const _el = ${elJs};
      const _r = App.reducers.find((r) => r.name === ${JSON.stringify(t.target)});
      if (!_r) throw new Error("reducer ${t.target} not found");
      const _payload = _s.testPayload(_r, _el, App.live);
      ${underTestJs("_res", "_r.apply(App.live, _payload)")}
      return _s.runReducerTest({ name: ${nameJs}, target: ${JSON.stringify(t.target)}, givenSlots: { ...App.live }, slotMetas: App.slots, result: _res, panic: _panic, expect: ${expectJs} });
    },
  },`;
  }
  const slots = givenSection<"tile-test">(t, "slots");
  const slotsJs = slots ? jsOfExpr(recordValueAt(slots, "given.slots"), ctx) : "({})";
  const inField = givenSection<"tile-test">(t, "in");
  const target = gen.tiles.find((x) => x.name === t.target);
  if (target) {
    const wants = target.in ? 1 : 0;
    const got = inField ? 1 : 0;
    if (wants !== got) {
      throw new Error(
        `E0213 tile-test ${JSON.stringify(t.name)}: Tile "${target.name}" expects ${wants} argument(s) but got ${got}`,
      );
    }
  }
  const inJs = inField ? jsOfExpr(inField, ctx) : "undefined";
  const expectGen: GenCtx = { ...gen, expectedTree: true };
  const expectedJs = tileExprJs(t.expect as TileExpr, expectGen, { ...ctx, gen: expectGen });
  return `  {
    name: ${nameJs},
    kind: "tile-test",
    run: () => {
      ${resetLiveJs(slotsJs)}
      const _in = ${inJs};
      ${underTestJs("_actual", `App._tilesById[${JSON.stringify(t.target)}](_in)`)}
      const _expected = ${expectedJs};
      return _s.runTileTest({ name: ${nameJs}, actual: _actual, panic: _panic, expected: _expected });
    },
  },`;
}

/**
 * The seed goes in as a function so the runtime evaluates it after the reset, against the declared
 * values and the empty route.
 */
function resetLiveJs(slotsJs: string): string {
  return `_s.resetLive(App.live, App.slots, () => (${slotsJs}));`;
}

/**
 * Declares `<result>` and `_panic`. Only a panic is caught: anything else the call throws points at
 * the compiler or the runtime, so it is a throw in the test's body and keeps its kind. The test's
 * own `given` and `expect` are evaluated outside this guard: a panic in `given`, or in a
 * tile-test's `expect`, stays a throw in the test's body, and a reducer-test's `expect` has a
 * guard of its own.
 */
function underTestJs(result: string, call: string): string {
  return `let ${result} = null, _panic = null;
      try { ${result} = ${call}; }
      catch (e) { if (!_s.isPanic(e)) throw e; _panic = e.message || "KumikiPanic"; }`;
}

function effectListJs(e: Expr, ctx: EvalCtx): string {
  if (e.kind !== "ListLit") {
    throw new Error("expect.effects must be a list of effects");
  }
  const items = e.items.map((it) => {
    const named = expectedEffect(it);
    if (named === undefined) throw new Error(`E0713 ${NAMES_NO_EFFECT_MESSAGE}`);
    const effect = JSON.stringify(named.name);
    if (named.args === undefined) return `{ effect: ${effect}, args: [], argsSpecified: false }`;
    const args = named.args.map((a) => jsOfExpr(a, ctx)).join(", ");
    return `{ effect: ${effect}, args: [${args}], argsSpecified: true }`;
  });
  return `[${items.join(", ")}]`;
}

function episodeMockJs(e: Expr, ctx: EvalCtx): string {
  const parts = recordFieldsAt(e, "mocks").map((f) => {
    const v = f.value;
    const key = fieldKey(f.name);
    if (v.kind === "Ref" && v.name === "from-log") return `${key}: { policy: "from-log" }`;
    if (v.kind === "Ref" && v.name === "ignore") return `${key}: { policy: "ignore" }`;
    if (v.kind === "Call" && (v.callee === "ok" || v.callee === "err")) {
      const value = v.args[0] ? jsOfExpr(v.args[0], ctx) : "null";
      return `${key}: { policy: "fixed", outcome: ${JSON.stringify(v.callee)}, value: ${value} }`;
    }
    throw new Error(
      `episode-test mock for "${f.name}" must be \`from-log\`, \`ignore\`, \`ok(...)\`, or \`err(...)\``,
    );
  });
  return `{ ${parts.join(", ")} }`;
}

function episodeExpectJs(e: Expr, ctx: EvalCtx): string {
  const parts: string[] = [];
  for (const f of recordFieldsAt(e, "expect")) {
    if (!isSectionName("episode-test", "expect", f.name)) {
      throw new Error(`episode-test expect has no section "${f.name}"`);
    }
    switch (f.name) {
      case "slots-equal": {
        const bare = bareNameAt(f.value, "expect.slots-equal");
        parts.push(
          bare !== undefined
            ? `slotsEqual: ${JSON.stringify(bare)}`
            : `slotsEqual: ${jsOfExpr(recordValueAt(f.value, "expect.slots-equal"), ctx)}`,
        );
        break;
      }
      case "no-panics":
        parts.push(`noPanics: ${jsOfExpr(f.value, ctx)}`);
        break;
      case "no-errors":
        parts.push(`noErrors: ${jsOfExpr(f.value, ctx)}`);
        break;
      default:
        assertNever(f.name);
    }
  }
  return `{ ${parts.join(", ")} }`;
}

function mocksJs(e: Expr, ctx: EvalCtx): string {
  const parts = recordFieldsAt(e, "given.mocks").map(
    (f) => `${fieldKey(f.name)}: ${mockScriptJs(f.value, ctx)}`,
  );
  return `{ ${parts.join(", ")} }`;
}

function mockScriptJs(v: Expr, ctx: EvalCtx): string {
  if (v.kind === "Call" && (v.callee === "ok" || v.callee === "err")) {
    const value = v.args[0] ? jsOfExpr(v.args[0], ctx) : "null";
    return `{ outcome: ${JSON.stringify(v.callee)}, value: ${value} }`;
  }
  if (v.kind === "Call" && v.callee === "delay") {
    const ms = v.args[0] ? jsOfExpr(v.args[0], ctx) : "0";
    const inner = v.args[1];
    if (inner?.kind === "Call" && (inner.callee === "ok" || inner.callee === "err")) {
      const value = inner.args[0] ? jsOfExpr(inner.args[0], ctx) : "null";
      return `{ outcome: ${JSON.stringify(inner.callee)}, value: ${value}, delayMs: ${ms} }`;
    }
  }
  throw new Error(
    "a reducer-test mock must be `ok(...)`, `err(...)`, or `delay(ms, ok(...)|err(...))`",
  );
}

/**
 * The fields a test writes for a reducer's `$event`: the event's payload, or its `el` value. Where
 * the trigger types `$event`, the runner fills in each field the test leaves out with a blank value
 * of its type; `$el` keeps the written fields.
 */
function eventPayloadJs(event: Expr | undefined, ctx: EvalCtx): string {
  if (event === undefined) return "({})";
  const { payload } = eventParts(recordValueAt(event, "given.event"));
  const el = payload.find((f) => f.name === "el");
  if (el) return jsOfExpr(el.value, ctx);
  if (payload.length === 0) return "({})";
  return jsOfExpr({ kind: "RecordLit", fields: payload, pos: event.pos }, ctx);
}
