import type {
  AppShape,
  EffectSpec,
  EmitSpec,
  EpisodeLogEntry,
  EpisodeMockPolicy,
  EpisodeStep,
  ReducerSpec,
  userPanicInfo,
} from "@kumikijs/runtime";
import {
  createEpisodeLogger,
  hydrate,
  mount,
  mountCore,
  renderToString,
  textPatchers,
  textTiles,
} from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lifecycleReducer } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { defined } from "./helpers/defined.ts";
import { freshRoot } from "./helpers/dom.ts";
import {
  beatsOf,
  eventBeat,
  recordAwaited,
  recordedLabels,
  replayableApp,
  replayedLabels,
  replayInto,
  replayRecorded,
  stepBeat,
} from "./helpers/episode-apps.ts";

type PanicInfo = ReturnType<typeof userPanicInfo>;

/** The refused effect, and the `app.error` reducer that records the report. */
function makeApp(
  declared: string[],
  cap = "storage.write",
): { app: AppShape; seen: PanicInfo[]; ran: string[] } {
  const ran: string[] = [];
  const seen: PanicInfo[] = [];
  const save: EffectSpec = {
    name: "save",
    cap,
    invoke: async (input) => {
      ran.push(String(input));
      return { kind: "ok", value: "stored" };
    },
  };
  const app: AppShape = {
    slots: { saved: { value: "none" } },
    caps: declared,
    effects: { save },
    init: [{ effect: "save", args: ["draft"] }],
    reducers: [
      {
        name: "onError",
        event: { kind: "lifecycle", name: "app.error" },
        apply: (live, payload) => {
          seen.push(payload.$event as PanicInfo);
          return { slots: live, emits: [] };
        },
      },
    ],
    root: (): { kind: "text"; text: string } => ({ kind: "text", text: "ready" }),
  };
  return { app, seen, ran };
}

let errors: string[];
let warnings: string[];
let root: HTMLElement;

beforeEach(() => {
  errors = captureConsole("error");
  warnings = captureConsole("warn");
  root = freshRoot();
});

afterEach(() => {
  vi.restoreAllMocks();
  root.remove();
});

const panicSteps = (steps: readonly EpisodeStep[]): EpisodeStep[] =>
  steps.filter((s) => s.kind === "panic");

