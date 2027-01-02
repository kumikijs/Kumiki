import type { AppShape, EffectResult, EffectSpec, ReducerSpec } from "@kumikijs/runtime";
import { _stdlib, hydrate, mount, renderToString } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { ok } from "./helpers/answered-app.ts";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import {
  type LoggedMount,
  mountLogged,
  type ReplayableApp,
  recordAwaited,
  replayableApp,
  replayRecorded,
} from "./helpers/episode-apps.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const CAP = "app.save";

type Asked = {
  /** Emits `work` with `input`. */
  work: (input: string) => void;
  cancel: (input: string) => void;
  /** Answers the oldest request that has had no answer. */
  answer: (result: EffectResult) => Promise<void>;
  pass: (ms: number) => Promise<void>;
  /** What the page shows, asked anew at each render: `.running`, then the inputs of `about` that run. */
  shown: () => string;
  /** How often the page was drawn. */
  drawn: () => number;
  /** What each reducer found `.running` to be, in order. */
  found: string[];
};

type Options = {
  effect?: Partial<EffectSpec>;
  caps?: string[];
  /** Whether the app has a reducer on each result of `work`. */
  handled?: boolean;
  /** Whether the page asks anything. */
  asks?: boolean;
};

function mountAsked({ effect, caps = [CAP], handled = false, asks = true }: Options = {}): Asked {
  const answers: ((result: EffectResult) => void)[] = [];
  const found: string[] = [];
  let drawn = 0;
  const inputOf = (payload: Record<string, unknown>) => (payload.$el as { input: string }).input;
  const finds = (reducer: string): void => {
    found.push(`${reducer} ${_stdlib.running(app, "work")}`);
  };
  const emits = (
    name: string,
    emitted: (input: string) => { effect: string; args: unknown[] },
  ): ReducerSpec => ({
    name,
    event: { kind: "ui", ev: "click" },
    apply: (_live, payload) => {
      finds(name);
      const input = inputOf(payload);
      return { slots: {}, emits: [{ ...emitted(input), id: `${name}#${input}` }] };
    },
  });
  const app: AppShape = bareApp({
    caps: [...caps, "http.cancel"],
    effects: {
      work: {
        name: "work",
        cap: CAP,
        invoke: () => new Promise((answer) => answers.push(answer)),
        ...effect,
      },
      cancel: { name: "cancel", cap: "http.cancel", invoke: async () => ok("") },
    },
    reducers: [
      emits("go", (input) => ({ effect: "work", args: [input] })),
      emits("stop", (input) => ({ effect: "cancel", args: [`go#${input}`] })),
      ...(handled ? (["ok", "err"] as const) : []).map((outcome) => ({
        name: outcome,
        event: { kind: "effect" as const, effect: "work", outcome },
        apply: () => {
          finds(outcome);
          return { slots: {}, emits: [] };
        },
      })),
    ],
    root: () => {
      drawn++;
      if (!asks) return { kind: "text", text: "" };
      const about = ["a", "b"].filter((input) => _stdlib.running(app, "work", input));
      return { kind: "text", text: [_stdlib.running(app, "work"), ...about].join(" ") };
    },
  });
  const { root, dispatch, dispose } = mountLogged(app);
  onTestFinished(dispose);
  const pass = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
  };
  return {
    work: (input) => dispatch("go", { input }),
    cancel: (input) => dispatch("stop", { input }),
    answer: async (result) => {
      await pass(0);
      answers.shift()?.(result);
      await pass(0);
    },
    pass,
    shown: () => root.textContent ?? "",
    drawn: () => drawn,
    found,
  };
}

const failed: EffectResult = { kind: "err", value: "no" };

describe("an effect is running from its emit until its result", () => {
  const policies: [string, EffectSpec["policy"]][] = [
    ["no policy", undefined],
    ["latest", { kind: "latest" }],
    ["latest-per-key", { kind: "latest-per-key", keyOf: String }],
    ["queue", { kind: "queue" }],
    ["throttle", { kind: "throttle", ms: 1000 }],
    ["skip-while-running", { kind: "skip-while-running" }],
    ["once", { kind: "once" }],
  ];

  it.each(policies)("under %s", async (_name, policy) => {
    const { work, answer, shown } = mountAsked(policy ? { effect: { policy } } : {});
    expect(shown()).toBe("false");
    work("a");
    expect(shown()).toBe("true a");
    await answer(ok("done"));
    expect(shown()).toBe("false");
  });

  it("under debounce, the wait before its request included", async () => {
    const { work, answer, pass, shown } = mountAsked({
      effect: { policy: { kind: "debounce", ms: 100 } },
    });
    work("a");
    expect(shown()).toBe("true a");
    work("b");
    expect(shown()).toBe("true b");
    await pass(100);
    expect(shown()).toBe("true b");
    await answer(ok("done"));
    expect(shown()).toBe("false");
  });

  it("while it waits in a queue behind another", async () => {
    const { work, answer, shown } = mountAsked({ effect: { policy: { kind: "queue" } } });
    work("a");
    work("b");
    expect(shown()).toBe("true a b");
    await answer(ok("done"));
    expect(shown()).toBe("true b");
    await answer(ok("done"));
    expect(shown()).toBe("false");
  });

  it("while it waits to be tried again", async () => {
    const retry = { kind: "linear", n: 2, ms: 1000 } as const;
    const { work, answer, pass, shown } = mountAsked({ effect: { retry } });
    work("a");
    await answer(failed);
    expect(shown()).toBe("true a");
    await pass(1000);
    await answer(ok("done"));
    expect(shown()).toBe("false");
  });

  it("and no longer where a throttle or a once drops the emit", async () => {
    for (const policy of [{ kind: "throttle", ms: 1000 }, { kind: "once" }] as const) {
      const { work, answer, shown } = mountAsked({ effect: { policy } });
      work("a");
      await answer(ok("done"));
      work("a");
      expect(shown()).toBe("false");
    }
  });

  it("and no longer once the program cancels it", async () => {
    const { work, cancel, pass, shown } = mountAsked();
    work("a");
    cancel("a");
    expect(shown()).toBe("false");
    await pass(0);
    expect(shown()).toBe("false");
  });

  it("and no longer once its request is refused for a missing capability", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const policy of [undefined, { kind: "debounce", ms: 100 }, { kind: "queue" }] as const) {
      const effect = policy ? { policy } : {};
      const { work, pass, shown } = mountAsked({ effect, caps: [] });
      work("a");
      await pass(100);
      expect(shown()).toBe("false");
    }
  });
});

