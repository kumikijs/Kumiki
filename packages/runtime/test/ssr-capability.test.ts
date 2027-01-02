import type {
  AppShape,
  CapabilityProvider,
  EffectResult,
  EffectSpec,
  ReducerSpec,
} from "@kumikijs/runtime";
import { createEpisodeLogger, hydrate, mount, renderToString } from "@kumikijs/runtime";
import type { Mock } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordedRender } from "./helpers/bootstrap.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";

type Built = {
  app: AppShape;
  /** Called once per effect the SSR pass actually invoked, in order. */
  ran: string[];
};

/** The effect's own answer, or the provider's for a capability only a provider answers on a server. */
function makeInvoke(cap: string, ran: string[], value: unknown): EffectSpec["invoke"] {
  return async (input, caps, signal, item) => {
    const provider = cap.startsWith("http.") ? undefined : caps.provider(cap);
    if (provider) return await provider(input, caps, signal, item);
    ran.push(`${String(value)}:${String(input)}`);
    return { kind: "ok", value };
  };
}

function makeApp(cap: string, declared: string[]): Built {
  const ran: string[] = [];
  const save: EffectSpec = { name: "save", cap, invoke: makeInvoke(cap, ran, "stored") };
  const app: AppShape = {
    slots: { saved: { value: "none" } },
    caps: declared,
    effects: { save },
    init: [{ effect: "save", args: ["draft"] }],
    reducers: [
      {
        name: "onSaved",
        event: { kind: "effect", effect: "save", outcome: "ok" },
        apply: (_live, payload) => ({ slots: { saved: payload.$1 as string }, emits: [] }),
      },
    ],
    root: (): { kind: "text"; text: string } => ({
      kind: "text",
      text: `saved: ${String(app.live?.saved ?? "none")}`,
    }),
  };
  return { app, ran };
}

let errors: string[];