describe("a refused effect is reported to the app (live)", () => {
  it("fires app.error with the capability category", async () => {
    const { app, seen, ran } = makeApp([]);

    const { dispose } = mount(app, root);
    await vi.waitFor(() => expect(seen).toHaveLength(1));

    expect(ran).toEqual([]);
    const info = seen[0];
    expect(info?.category).toBe("capability");
    expect(info?.message).toBe(`capability "storage.write" is not declared in app.caps`);
    expect(info?.location).toBe(`effect "save"`);
    dispose();
  });

  it("reports on the channel the verification tiers watch", async () => {
    const { app, seen } = makeApp([]);

    const { dispose } = mount(app, root);
    await vi.waitFor(() => expect(seen).toHaveLength(1));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toBe(
      `[kumiki] panic in effect "save": capability "storage.write" is not declared in app.caps`,
    );
    expect(warnings).toEqual([]);
    dispose();
  });

  it("hands the $event no stack and no cause, because nothing threw", async () => {
    const { app, seen } = makeApp([]);

    const { dispose } = mount(app, root);
    await vi.waitFor(() => expect(seen).toHaveLength(1));

    expect(seen[0]?.cause).toEqual({ _tag: "None" });
    expect(seen[0]).not.toHaveProperty("stack");
    expect(errors[0]?.split("\n")).toHaveLength(1);
    dispose();
  });

  it("records a panic step when an episode is open, so a replay shows why nothing ran", async () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const { app, seen } = makeApp([]);
    app.init = [];
    app.reducers.push({
      name: "onStart",
      event: { kind: "lifecycle", name: "app.start" },
      apply: (live) => ({ slots: live, emits: [{ effect: "save", args: ["draft"] }] }),
    });

    const { dispose } = mount(app, root, { episodeLogger: logger });
    await vi.waitFor(() => expect(seen).toHaveLength(1));

    const eps = logger.list();
    const steps = eps.flatMap((e) => panicSteps(e.steps));
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      category: "capability",
      location: `effect "save"`,
      message: `capability "storage.write" is not declared in app.caps`,
    });
    // The id the `$event` carries names the episode that holds the step.
    const owner = eps.find((e) => panicSteps(e.steps).length > 0);
    expect(seen[0]?.["episode-id"]).toEqual({ _tag: "Some", _0: owner?.id });
    dispose();
  });

  it("records the panic on the episode that owns a deferred emit, not on none", async () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const { app, seen } = makeApp([]);
    const save = app.effects.save;
    if (!save) throw new Error("fixture lost its effect");
    save.policy = { kind: "queue" };
    app.init = [];
    app.reducers.push({
      name: "onStart",
      event: { kind: "lifecycle", name: "app.start" },
      apply: (live) => ({ slots: live, emits: [{ effect: "save", args: ["draft"] }] }),
    });

    const { dispose } = mount(app, root, { episodeLogger: logger });
    await vi.waitFor(() => expect(seen).toHaveLength(1));

    const eps = logger.list();
    const owner = eps.find((e) => panicSteps(e.steps).length > 0);
    expect(owner).toBeDefined();
    // Panic before cancel: the cancel settles the episode, so a step appended
    // after it lands on one already handed to `onEpisode`.
    expect(owner?.steps.map((s) => s.kind).slice(-2)).toEqual(["panic", "effect-cancel"]);
    expect(owner?.status).toBe("panic");
    expect(seen[0]?.["episode-id"]).toEqual({ _tag: "Some", _0: owner?.id });
    dispose();
  });

  it("still reports an init-time refusal, which no episode is open around", async () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const { app, seen } = makeApp([]);

    const { dispose } = mount(app, root, { episodeLogger: logger });
    await vi.waitFor(() => expect(seen).toHaveLength(1));

    expect(logger.list().flatMap((e) => panicSteps(e.steps))).toEqual([]);
    expect(seen[0]?.["episode-id"]).toEqual({ _tag: "None" });
    expect(errors).toHaveLength(1);
    expect(seen[0]?.category).toBe("capability");
    dispose();
  });

  it("does not re-enter app.error when the handler itself emits a refused effect", async () => {
    const { app, seen } = makeApp([]);
    const handler = app.reducers[0];
    if (!handler) throw new Error("fixture lost its handler");
    handler.apply = (live, payload) => {
      seen.push(payload.$event as PanicInfo);
      return { slots: live, emits: [{ effect: "save", args: ["again"] }] };
    };

    const { dispose } = mount(app, root);
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    await vi.waitFor(() => expect(errors.length).toBeGreaterThanOrEqual(2));

    // Two refusals reported, one dispatch into `app.error`.
    expect(seen).toHaveLength(1);
    expect(errors).toHaveLength(2);
    dispose();
  });

  it("says nothing when the capability is declared", async () => {
    const { app, seen, ran } = makeApp(["storage.write"]);

    const { dispose } = mount(app, root);
    await vi.waitFor(() => expect(ran).toEqual(["draft"]));

    expect(seen).toEqual([]);
    expect(errors).toEqual([]);
    dispose();
  });

  it("leaves a presentation effect, whose cap is empty, alone", async () => {
    const { app, seen, ran } = makeApp([]);
    const save = app.effects.save;
    if (!save) throw new Error("fixture lost its effect");
    save.cap = "";

    const { dispose } = mount(app, root);
    await vi.waitFor(() => expect(ran).toEqual(["draft"]));

    expect(seen).toEqual([]);
    dispose();
  });
});

describe("a refused effect is reported to the log (SSR)", () => {
  it("records the same panic step the live path does", async () => {
    const { app, ran } = makeApp([]);

    const { snapshot } = await renderToString(app);

    expect(ran).toEqual([]);
    const steps = panicSteps(snapshot.bootstrap.steps);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      category: "capability",
      location: `effect "save"`,
      message: `capability "storage.write" is not declared in app.caps`,
    });
  });

  it("prints the same console line the live path prints", async () => {
    const { app } = makeApp([]);

    await renderToString(app);

    expect(errors).toEqual([
      `[kumiki] panic in effect "save": capability "storage.write" is not declared in app.caps`,
    ]);
    expect(warnings).toEqual([]);
  });

  it("fires no app.error, because the server pass has none to fire", async () => {
    const { app, seen } = makeApp([]);

    await renderToString(app);

    expect(seen).toEqual([]);
  });

  it("keeps the effect-start / effect-cancel pair around it, in the live path's order", async () => {
    const { app } = makeApp([]);

    const { snapshot } = await renderToString(app);

    expect(snapshot.bootstrap.steps.map((s) => s.kind)).toEqual([
      "effect-start",
      "panic",
      "effect-cancel",
    ]);
  });

  it("does not refuse an http.cancel, whose capability the live dispatcher does not check", async () => {
    const { app } = makeApp([]);
    app.effects.cancel = {
      name: "cancel",
      cap: "http.cancel",
      invoke: async () => ({ kind: "ok", value: null }),
    };
    app.init = [{ effect: "cancel", args: ["save:_"] }];

    const { snapshot } = await renderToString(app);

    expect(errors).toEqual([]);
    expect(panicSteps(snapshot.bootstrap.steps)).toEqual([]);
  });
});