describe("asking about one input", () => {
  it("is answered by the key, under latest-per-key", () => {
    const keyOf = (input: unknown) => String((input as { id: number }).id);
    const app = bareApp({
      caps: [CAP],
      effects: {
        work: {
          name: "work",
          cap: CAP,
          policy: { kind: "latest-per-key", keyOf },
          invoke: () => new Promise(() => undefined),
        },
      },
      reducers: [
        {
          name: "go",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: {}, emits: [{ effect: "work", args: [{ id: 1, text: "old" }] }] }),
        },
      ],
      root: () => ({ kind: "text", text: "" }),
    });
    const { dispatch, dispose } = mountLogged(app);
    onTestFinished(dispose);
    dispatch("go", {});
    expect(_stdlib.running(app, "work", { id: 1, text: "new" })).toBe(true);
    expect(_stdlib.running(app, "work", { id: 2, text: "old" })).toBe(false);
  });
});

describe("a reducer", () => {
  it("finds its own emit not yet running, and the result it is given no longer", async () => {
    const { work, answer, found } = mountAsked({ handled: true });
    work("a");
    await answer(failed);
    work("a");
    work("b");
    await answer(ok("done"));
    expect(found).toEqual(["go false", "err false", "go false", "go true", "ok true"]);
  });

  it("is told the same by a replay, which runs no effect", async () => {
    const savesOnce = (): ReplayableApp => {
      const app: ReplayableApp = replayableApp({
        slots: { refused: { value: 0 } },
        caps: [CAP],
        effects: { work: { name: "work", cap: CAP, invoke: async () => ok("done") } },
        reducers: [
          {
            name: "save",
            event: { kind: "ui", ev: "click" },
            apply: (live) =>
              _stdlib.running(app, "work")
                ? { slots: { refused: Number(live.refused) + 1 }, emits: [] }
                : { slots: {}, emits: [{ effect: "work", args: [] }] },
          },
        ],
      });
      return app;
    };
    vi.useRealTimers();
    const twice = ({ dispatch }: LoggedMount): void => {
      dispatch("save", {});
      dispatch("save", {});
    };
    const recorded = await recordAwaited(savesOnce(), twice, 2);
    expect(replayRecorded(savesOnce(), recorded).report.finalSlots.refused).toBe(1);
  });
});

describe("the page is drawn", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("once for a result, whether a reducer takes it or not", async () => {
    for (const handled of [true, false]) {
      const { work, answer, drawn } = mountAsked({ handled });
      work("a");
      const before = drawn();
      await answer(failed);
      expect(drawn() - before).toBe(1);
    }
  });

  it("not at all for a result no reducer takes where it asks nothing", async () => {
    const { work, answer, drawn } = mountAsked({ asks: false });
    work("a");
    const before = drawn();
    await answer(failed);
    expect(drawn()).toBe(before);
  });
});

describe("a page rendered on a server", () => {
  const provided = (name: string, cap: string): EffectSpec => ({
    name,
    cap,
    invoke: async (input, caps, signal, item) =>
      (await caps.provider(cap)?.(input, caps, signal, item)) ?? {
        kind: "err",
        value: "no provider",
      },
  });

  /** A page that asks of `load`, which the server runs, and of `read`, which only a page can. */
  const serverApp = (): AppShape => {
    const app: AppShape = bareApp({
      caps: ["http.get", "storage.read"],
      effects: { load: provided("load", "http.get"), read: provided("read", "storage.read") },
      init: [
        { effect: "load", args: ["a"] },
        { effect: "read", args: ["b"] },
      ],
      root: () => {
        const asked = ["load", "read"].map((effect) => _stdlib.running(app, effect));
        return { kind: "text", text: [...asked, _stdlib.running(app, "read", "b")].join(" ") };
      },
    });
    return app;
  };
  const loaded = { "http.get": async () => ok("loaded") };
  const never = () => new Promise<EffectResult>(() => undefined);

  it("shows what it leaves to the page as running, as the page's first render does", async () => {
    const { html, snapshot, bootstrapEpisode } = await renderToString(serverApp(), {
      providers: loaded,
    });
    expect(html).toContain("false true true");
    const root = freshRoot();
    root.innerHTML = html;
    const { dispose } = hydrate(
      serverApp(),
      root,
      { snapshot, bootstrapEpisode },
      { providers: { "storage.read": never } },
    );
    onTestFinished(dispose);
    expect(root.textContent).toContain("false true true");
  });

  it("leaves a mount of the same app to answer for itself", async () => {
    const app = serverApp();
    const { dispose } = mount(app, freshRoot(), { providers: { "http.get": never } });
    onTestFinished(dispose);
    await renderToString(app, { providers: loaded });
    expect(_stdlib.running(app, "load")).toBe(true);
  });
});