beforeEach(() => {
  errors = captureConsole();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("the SSR pass gates an effect on its capability", () => {
  it("does not invoke an effect whose capability is not in app.caps", async () => {
    const { app, ran } = makeApp("storage.write", []);

    const { html, snapshot } = await renderToString(app);

    expect(ran).toEqual([]);
    expect(snapshot.slots.saved).toBe("none");
    expect(html).toContain("saved: none");
  });

  it.each([
    ["declared", "http.post", ["http.post"]],
    ["a standard presentation effect's empty", "", []],
  ])("invokes one whose capability is %s", async (_what, cap, declared) => {
    const { app, ran } = makeApp(cap, declared);

    const { html, snapshot } = await renderToString(app);

    expect(ran).toEqual(["stored:draft"]);
    expect(snapshot.slots.saved).toBe("stored");
    expect(html).toContain("saved: stored");
  });

  it("reports in the words the live dispatcher uses", async () => {
    const { app } = makeApp("storage.write", []);

    await renderToString(app);

    expect(errors).toEqual([
      `[kumiki] panic in effect "save": capability "storage.write" is not declared in app.caps`,
    ]);
  });

  it("does not reach a host provider for an undeclared capability", async () => {
    const provider: Mock<CapabilityProvider> = vi.fn(async () => ({
      kind: "ok" as const,
      value: "from-provider",
    }));
    const { app, ran } = makeApp("storage.write", []);

    const { snapshot } = await renderToString(app, { providers: { "storage.write": provider } });

    expect(provider).not.toHaveBeenCalled();
    expect(ran).toEqual([]);
    expect(snapshot.slots.saved).toBe("none");
  });

  it("gates a follow-up emit a reducer produces, not only an init one", async () => {
    const { app, ran } = makeApp("http.post", ["http.post"]);
    app.effects.audit = {
      name: "audit",
      cap: "http.put",
      invoke: makeInvoke("http.put", ran, "audited"),
    };
    const onSaved = app.reducers[0];
    if (!onSaved) throw new Error("fixture lost its reducer");
    onSaved.apply = (_live, payload) => ({
      slots: { saved: payload.$1 as string },
      emits: [{ effect: "audit", args: ["saved"] }],
    });

    await renderToString(app);

    expect(ran).toEqual(["stored:draft"]);
    expect(errors).toEqual([
      `[kumiki] panic in effect "audit": capability "http.put" is not declared in app.caps`,
    ]);
  });

  it("leaves a declared sibling in the same init alone", async () => {
    const { app, ran } = makeApp("http.post", ["http.get"]);
    app.effects.ping = {
      name: "ping",
      cap: "http.get",
      invoke: makeInvoke("http.get", ran, "pinged"),
    };
    app.init.push({ effect: "ping", args: ["hello"] });

    const { bootstrapEpisode } = await renderToString(app);

    expect(ran).toEqual(["pinged:hello"]);
    expect(bootstrapEpisode.status).toBe("panic");
    expect(bootstrapEpisode.steps.map((s) => s.kind)).toEqual([
      "effect-start",
      "panic",
      "effect-cancel",
      "effect-start",
      "effect-end",
    ]);
  });
});

it("the SSR pass hands a provider a signal, which is not aborted", async () => {
  const { app } = makeApp("telemetry.track", ["telemetry.track"]);
  const { snapshot } = await renderToString(app, {
    providers: {
      "telemetry.track": (_input, _caps, signal) => {
        signal.throwIfAborted();
        return { kind: "ok", value: "sent" };
      },
    },
  });
  expect(snapshot.slots.saved).toBe("sent");
});

describe("the SSR pass reads a provider result that is not {kind, value}", () => {
  it.each<[string, unknown, string]>([
    ["a record with no kind", { ok: true }, '{"ok":true}'],
    ["undefined", undefined, "undefined"],
  ])("as the request's err when it is %s, and still renders", async (_, returned, shown) => {
    const { app } = makeApp("telemetry.track", ["telemetry.track"]);

    const { html, snapshot } = await renderToString(app, {
      providers: { "telemetry.track": () => returned as EffectResult },
    });

    expect(snapshot.slots.saved).toBe("none");
    expect(html).toContain("saved: none");
    expect(errors).toEqual([
      expect.stringContaining(`effect "save" returned an error with no .err reducer: `),
    ]);
    expect(errors[0]).toContain(
      `effect "save" (telemetry.track) resolved to ${shown}, not {kind, value}`,
    );
  });
});

describe("the bootstrap episode records the skip", () => {
  it("shows the effect that would have run, then why, then its cancel, and commits", async () => {
    const { app } = makeApp("storage.write", []);

    const { recorded } = await recordedRender(app);

    expect(recorded.status).toBe("panic");
    expect(recorded.steps.map((s) => s.kind)).toEqual(["effect-start", "panic", "effect-cancel"]);
    const [start, panic, cancel] = recorded.steps;
    expect(start).toMatchObject({ kind: "effect-start", name: "save", args: "draft" });
    expect(panic).toMatchObject({ kind: "panic", category: "capability" });
    expect(cancel).toMatchObject({ kind: "effect-cancel", targetId: "save" });
  });

  it("leaves a declared effect's chain intact", async () => {
    const { app } = makeApp("http.post", ["http.post"]);

    const { bootstrapEpisode } = await renderToString(app);

    expect(bootstrapEpisode.steps.map((s) => s.kind)).toEqual([
      "effect-start",
      "effect-end",
      "reducer",
      "signal-update",
    ]);
  });
});

describe("after hydration", () => {
  it("leaves the slot at its default, because init does not run again", async () => {
    const { app, ran } = makeApp("storage.write", []);
    const rendered = await renderToString(app);
    const handle = hydrate(app, freshRoot(), rendered, { episodeLogger: createEpisodeLogger() });

    expect(app.live?.saved).toBe("none");
    expect(ran).toEqual([]);
    expect(handle.episodes()[0]?.trigger.kind).toBe("ssr.hydrate");
    handle.dispose();
  });
});

type Delivery = {
  /** What `load` answers on each attempt, in turn. */
  answers: ReadonlyArray<() => unknown>;
  retry?: EffectSpec["retry"];
  /** The reducer that writes the bind into `got`: `load`'s `.ok` or `.err`, or `app.http`'s 5xx one. */
  on: "ok" | "err" | "5xx";
  bind: "$1" | "$2";
};

/** An app whose init emits `load("draft")`, with one reducer that writes `bind` into `got`. */
function deliveryApp(d: Delivery): AppShape {
  const answers = [...d.answers];
  const load: EffectSpec = {
    name: "load",
    cap: "http.get",
    httpError: true,
    invoke: async () => {
      const answer = answers.shift();
      if (!answer) throw new Error("load made an attempt it had no answer for");
      return answer() as EffectResult;
    },
    ...(d.retry ? { retry: d.retry } : {}),
  };
  const apply: ReducerSpec["apply"] = (_live, payload) => ({
    slots: { got: payload[d.bind] },
    emits: [],
  });
  const reducer: ReducerSpec =
    d.on === "5xx"
      ? { name: "serverDown", event: { kind: "lifecycle", name: "app.http-5xx" }, apply }
      : { name: "loaded", event: { kind: "effect", effect: "load", outcome: d.on }, apply };
  return {
    slots: { got: { value: "none" } },
    caps: ["http.get"],
    effects: { load },
    init: [{ effect: "load", args: ["draft"] }],
    reducers: [reducer],
    ...(d.on === "5xx" ? { http: { on5xx: "serverDown" } } : {}),
    root: () => ({ kind: "text", text: "page" }),
  };
}

const unavailable = (): EffectResult => ({ kind: "err", value: { status: 503, message: "busy" } });

describe("the SSR pass delivers an effect's result as a mount does", () => {
  it.each<[string, Delivery, unknown]>([
    [
      "hands .ok the emit's input as $2",
      { answers: [() => ({ kind: "ok", value: "stored" })], on: "ok", bind: "$2" },
      "draft",
    ],
    [
      "makes the attempts retry= names after a 503",
      {
        answers: [unavailable, () => ({ kind: "ok", value: "second" })],
        retry: { kind: "linear", n: 2, ms: 1 },
        on: "ok",
        bind: "$1",
      },
      "second",
    ],
    [
      "fails an invoke that throws with an HttpError of no status",
      {
        answers: [
          () => {
            throw new Error("down");
          },
        ],
        on: "err",
        bind: "$1",
      },
      { status: 0, message: "Error: down", body: { _tag: "None" }, headers: {} },
    ],
    [
      "fails an invoke that resolves to no result as one that throws",
      { answers: [() => undefined], on: "err", bind: "$1" },
      {
        status: 0,
        message: 'Error: effect "load" (http.get) resolved to undefined, not {kind, value}',
        body: { _tag: "None" },
        headers: {},
      },
    ],
    [
      "hands the app.http 5xx reducer the effect's name as $2",
      { answers: [unavailable], on: "5xx", bind: "$2" },
      "load",
    ],
  ])("%s", async (_what, d, got) => {
    const { snapshot } = await renderToString(deliveryApp(d));
    expect(snapshot.slots.got).toEqual(got);

    const app = deliveryApp(d);
    const handle = mount(app, freshRoot());
    try {
      await vi.waitFor(() => expect(app.live?.got).toEqual(got));
    } finally {
      handle.dispose();
    }
  });
});