/** `save` misspelled: an emit naming no effect in `app.effects`. */
const TYPO = { effect: "sve", args: ["draft"] } satisfies EmitSpec;
const TYPO_MESSAGE = `effect "sve" is not declared in app.effects`;
const TYPO_LINE = `[kumiki] panic in effect "sve": ${TYPO_MESSAGE}`;

/**
 * The kinds of an episode's steps, less the `signal-update`s each render adds:
 * the order of the reducers, effects and panics is what these cases read.
 */
const stepKinds = (steps: readonly EpisodeStep[] = []): string[] =>
  steps.map((s) => s.kind).filter((k) => k !== "signal-update");

/**
 * {@link makeApp} with its capability declared, so `save` runs wherever it is
 * emitted, and with `emits` coming out of an `app.start` reducer rather than
 * out of `app.init` — so a dispatch episode is open around them.
 */
function emitOnStart(emits: EmitSpec[]): ReturnType<typeof makeApp> {
  const made = makeApp(["storage.write"]);
  made.app.init = [];
  made.app.reducers.push(lifecycleReducer("app.start", (live) => ({ slots: live, emits })));
  return made;
}

/** Names every plain object inherits, none of them an own key of `app.effects`. */
const INHERITED = ["toString", "constructor", "__proto__"];

describe("an emit naming no effect is reported to the app (live)", () => {
  it("fires app.error with the effect category", () => {
    const { app, seen } = emitOnStart([TYPO]);

    const { dispose } = mount(app, root);

    // No waitFor: the name is looked up the moment the emit reaches the dispatcher, before any
    // policy could defer it.
    expect(seen).toMatchObject([
      {
        message: TYPO_MESSAGE,
        location: `effect "sve"`,
        "episode-id": { _tag: "None" },
        cause: { _tag: "None" },
        category: "effect",
      },
    ]);
    expect(seen[0]).not.toHaveProperty("stack");
    dispose();
  });

  it.each(INHERITED)("reports %s, an inherited key, as naming no effect", (name) => {
    const { app, seen } = emitOnStart([{ effect: name, args: ["draft"] }]);

    const { dispose } = mount(app, root);

    expect(seen).toMatchObject([{ category: "effect", location: `effect "${name}"` }]);
    expect(errors).toEqual([
      `[kumiki] panic in effect "${name}": effect "${name}" is not declared in app.effects`,
    ]);
    dispose();
  });

  it("reports on the channel the verification tiers watch, in the same header", () => {
    const { app } = emitOnStart([TYPO]);

    const { dispose } = mount(app, root);

    // One line: nothing was thrown, so there is no stack to continue it with.
    expect(errors).toEqual([TYPO_LINE]);
    expect(warnings).toEqual([]);
    dispose();
  });

  it("leaves the emits beside it to run", async () => {
    const { app, seen, ran } = emitOnStart([TYPO, { effect: "save", args: ["draft"] }]);

    const { dispose } = mount(app, root);
    await vi.waitFor(() => expect(ran).toEqual(["draft"]));

    expect(seen.map((s) => s.location)).toEqual([`effect "sve"`]);
    dispose();
  });

  it("records a panic step on the episode the emit came from, and no effect-start", () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const { app, seen } = emitOnStart([TYPO]);

    const { dispose } = mount(app, root, { episodeLogger: logger });

    const owner = logger.list().find((e) => panicSteps(e.steps).length > 0);
    expect(owner?.trigger).toMatchObject({ kind: "lifecycle", target: "app.start" });
    // The emitting reducer, the report, then the `app.error` reducer joining
    // the same episode. No `effect-start` and no `effect-cancel`: nothing was
    // claimed, so there is nothing to release.
    expect(stepKinds(owner?.steps)).toEqual(["reducer", "panic", "reducer"]);
    const step = panicSteps(owner?.steps ?? [])[0];
    expect(step).toMatchObject({
      category: "effect",
      location: `effect "sve"`,
      message: TYPO_MESSAGE,
    });
    expect(step).not.toHaveProperty("stack");
    expect(owner?.status).toBe("panic");
    expect(seen[0]?.["episode-id"]).toEqual({ _tag: "Some", _0: owner?.id });
    dispose();
  });

  it("records the panic on the episode a deferred effect's result reopens", async () => {
    // A queued effect launches from a promise tail, after the episode that
    // emitted it closed. Its `.ok` reducer runs with that episode back in
    // focus, so an emit from there belongs to it — the step lands there, and
    // `episode-id` names it, rather than an episode of its own or none.
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const { app, seen } = emitOnStart([{ effect: "save", args: ["draft"] }]);
    defined(app.effects.save, "the fixture's effect").policy = { kind: "queue" };
    app.reducers.push({
      name: "onSaved",
      event: { kind: "effect", effect: "save", outcome: "ok" },
      apply: (live) => ({ slots: live, emits: [TYPO] }),
    });

    const { dispose } = mount(app, root, { episodeLogger: logger });
    await vi.waitFor(() => expect(seen).toHaveLength(1));

    const owner = logger.list().find((e) => panicSteps(e.steps).length > 0);
    expect(owner?.trigger).toMatchObject({ kind: "lifecycle", target: "app.start" });
    expect(stepKinds(owner?.steps)).toEqual([
      "reducer",
      "effect-start",
      "effect-end",
      "reducer",
      "panic",
      "reducer",
    ]);
    expect(seen[0]?.["episode-id"]).toEqual({ _tag: "Some", _0: owner?.id });
    dispose();
  });

  it("still reports an init-time emit, which no episode is open around", () => {
    const logger = createEpisodeLogger({ memoryMax: 10 });
    const { app, seen } = makeApp(["storage.write"]);
    app.init = [TYPO];

    const { dispose } = mount(app, root, { episodeLogger: logger });

    // The answer the refusal above gets at the same moment: no episode to hold
    // the step, so the console and `app.error` are the whole report.
    expect(logger.list().flatMap((e) => panicSteps(e.steps))).toEqual([]);
    expect(errors).toEqual([TYPO_LINE]);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.category).toBe("effect");
    expect(seen[0]?.["episode-id"]).toEqual({ _tag: "None" });
    dispose();
  });

  it("does not re-enter app.error when the handler itself emits it", () => {
    const { app, seen } = makeApp(["storage.write"]);
    app.init = [TYPO];
    defined(app.reducers[0], "the fixture's handler").apply = (live, payload) => {
      seen.push(payload.$event as PanicInfo);
      return { slots: live, emits: [TYPO] };
    };

    const { dispose } = mount(app, root);

    // Two reports, one dispatch into `app.error`.
    expect(errors).toEqual([TYPO_LINE, TYPO_LINE]);
    expect(seen).toHaveLength(1);
    dispose();
  });

  it("runs a standard effect, which the mount installs before anything dispatches", async () => {
    // The program declares no `log`; the mount registers it, so the name is a
    // key of `app.effects` by the time `app.start` emits it.
    const logged: unknown[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logged.push(args[1]);
    });
    const entry = { level: "info", message: "boot", data: {} };
    const { app, seen } = emitOnStart([{ effect: "log", args: [entry] }]);
    app.caps = ["log.write"];

    const { dispose } = mount(app, root);
    await vi.waitFor(() => expect(logged).toEqual([entry]));

    expect(errors).toEqual([]);
    expect(seen).toEqual([]);
    dispose();
  });

  it.each([
    "toast",
    "confirm",
    "navigate",
  ])("reports %s when the mountCore host installed nothing that registers it", (name) => {
    // No `builtins` and no `routing`: the only way a compiled program reaches this branch.
    const { app, seen } = emitOnStart([{ effect: name, args: [{}] }]);

    const { dispose } = mountCore(app, root, { tiles: textTiles, tilePatchers: textPatchers });

    expect(errors).toEqual([
      `[kumiki] panic in effect "${name}": effect "${name}" is not declared in app.effects`,
    ]);
    expect(seen).toMatchObject([{ category: "effect", location: `effect "${name}"` }]);
    dispose();
  });

  it("says nothing for an http.cancel naming an id nothing is running under", () => {
    // The effect is known and only the id it is handed is not: cancellation's
    // idempotent no-op, not an emit the dispatcher cannot run.
    const { app, seen } = emitOnStart([{ effect: "cancel", args: ["save:_"] }]);
    app.caps = ["storage.write", "http.cancel"];
    app.effects.cancel = {
      name: "cancel",
      cap: "http.cancel",
      invoke: async () => ({ kind: "ok", value: null }),
    };

    const { dispose } = mount(app, root);

    expect(errors).toEqual([]);
    expect(seen).toEqual([]);
    dispose();
  });
});

