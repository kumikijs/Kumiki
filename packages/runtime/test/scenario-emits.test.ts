import { type AppShape, type ExpectedEmit, runScenario, type Scenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

const effect = (name: string) => ({
  name,
  cap: "",
  invoke: async () => ({ kind: "ok" as const, value: null }),
});

/** An app that loads as it opens, and whose reducer `send` saves two things and tells of it. */
const sender = (secret = ""): AppShape =>
  bareApp({
    slots: { secret: { value: secret, volatile: true } },
    effects: { load: effect("load"), save: effect("save"), tell: effect("tell") },
    init: [{ effect: "load", args: [] }],
    reducers: [
      {
        ...lifecycleReducer("app.never", () => ({
          slots: {},
          emits: [
            { effect: "save", args: [{ id: 1, tags: ["a"], by: secret }] },
            { effect: "save", args: [{ id: 2, tags: [], by: secret }] },
            { effect: "tell", args: [] },
          ],
        })),
        name: "send",
      },
    ],
    root: () => ({ kind: "text", text: "" }),
  });

const SEND = { dispatch: "send" };

const failuresOf = async (app: AppShape, steps: Scenario["steps"]): Promise<string[][]> =>
  (await runScenario(app, freshRoot(), { steps })).steps.map((s) => s.failures);

describe("the `emits` of a step", () => {
  it.each<[string, readonly ExpectedEmit[]]>([
    ["by name", ["save", "save", "tell"]],
    [
      "by a part of the input",
      [{ effect: "save", input: { id: 1, tags: ["a"] } }, "save", { effect: "tell" }],
    ],
    ["by an input that is nothing", ["save", "save", { effect: "tell", input: null }]],
  ])("names each effect that ran %s", async (_, emits) => {
    expect(await failuresOf(sender(), [{ do: SEND, expect: { emits } }])).toEqual([[]]);
  });

  it.each<[string, readonly ExpectedEmit[], string]>([
    ["none", [], "[]"],
    ["fewer", ["save", "tell"], "[save, tell]"],
    ["another order", ["save", "tell", "save"], "[save, tell, save]"],
    [
      "another input",
      [{ effect: "save", input: { id: 3 } }, "save", { effect: "tell", input: null }],
      '[save({"id":3}), save, tell()]',
    ],
  ])("fails on %s, with what ran", async (_, emits, wanted) => {
    const ran = '[save({"id":1,"tags":["a"],"by":""}), save({"id":2,"tags":[],"by":""}), tell()]';
    expect(await failuresOf(sender(), [{ do: SEND, expect: { emits } }])).toEqual([
      [`emits: expected ${wanted}, got ${ran}`],
    ]);
  });

  it("is of the last action, or of the mount, in a step that has none", async () => {
    const steps = [
      { expect: { emits: ["load"] } },
      { do: SEND },
      { expect: { emits: ["save", "save", "tell"] } },
      { do: { wait: 0 }, expect: { emits: [] } },
    ];
    expect(await failuresOf(sender(), steps)).toEqual([[], [], [], []]);
  });

  it("has the standard effects too, which a script answers in place of the runtime", async () => {
    const teller = (): AppShape =>
      bareApp({
        caps: ["notification.show"],
        reducers: [
          {
            ...lifecycleReducer("app.never", () => ({
              slots: {},
              emits: [
                { effect: "toast", args: [{ kind: "info", text: "Sent", dismiss: "Close" }] },
              ],
            })),
            name: "send",
          },
        ],
        root: () => ({ kind: "text", text: "" }),
      });
    const told = async (effects: Scenario["effects"] = {}): Promise<string | undefined> => {
      const emits = [{ effect: "toast", input: { text: "Sent" } }];
      const { ok, steps } = await runScenario(teller(), freshRoot(), {
        steps: [{ do: SEND, expect: { emits } }],
        effects,
      });
      expect(ok).toBe(true);
      return steps[0]?.domText;
    };
    expect(await told()).toContain("Sent");
    expect(await told({ toast: [{ outcome: "ok" }] })).not.toContain("Sent");
  });

  it("shows no text a `volatile` slot held", async () => {
    const [[line] = []] = await failuresOf(sender("t-1"), [{ do: SEND, expect: { emits: [] } }]);
    expect(line).toContain('"by":"[volatile]"');
  });
});
