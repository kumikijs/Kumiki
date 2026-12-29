import {
  type AppShape,
  type MountedApp,
  type ReducerSpec,
  runScenario,
  type Scenario,
} from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

const reducer = (name: string, apply: ReducerSpec["apply"]): ReducerSpec => ({
  name,
  event: { kind: "lifecycle", name: "app.never" },
  apply,
});

/** An app with a `volatile` slot `secret` beside the slot `n`, whose page is the text `page` makes. */
const withSecret = (
  secret: string,
  page: (live: Record<string, unknown>) => string = () => "",
): AppShape => {
  const app: AppShape = bareApp({
    slots: { secret: { value: secret, volatile: true }, n: { value: 0 } },
    effects: { send: { name: "send", cap: "", invoke: async () => ({ kind: "ok", value: null }) } },
    reducers: [
      reducer("bump", (s) => ({ slots: { n: Number(s.n) + 1 }, emits: [] })),
      reducer("submit", (s) => ({
        slots: { secret: "" },
        emits: [{ effect: "send", args: [{ as: "yui", key: s.secret }] }],
      })),
      reducer("learn", () => ({
        slots: { secret: "t-1" },
        emits: [{ effect: "send", args: ["t-1"] }],
      })),
    ],
    root: () => ({ kind: "text", text: page(app.live ?? {}) }),
  });
  return app;
};

const shownBy = async (app: AppShape, ...steps: Scenario["steps"]) => {
  const { steps: ran, mounted } = await runScenario(app, freshRoot(), { steps });
  return { mounted, shown: ran.map((s) => s.shown) };
};

