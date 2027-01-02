import type { AppShape, EffectSpec, MountedApp } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { recordingLogger } from "./helpers/episode-apps.ts";
import { tick } from "./helpers/time.ts";

type Policy = NonNullable<EffectSpec["policy"]>;

const DEBOUNCE: Policy = { kind: "debounce", ms: 30 };

/**
 * An app with one effect, which answers after a moment. `emit` emits it with a value, and what
 * launched, in order, is in `sent`. With `last`, a reducer on `app.stop` emits that.
 */
function mounted(cap: string, policy: Policy | undefined, last?: string) {
  const sent: string[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  const answered: unknown[] = [];
  const app: AppShape = bareApp({
    caps: [cap],
    effects: {
      save: {
        name: "save",
        cap,
        ...(policy ? { policy } : {}),
        invoke: async (input, _caps, signal) => {
          sent.push(String(input));
          signals.push(signal);
          await tick(5);
          return { kind: "ok", value: null };
        },
      },
    },
    reducers: [
      {
        name: "emit",
        event: { kind: "ui", ev: "click" },
        apply: (_, payload) => ({
          slots: {},
          emits: [{ effect: "save", args: [(payload.$el as { id: string }).id] }],
        }),
      },
      {
        name: "saved",
        event: { kind: "effect", effect: "save", outcome: "ok" },
        apply: (_, payload) => {
          answered.push(payload.$2);
          return { slots: {}, emits: [] };
        },
      },
      ...(last === undefined
        ? []
        : [
            lifecycleReducer("app.stop", () => ({
              slots: {},
              emits: [{ effect: "save", args: [last] }],
            })),
          ]),
    ],
  });
  const { logger, handedOver } = recordingLogger();
  const root = freshRoot();
  const { dispose } = mount(app, root, { episodeLogger: logger });
  onTestFinished(() => {
    dispose();
    root.remove();
  });
  return {
    sent,
    signals,
    answered,
    handedOver,
    dispose,
    emit: (id: string) => (app as MountedApp)._dispatch("emit", { id }),
  };
}

const ENDINGS: [string, (dispose: () => void) => void][] = [
  ["the page closes", () => window.dispatchEvent(new Event("beforeunload"))],
  ["it is disposed", (dispose) => dispose()],
];

const hidePage = () => window.dispatchEvent(new Event("pagehide"));

describe.each(["storage.write", "session.write"])("a %s that waits", (cap) => {
  it.each<[string, Policy, string[]]>([
    ["out a debounce", DEBOUNCE, ["b"]],
    ["in a queue", { kind: "queue" }, ["a", "b"]],
  ])("%s launches as the page goes away and as the app is disposed, once", async (_, policy, want) => {
    for (const end of [hidePage, (app: { dispose(): void }) => app.dispose()]) {
      const app = mounted(cap, policy);
      app.emit("a");
      app.emit("b");
      end(app);
      expect(app.sent).toEqual(want);
      await tick(40);
      expect(app.sent).toEqual(want);
    }
  });

  // Written to one key, the value an `app.stop` reducer writes is the one that stays.
  it.each(
    ENDINGS.flatMap(([when, end]) =>
      [DEBOUNCE, { kind: "queue" } as const].map((policy) => ({
        when,
        end,
        policy,
        name: policy.kind,
      })),
    ),
  )("under $name launches before what an app.stop reducer emits as $when", ({ end, policy }) => {
    const app = mounted(cap, policy, "last");
    app.emit("a");
    end(app.dispose);
    expect(app.sent).toEqual(["a", "last"]);
  });
});

it.each<[string, Policy]>([
  ["out a debounce", DEBOUNCE],
  ["in a queue", { kind: "queue" }],
])("a request that is no storage write and waits %s goes with the app", async (_, policy) => {
  const app = mounted("http.post", policy);
  app.emit("a");
  hidePage();
  expect(app.sent).toEqual([]);
  app.dispose();
  await tick(40);
  expect(app.sent).toEqual([]);
});

describe("a request an app.stop reducer emits that fails and is retried", () => {
  /** An app whose request always fails, to be made three times, and how many were made. */
  const failing = () => {
    const attempts = vi.fn(async () => {
      await tick(5);
      return { kind: "err" as const, value: { status: 503, message: "", body: null } };
    });
    const app: AppShape = bareApp({
      caps: ["http.post"],
      effects: {
        bye: {
          name: "bye",
          cap: "http.post",
          retry: { kind: "linear", n: 3, ms: 20 },
          invoke: attempts,
        },
      },
      reducers: [
        lifecycleReducer("app.stop", () => ({ slots: {}, emits: [{ effect: "bye", args: [] }] })),
      ],
    });
    const root = freshRoot();
    const { dispose } = mount(app, root, {});
    onTestFinished(() => {
      dispose();
      root.remove();
    });
    return { attempts, dispose };
  };

  it("is made again while the page stays after all", async () => {
    const { attempts } = failing();
    window.dispatchEvent(new Event("beforeunload"));
    await vi.waitFor(() => expect(attempts).toHaveBeenCalledTimes(3));
  });

  it.each<[string, (dispose: () => void) => Promise<void> | void]>([
    ["during an attempt", (dispose) => dispose()],
    [
      "between two attempts",
      async (dispose) => {
        window.dispatchEvent(new Event("beforeunload"));
        await tick(12);
        dispose();
      },
    ],
  ])("is not made again once the app is disposed %s", async (_, end) => {
    const { attempts, dispose } = failing();
    await end(dispose);
    await tick(60);
    expect(attempts).toHaveBeenCalledTimes(1);
  });
});

describe("an emit of an app.stop reducer", () => {
  const POLICIES: [string, Policy | undefined][] = [
    ["no policy", undefined],
    ["debounce", DEBOUNCE],
    ["throttle", { kind: "throttle", ms: 1000 }],
    ["queue", { kind: "queue" }],
    ["latest", { kind: "latest" }],
    ["once", { kind: "once" }],
  ];

  it.each(
    ENDINGS.flatMap(([when, end]) =>
      POLICIES.map(([name, policy]) => ({ when, end, name, policy })),
    ),
  )("launches at once under $name as $when", async ({ end, policy }) => {
    const app = mounted("http.post", policy, "last");
    app.emit("a");
    await tick(0);
    end(app.dispose);
    expect(app.sent.at(-1)).toBe("last");
    expect(app.sent.filter((id) => id === "last")).toHaveLength(1);
  });

  it("goes on once the app is disposed, which gets no result and leaves no episode open", async () => {
    const app = mounted("http.post", undefined, "last");
    app.emit("a");
    app.dispose();
    expect(app.signals.map((signal) => signal?.aborted)).toEqual([true, false]);
    expect(app.handedOver.map((ep) => ep.trigger.target)).toEqual(["emit", "app.stop"]);
    await tick(20);
    expect([app.signals[1]?.aborted, app.answered]).toEqual([false, []]);
  });

  it("is under its policy again when the page stays after all", async () => {
    const app = mounted("http.post", DEBOUNCE, "last");
    window.dispatchEvent(new Event("beforeunload"));
    app.emit("a");
    expect(app.sent).toEqual(["last"]);
    await vi.waitFor(() => expect(app.answered).toEqual(["last", "a"]));
    expect(app.sent).toEqual(["last", "a"]);
  });
});