describe("an emit naming no effect is reported to the log (SSR)", () => {
  it("records the panic step the live path does, with no effect-start / effect-cancel pair", async () => {
    const { app, seen } = makeApp(["storage.write"]);
    app.init = [TYPO];

    const { snapshot } = await renderToString(app);

    // A refused capability is bracketed by a start and a cancel, because the
    // pass has an effect to claim a start for. Here it has none, so the step
    // is the whole record — and with no start claimed, nothing is left
    // pending to keep the bootstrap episode from committing.
    expect(snapshot.bootstrap.steps.map((s) => s.kind)).toEqual(["panic"]);
    expect(snapshot.bootstrap.steps[0]).toMatchObject({
      category: "effect",
      location: `effect "sve"`,
      message: TYPO_MESSAGE,
    });
    expect(snapshot.bootstrap.status).toBe("panic");
    // The server pass has no `app.error` to fire, here as for the refusal.
    expect(seen).toEqual([]);
  });

  it("prints the same console line the live path prints", async () => {
    const { app } = makeApp(["storage.write"]);
    app.init = [TYPO];

    await renderToString(app);

    expect(errors).toEqual([TYPO_LINE]);
    expect(warnings).toEqual([]);
  });

  it("leaves the init emits beside it to run", async () => {
    const { app, ran } = makeApp(["http.post"], "http.post");
    app.init = [TYPO, { effect: "save", args: ["draft"] }];

    const { snapshot } = await renderToString(app);

    expect(ran).toEqual(["draft"]);
    expect(snapshot.bootstrap.steps.map((s) => s.kind)).toEqual([
      "panic",
      "effect-start",
      "effect-end",
    ]);
  });

  it.each(INHERITED)("reports %s, an inherited key, as naming no effect", async (name) => {
    const { app } = makeApp(["storage.write"]);
    app.init = [{ effect: name, args: ["draft"] }];

    const { snapshot } = await renderToString(app);

    expect(snapshot.bootstrap.steps).toMatchObject([
      { kind: "panic", category: "effect", location: `effect "${name}"` },
    ]);
  });

  it("reports one a follow-up emits, and the bootstrap episode still commits", async () => {
    // The `.ok` reducer runs inside the effect's own scope, so the report lands there, before the
    // scope closes; with no start claimed for it, nothing is left pending.
    const { app } = makeApp(["http.post"], "http.post");
    app.reducers.push({
      name: "onSaved",
      event: { kind: "effect", effect: "save", outcome: "ok" },
      apply: (live) => ({ slots: live, emits: [TYPO] }),
    });

    const { snapshot } = await renderToString(app);

    expect(stepKinds(snapshot.bootstrap.steps)).toEqual([
      "effect-start",
      "effect-end",
      "reducer",
      "panic",
    ]);
    expect(snapshot.bootstrap.status).toBe("panic");
    expect(errors).toEqual([TYPO_LINE]);
  });

  it("adds no second line and no app.error when the client hydrates it", async () => {
    const { app, seen } = makeApp(["storage.write"]);
    app.init = [TYPO];
    const rendered = await renderToString(app);

    const handle = hydrate(app, root, rendered, { episodeLogger: createEpisodeLogger() });

    expect(errors).toEqual([TYPO_LINE]);
    expect(seen).toEqual([]);
    expect(handle.episodes()[0]).toMatchObject({
      id: rendered.bootstrapEpisode.id,
      status: "panic",
    });
    handle.dispose();
  });
});

