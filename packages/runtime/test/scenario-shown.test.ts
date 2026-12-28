import { type AppShape, type ReducerSpec, runScenario, type Scenario } from "@kumikijs/runtime";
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

  it.each([
    ["on its own", "hunter", "typed hunter.", "typed [volatile]."],
    ["not as part of a word", "a", "a bar, a", "[volatile] bar, [volatile]"],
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
