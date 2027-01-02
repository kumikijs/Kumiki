import type { AppShape, CapabilityProvider, EffectSpec, EpisodeLogger } from "@kumikijs/runtime";
import { createEpisodeLogger, mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { type Answered, mountAnswered } from "./helpers/answered-app.ts";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import {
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

const streaming = (
  more: Partial<EffectSpec> = {},
  logger?: EpisodeLogger,
  slots?: AppShape["slots"],
): Answered => mountAnswered("http.get", { stream: true, ...more }, logger, slots);

const done = { kind: "ok", value: null } as const;
const lost = { kind: "err", value: { message: "lost" } } as const;

describe("an effect that answers with a stream", () => {
  it("hands each item to the .item reducers, and its end to the .ok ones", async () => {
    const app = streaming();
    app.work("a");
    app.requests[0]?.item("Hel");
    app.requests[0]?.item("lo");
    await app.pass(0);
    expect(app.results).toEqual(["a item Hel", "a item lo"]);
    app.requests[0]?.answer(done);
    await app.pass(0);
    expect(app.results).toEqual(["a item Hel", "a item lo", "a ok null"]);
  });

  it("hands over the items given ahead of a result in the same moment first", async () => {
    const app = streaming();
    app.work("a");
    app.requests[0]?.item("Hel");
    app.requests[0]?.answer(done);
    await app.pass(0);
    expect(app.results).toEqual(["a item Hel", "a ok null"]);
  });

  it("takes no item past its end", async () => {
    const app = streaming();
    app.work("a");
    app.requests[0]?.answer(done);
    await app.pass(0);
    app.requests[0]?.item("late");
    await app.pass(0);
    expect(app.results).toEqual(["a ok null"]);
  });

  it("stops at a cancel, with the aborted err and no further item", async () => {
    const app = streaming();
    app.work("a");
    app.requests[0]?.item("Hel");
    await app.pass(0);
    app.cancel("a");
    app.requests[0]?.item("lo");
    await app.pass(0);
    expect(app.requests[0]?.signal.aborted).toBe(true);
    expect(app.results).toEqual(["a item Hel", "a err aborted"]);
  });

  it("gives way to a newer one under latest", async () => {
    const app = streaming({ policy: { kind: "latest" } });
    app.work("a");
    app.work("b");
    app.requests[0]?.item("old");
    app.requests[1]?.item("new");
    await app.pass(0);
    expect(app.requests[0]?.signal.aborted).toBe(true);
    expect(app.results).toEqual(["b item new"]);
  });

  it("keeps the next one of a queue waiting until its end", async () => {
    const app = streaming({ policy: { kind: "queue" } });
    app.work("a");
    app.work("b");
    await app.pass(0);
    app.requests[0]?.item("Hel");
    await app.pass(0);
    expect(app.requests).toHaveLength(1);
    app.requests[0]?.answer(done);
    await app.pass(0);
    expect(app.requests.map(({ input }) => input)).toEqual(["a", "b"]);
  });
});

describe("retry of a stream", () => {
  const retried = (): Answered => streaming({ retry: { kind: "linear", n: 2, ms: 100 } });

  it("tries again when it is lost", async () => {
    const app = retried();
    app.work("a");
    app.requests[0]?.answer(lost);
    await app.pass(100);
    app.requests[1]?.item("back");
    await app.pass(0);
    expect(app.results).toEqual(["a item back"]);
  });

  it("counts the attempts anew from each item", async () => {
    const app = retried();
    app.work("a");
    for (let i = 0; i < 3; i++) {
      app.requests[i]?.item(`item ${i}`);
      app.requests[i]?.answer(lost);
      await app.pass(100);
    }
    app.requests[3]?.answer(lost);
    await app.pass(100);
    expect(app.requests).toHaveLength(4);
    expect(app.results).toEqual(["a item item 0", "a item item 1", "a item item 2", "a err lost"]);
  });

  it("tries a failure that says another attempt may go on, whatever its status", async () => {
    const app = retried();
    app.work("a");
    app.requests[0]?.answer({ kind: "err", value: { status: 200, message: "lost" }, final: false });
    await app.pass(100);
    expect(app.requests).toHaveLength(2);
  });
});

describe("the episodes of a stream", () => {
  const payloads = (logger: EpisodeLogger): unknown[] =>
    logger.list().map(({ trigger: { kind, target, payload } }) => ({ kind, target, payload }));

  it("gives each item and the end one of their own, with what its reducer ran on", async () => {
    const logger = createEpisodeLogger();
    const app = streaming({}, logger);
    app.work("a");
    app.requests[0]?.item("Hel");
    await app.pass(0);
    app.requests[0]?.answer(done);
    await app.pass(0);
    expect(payloads(logger).slice(1)).toEqual([
      { kind: "effect.item", target: "work", payload: { $1: "Hel", $2: "a" } },
      { kind: "effect.ok", target: "work", payload: { $1: null, $2: "a" } },
    ]);
  });

  it("hide in the input a text that a volatile slot holds", async () => {
    const logger = createEpisodeLogger();
    const app = streaming({}, logger, { token: { value: "t-1", volatile: true } });
    app.work("t-1");
    app.requests[0]?.item("Hel");
    await app.pass(0);
    expect(payloads(logger).slice(1)).toMatchObject([{ payload: { $1: "Hel", $2: "[volatile]" } }]);
  });

  it("does not hold back the one that emitted it", () => {
    const logger = createEpisodeLogger();
    streaming({}, logger).work("a");
    const [emitted] = logger.list();
    expect(emitted?.status).toBe("completed");
    expect(emitted?.steps.map((s) => s.kind)).toEqual(["reducer", "effect-start"]);
  });
});

it("replays each item from its own episode", async () => {
  const app = (): ReplayableApp =>
    replayableApp({
      slots: { text: { value: "" } },
      caps: ["http.get"],
      effects: {
        chat: {
          name: "chat",
          cap: "http.get",
          stream: true,
          invoke: async (_input, _caps, _signal, item) => {
            item("Hel");
            item("lo");
            return done;
          },
        },
      },
      reducers: [
        {
          name: "ask",
          event: { kind: "ui", ev: "click" },
          apply: () => ({ slots: {}, emits: [{ effect: "chat", args: [] }] }),
        },
        ...(["item", "ok"] as const).map((outcome) => ({
          name: `on-${outcome}`,
          event: { kind: "effect" as const, effect: "chat", outcome },
          apply: (live: Record<string, unknown>, { $1 }: Record<string, unknown>) => ({
            slots: { text: `${live.text}${$1 ?? "."}` },
            emits: [],
          }),
        })),
      ],
    });
  const recorded = recordAwaited(app(), ({ dispatch }) => dispatch("ask", {}), 4);
  await vi.advanceTimersByTimeAsync(100);
  const { report } = replayRecorded(app(), await recorded, { chat: { policy: "from-log" } });
  expect(report.finalSlots.text).toBe("Hello.");
  expect(report.fromLogResultsMissing).toEqual([]);
});

/** What an app that emits `watch`, which `provider` answers, has in `seen` of the answers. */
function seenOf(stream: boolean, provider: CapabilityProvider): () => unknown {
  const app = bareApp({
    caps: ["presence.watch"],
    slots: { seen: { value: [] } },
    init: [{ effect: "watch", args: [] }],
    effects: {
      watch: {
        name: "watch",
        cap: "presence.watch",
        ...(stream ? { stream } : {}),
        invoke: async (input, caps, signal, item) =>
          caps.provider("presence.watch")?.(input, caps, signal, item) ?? lost,
      },
    },
    reducers: [
      {
        name: "seen",
        event: { kind: "effect", effect: "watch", outcome: "item" },
        apply: (live, { $1 }) => ({
          slots: { seen: [...(live.seen as unknown[]), $1] },
          emits: [],
        }),
      },
      {
        name: "failed",
        event: { kind: "effect", effect: "watch", outcome: "err" },
        apply: (_live, { $1 }) => ({
          slots: { seen: [($1 as { message: string }).message] },
          emits: [],
        }),
      },
    ],
    root: () => ({ kind: "column", children: [] }),
  });
  const { dispose } = mount(app, freshRoot(), { providers: { "presence.watch": provider } });
  onTestFinished(dispose);
  return () => app.live?.seen;
}

describe("a provider of a stream", () => {
  it("hands over an item at once, and others as they come", async () => {
    let tell: (value: unknown) => void = () => {};
    const seen = seenOf(true, (_input, _caps, _signal, item) => {
      item("now");
      tell = item;
      return new Promise(() => {});
    });
    await vi.advanceTimersByTimeAsync(0);
    tell("later");
    await vi.advanceTimersByTimeAsync(0);
    expect(seen()).toEqual(["now", "later"]);
  });

  it("fails an effect that answers once as it hands over an item", async () => {
    const seen = seenOf(false, (_input, _caps, _signal, item) => {
      item("now");
      return done;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(seen()).toEqual(['Error: effect "watch" answers once, as its out= is no Stream']);
  });
});