/**
 * The standard effects a full mount registers onto an app that declares none, each with the
 * capability it is registered under.
 */
const installedCaps = ((): Record<string, string> => {
  const { app } = makeApp([]);
  app.effects = {};
  app.init = [];
  const at = freshRoot();
  mount(app, at).dispose();
  at.remove();
  return Object.fromEntries(Object.entries(app.effects).map(([name, eff]) => [name, eff.cap]));
})();
const installed = Object.keys(installedCaps);

describe("an emit of a standard effect waits for the page on the server", () => {
  it("knows all seven, so the cases below cannot pass on an empty list", () => {
    expect([...installed].sort()).toEqual([
      "confirm",
      "log",
      "navigate",
      "navigate-back",
      "navigate-replace",
      "scroll-to",
      "toast",
    ]);
  });

  it.each(
    installed,
  )("reports nothing for %s, and defers it to the page that hydrates", async (name) => {
    // Reporting it would put a panic on the console of every server render of a valid program
    // whose `init` emits one, and ship its bootstrap as `"panic"`.
    const { app } = makeApp([]);
    app.effects = {};
    app.init = [{ effect: name, args: [{}] }];

    const { snapshot } = await renderToString(app);

    expect(errors).toEqual([]);
    expect(snapshot.bootstrap.steps).toEqual([]);
    expect(snapshot.bootstrap.status).toBe("completed");
    expect(snapshot.bootstrap.deferred).toEqual([{ effect: name, args: [{}] }]);
  });
});