describe("what a step shows", () => {
  it("is the state after it, and the slots it changed", async () => {
    const { mounted, shown } = await shownBy(
      withSecret("s"),
      { do: { dispatch: "bump" } },
      { expect: { noErrors: true } },
    );
    expect(mounted).toMatchObject({ state: { n: 0 }, changed: { n: 0 } });
    expect(shown).toMatchObject([
      { state: { n: 1 }, changed: { n: 1 } },
      { state: { n: 1 }, changed: {} },
    ]);
  });

  it("leaves a volatile slot out, and hides what one held in an effect's input", async () => {
    const { mounted, shown } = await shownBy(
      withSecret("hunter"),
      { do: { dispatch: "submit" } },
      { do: { dispatch: "learn" } },
    );
    expect(mounted?.state).toEqual({ n: 0 });
    expect(shown.map((s) => s.emits)).toEqual([
      [{ effect: "send", args: [{ as: "yui", key: "[volatile]" }] }],
      [{ effect: "send", args: ["[volatile]"] }],
    ]);
  });

  it("hides one that is set and cleared within the step", async () => {
    const app: AppShape = bareApp({
      slots: { secret: { value: "", volatile: true } },
      effects: {
        send: { name: "send", cap: "", invoke: async () => ({ kind: "ok", value: null }) },
      },
      reducers: [
        reducer("typed", (_, { $el }) => ({
          slots: { secret: ($el as { value: string }).value },
          emits: [],
        })),
        reducer("send", (s) => ({
          slots: { secret: "" },
          emits: [{ effect: "send", args: [s.secret] }],
        })),
      ],
      root: () => ({
        kind: "input",
        props: { id: "pw", onInput: (el) => run("typed", el), onChange: (el) => run("send", el) },
      }),
    });
    const run = (name: string, el: Record<string, unknown>) =>
      (app as MountedApp)._dispatch?.(name, el);
    const { shown } = await shownBy(app, { do: { fill: "#pw", value: "hunter" } });
    expect(shown[0]?.emits).toEqual([{ effect: "send", args: ["[volatile]"] }]);
  });

  it("hides one of any length", async () => {
    const secret = "x9".repeat(30_000);
    const { mounted } = await shownBy(
      withSecret(secret, () => `key ${secret}.`),
      { expect: { noErrors: true } },
    );
    expect(mounted?.domText).toBe("key [volatile].");
  });

  it("hides one in a tile that others touch", async () => {
    const app = withSecret("a");
    app.root = () => ({
      kind: "box",
      children: ["Your key is", "a", "Send"].map((text) => ({ kind: "text", text })),
    });
    const { mounted } = await shownBy(app, { expect: { noErrors: true } });
    expect(mounted?.domText).toBe("Your key is[volatile]Send");
  });

  it("shows a standard effect among those a reducer and `init` emitted", async () => {
    const toast = { effect: "toast", args: [{ message: "hi" }] };
    const app = bareApp({
      caps: ["notification.show"],
      init: [toast],
      reducers: [reducer("greet", () => ({ slots: {}, emits: [toast] }))],
      root: () => ({ kind: "text", text: "a" }),
    });
    const { mounted, shown } = await shownBy(app, { do: { dispatch: "greet" } });
    expect(mounted?.emits).toEqual([toast]);
    expect(shown[0]?.emits).toEqual([toast]);
  });

  it("shows what `init` emitted once, when the mount reported an error", async () => {
    const app = bareApp({
      init: [{ effect: "ping", args: [] }],
      effects: { ping: { name: "ping", cap: "", invoke: async () => ({ kind: "ok", value: 0 }) } },
      root: () => ({ kind: "text", text: "a" }),
    });
    const { steps, mounted } = await runScenario(app, freshRoot(), {
      steps: [{ expect: { noErrors: true } }],
      effects: { ping: [{ outcome: "err", value: "x" }] },
    });
    expect(mounted?.emits).toEqual([{ effect: "ping", args: [undefined] }]);
    expect(steps[0]).toMatchObject({ label: "mount", ok: false, shown: { emits: [] } });
    expect(steps[0]?.emits).toHaveLength(1);
  });

  it("leaves out of the report what a volatile slot refused", async () => {
    const app = bareApp({
      slots: { pin: { value: "", volatile: true, refine: (v: unknown) => String(v).length < 3 } },
      reducers: [reducer("type", () => ({ slots: { pin: "4711" }, emits: [] }))],
      root: () => ({ kind: "text", text: "a" }),
    });
    const { steps } = await runScenario(app, freshRoot(), {
      steps: [{ do: { dispatch: "type" } }],
    });
    expect(steps[0]?.errors).toEqual([
      expect.stringContaining('slot "pin" cannot hold "[volatile]" (its refinement)'),
    ]);
  });

  it("leaves the app its own effects and reducers", async () => {
    const app = withSecret("s");
    const { effects, reducers } = app;
    await shownBy(app, { do: { dispatch: "bump" } });
    expect(app.effects).toBe(effects);
    expect(app.reducers).toBe(reducers);
  });

  it.each([
    ["on its own", "hunter", "typed hunter.", "typed [volatile]."],
    ["inside a word", "hunter", "yourhunter2", "your[volatile]2"],
    ["a short one not inside a word", "a", "a bar, a", "[volatile] bar, [volatile]"],
    [
      "a short one where words are not set apart",
      "合図",
      "合言葉は合図です",
      "合言葉は[volatile]です",
    ],
    ["one that is part of the mark", "tile", "a tile", "a [volatile]"],
    ["the longer of two that overlap", "aaaaa", "aaaaaaa", "[volatile]aa"],
    ["with the page's white space", "two\n words", "two\n words!", "[volatile]!"],
    ["with characters a pattern reads", "a+(b", "is a+(b", "is [volatile]"],
    ["and nothing for an empty one", "", "nothing", "nothing"],
  ])("hides a volatile text in the page's text: %s", async (_, secret, page, text) => {
    const { mounted } = await shownBy(
      withSecret(secret, () => page),
      { expect: { noErrors: true } },
    );
    expect(mounted?.domText).toBe(text);
  });
});