/**
 * An app under `caps` whose `submit` reducer emits `emits`. `save`, gated on `storage.write` and
 * under `policy`, and `other`, a presentation effect, are the effects it declares. `onSaved` adds
 * a `saved` reducer that writes `save`'s result into the `saved` slot. It has no `app.error`
 * reducer, so a refusal adds no step past the dispatcher's own.
 */
function submitting(
  caps: string[],
  emits: EmitSpec[],
  policy?: EffectSpec["policy"],
  { onSaved = false }: { onSaved?: boolean } = {},
): ReturnType<typeof replayableApp> {
  const saved: ReducerSpec = {
    name: "saved",
    event: { kind: "effect", effect: "save", outcome: "ok" },
    apply: (live, payload) => ({ slots: { ...live, saved: payload.$1 }, emits: [] }),
  };
  return replayableApp({
    slots: { saved: { value: "none" } },
    caps,
    effects: {
      save: {
        name: "save",
        cap: "storage.write",
        ...(policy ? { policy } : {}),
        invoke: async () => ({ kind: "ok", value: "stored" }),
      },
      other: { name: "other", cap: "", invoke: async () => ({ kind: "ok", value: null }) },
    },
    reducers: [
      {
        name: "submit",
        event: { kind: "ui", ev: "click" },
        apply: (live) => ({ slots: live, emits }),
      },
      ...(onSaved ? [saved] : []),
    ],
  });
}

/** Click `submit` `clicks` times on a live mount of `app`, and hand back each click's episode. */
const recordSubmits = (app: AppShape, clicks = 1) =>
  recordAwaited(
    app,
    ({ dispatch }) => {
      for (let i = 0; i < clicks; i++) dispatch("submit", {});
    },
    clicks,
  );

/** A log of one `submit` click, whose reducer emitted `effect`: all replay needs to run it. */
const submitLog = (effect: string): EpisodeLogEntry[] => [
  {
    id: "ep_1",
    trigger: { kind: "ui.click", target: "SubmitBtn" },
    steps: [{ kind: "reducer", name: "submit", "slot-diffs": [], emits: [effect] }],
    status: "completed",
  },
];

/** Every capability a standard effect is gated on. */
const STANDARD_CAPS = ["log.write", "nav.push", "nav.replace", "nav.back", "notification.show"];

const SAVE = { effect: "save", args: ["draft"] } satisfies EmitSpec;
const OTHER = { effect: "other", args: [{}] } satisfies EmitSpec;

const SAVE_REFUSED = {
  message: `capability "storage.write" is not declared in app.caps`,
  location: `effect "save"`,
  category: "capability",
};

describe("a refused emit replays as a refusal", () => {
  it.each([
    {
      refused: "an emit naming no effect",
      caps: ["storage.write"],
      emits: [TYPO],
      policy: undefined,
      labels: ["reducer submit", "panic"],
      panic: { message: TYPO_MESSAGE, location: `effect "sve"`, category: "effect" },
    },
    {
      refused: "an effect whose capability app.caps lacks",
      caps: [],
      emits: [SAVE],
      policy: undefined,
      labels: ["reducer submit", "panic"],
      panic: SAVE_REFUSED,
    },
    {
      refused: "the same effect under queue, which claims its start at the emit",
      caps: [],
      emits: [SAVE],
      policy: { kind: "queue" as const },
      labels: ["reducer submit", "effect-start save", "panic", "effect-cancel save"],
      panic: SAVE_REFUSED,
    },
    {
      refused: "the same effect under debounce, which claims its start at the emit",
      caps: [],
      emits: [SAVE],
      policy: { kind: "debounce" as const, ms: 1 },
      labels: ["reducer submit", "effect-start save", "panic", "effect-cancel save"],
      panic: SAVE_REFUSED,
    },
    ...[
      { kind: "once" as const },
      { kind: "throttle" as const, ms: 1000 },
      { kind: "latest" as const },
      { kind: "latest-per-key" as const, keyOf: String },
    ].map((policy) => ({
      refused: `the first emit of the same effect under ${policy.kind}, which claims its start as it launches`,
      caps: [],
      emits: [SAVE],
      policy,
      labels: ["reducer submit", "panic"],
      panic: SAVE_REFUSED,
    })),
    {
      refused: "an emit naming no effect, ahead of one the dispatcher runs",
      caps: ["storage.write"],
      emits: [TYPO, SAVE],
      policy: undefined,
      labels: ["reducer submit", "panic", "effect-start save", "effect-end save"],
      panic: { message: TYPO_MESSAGE, location: `effect "sve"`, category: "effect" },
    },
  ])("replays $refused with the steps and the panic the run recorded", async (row) => {
    const recorded = await recordSubmits(submitting(row.caps, row.emits, row.policy));
    expect(recordedLabels(recorded)).toEqual([row.labels]);

    const { report, events } = replayRecorded(
      submitting(row.caps, row.emits, row.policy),
      recorded,
    );

    expect(beatsOf(events, eventBeat)).toEqual(
      beatsOf(
        recorded.flatMap((ep) => ep.steps),
        stepBeat,
      ),
    );
    expect(report.panics).toEqual([{ episodeId: recorded[0]?.id, ...row.panic }]);
  });

  it.each([
    {
      refused: "an effect under once emitted twice by one reducer",
      emits: [SAVE, SAVE],
      policy: { kind: "once" as const },
      clicks: 1,
      run: [["reducer submit", "panic"]],
      replayed: [["reducer submit", "panic", "panic"]],
    },
    {
      refused: "an effect under once emitted in two episodes",
      emits: [SAVE],
      policy: { kind: "once" as const },
      clicks: 2,
      run: [["reducer submit", "panic"], ["reducer submit"]],
      replayed: [
        ["reducer submit", "panic"],
        ["reducer submit", "panic"],
      ],
    },
    {
      refused: "an effect under throttle emitted twice inside its window",
      emits: [SAVE, SAVE],
      policy: { kind: "throttle" as const, ms: 1000 },
      clicks: 1,
      run: [["reducer submit", "panic"]],
      replayed: [["reducer submit", "panic", "panic"]],
    },
    {
      refused: "an effect under debounce emitted twice",
      emits: [SAVE, SAVE],
      policy: { kind: "debounce" as const, ms: 1 },
      clicks: 1,
      run: [
        [
          "reducer submit",
          "effect-start save",
          "effect-cancel save",
          "effect-start save",
          "panic",
          "effect-cancel save",
        ],
      ],
      replayed: [
        [
          "reducer submit",
          "effect-start save",
          "panic",
          "effect-cancel save",
          "effect-start save",
          "panic",
          "effect-cancel save",
        ],
      ],
    },
    {
      refused: "an effect under queue, ahead of an emit the dispatcher runs",
      emits: [SAVE, OTHER],
      policy: { kind: "queue" as const },
      clicks: 1,
      run: [
        [
          "reducer submit",
          "effect-start save",
          "effect-start other",
          "panic",
          "effect-cancel save",
          "effect-end other",
        ],
      ],
      replayed: [
        [
          "reducer submit",
          "effect-start save",
          "panic",
          "effect-cancel save",
          "effect-start other",
          "effect-end other",
        ],
      ],
    },
  ])("refuses each emit of $refused as if it were the effect's only one", async (row) => {
    // Replay keeps no policy state across emits, as it keeps none for the emits it dispatches.
    const recorded = await recordSubmits(submitting([], row.emits, row.policy), row.clicks);
    expect(recordedLabels(recorded)).toEqual(row.run);

    const { report, events } = replayRecorded(submitting([], row.emits, row.policy), recorded);

    expect(replayedLabels(events)).toEqual(row.replayed);
    expect(report.panics.map(({ episodeId: _, ...panic }) => panic)).toEqual(
      row.replayed.flat().flatMap((label) => (label === "panic" ? [SAVE_REFUSED] : [])),
    );
  });

  it.each<[string, EpisodeMockPolicy]>([
    ["a fixed ok mock", { policy: "fixed", outcome: "ok", value: "stored" }],
    ["a from-log mock", { policy: "from-log" }],
  ])("refuses an emit whose effect has %s, which the emit never reaches", async (_, mock) => {
    const make = (): ReturnType<typeof replayableApp> =>
      submitting([], [SAVE], undefined, { onSaved: true });
    const recorded = await recordSubmits(make());

    const { report, events } = replayRecorded(make(), recorded, { save: mock });

    expect(replayedLabels(events)).toEqual([["reducer submit", "panic"]]);
    expect(report.finalSlots.saved).toBe("none");
    expect(report.panics).toEqual([{ episodeId: recorded[0]?.id, ...SAVE_REFUSED }]);
  });

  it.each([
    {
      dispatched: "an effect under a capability app.caps declares",
      caps: ["storage.write"],
      cap: "storage.write",
    },
    { dispatched: "a presentation effect, whose cap is empty", caps: [], cap: "" },
  ])("replays $dispatched as the run dispatched it", async (row) => {
    const make = (): ReturnType<typeof replayableApp> => {
      const app = submitting(row.caps, [SAVE]);
      defined(app.effects.save, "the fixture's effect").cap = row.cap;
      return app;
    };
    const recorded = await recordSubmits(make());

    const { report, events } = replayRecorded(make(), recorded);

    expect(beatsOf(events, eventBeat)).toEqual(
      beatsOf(
        recorded.flatMap((ep) => ep.steps),
        stepBeat,
      ),
    );
    expect(report.panics).toEqual([]);
  });

  it.each(
    installed,
  )("does not refuse %s, a standard effect whose capability app.caps declares", (name) => {
    // A compiled program's table holds no standard effect until a mount installs it, and replay
    // mounts nothing.
    const app = submitting(STANDARD_CAPS, [{ effect: name, args: [{}] }]);
    app.effects = {};

    expect(replayInto(app, submitLog(name)).panics).toEqual([]);
  });

  it.each(
    installed.filter((name) => installedCaps[name] !== ""),
  )("refuses %s without the capability the mount installs it under, as the run did", async (name) => {
    const cap = installedCaps[name];
    const make = (): ReturnType<typeof replayableApp> =>
      submitting(
        STANDARD_CAPS.filter((c) => c !== cap),
        [{ effect: name, args: [{}] }],
      );
    const recorded = await recordSubmits(make());
    expect(recordedLabels(recorded)).toEqual([["reducer submit", "panic"]]);
    const app = make();
    app.effects = {};

    const { report, events } = replayRecorded(app, recorded);

    expect(beatsOf(events, eventBeat)).toEqual(
      beatsOf(
        recorded.flatMap((ep) => ep.steps),
        stepBeat,
      ),
    );
    expect(report.panics).toEqual([
      {
        episodeId: recorded[0]?.id,
        message: `capability "${cap}" is not declared in app.caps`,
        location: `effect "${name}"`,
        category: "capability",
      },
    ]);
  });

  it("does not refuse an http.cancel, which releases a request rather than launching one", () => {
    const app = submitting([], [{ effect: "cancel", args: ["save:_"] }]);
    app.effects.cancel = {
      name: "cancel",
      cap: "http.cancel",
      invoke: async () => ({ kind: "ok", value: null }),
    };

    expect(replayInto(app, submitLog("cancel")).panics).toEqual([]);
  });

  it.each([
    "effect-start",
    "panic",
    "effect-cancel",
  ])("stops at the refusal's %s when the observer says so", (kind) => {
    const app = submitting([], [SAVE], { kind: "queue" });
    const seen: string[] = [];

    const report = replayInto(app, submitLog("save"), (ev) => {
      seen.push(ev.kind);
      return ev.kind === kind ? "stop" : "continue";
    });

    expect(seen.at(-1)).toBe(kind);
    expect(report.stoppedAt).toBe(seen.filter((k) => k !== "episode-start").length);
  });
});
