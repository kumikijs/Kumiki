import { describe, expect, it } from "vitest";
import { validateScenario } from "../src/scenario/vocabulary.ts";

describe.each(["headless", "browser"] as const)("validating a %s step", (tier) => {
  it.each([
    ["null", null],
    ["an array", ["noErrors"]],
    ["a string", "noErrors"],
  ])('reports an "expect" that is %s instead of throwing', (_, value) => {
    const problems = validateScenario({ steps: [{ label: "bad", expect: value }] }, tier);
    expect(problems).toEqual([
      `steps[0] (bad): "expect" must be an object of assertions, not ${JSON.stringify(value)}`,
    ]);
  });

  it.each([
    ["null", null],
    ["an array", ["click"]],
    ["a string", "click"],
  ])('reports a "do" that is %s instead of throwing', (_, value) => {
    const problems = validateScenario({ steps: [{ do: value }] }, tier);
    expect(problems).toEqual([
      `steps[0]: "do" must be an object naming one action, not ${JSON.stringify(value)}`,
    ]);
  });
});

describe.each(["headless", "browser"] as const)("validating the keys of a %s step", (tier) => {
  it.each<[string, object, string[]]>([
    [
      "a misspelt key, with the closest one",
      { do: { click: "#go" }, expects: { state: { n: 99 } } },
      ['steps[0]: unknown step key "expects" (label, do, expect) — did you mean "expect"?'],
    ],
    [
      "a misspelt key that is the step's only one",
      { doo: { click: "#go" } },
      ['steps[0]: unknown step key "doo" (label, do, expect) — did you mean "do"?'],
    ],
    [
      "a key close to none, under the step's label",
      { label: "go", do: { click: "#go" }, timeout: 5 },
      ['steps[0] (go): unknown step key "timeout" (label, do, expect)'],
    ],
    ["a step that is empty", {}, ['steps[0]: a step needs a "do", an "expect" or both']],
    [
      "a step that has a label alone",
      { label: "go" },
      ['steps[0] (go): a step needs a "do", an "expect" or both'],
    ],
  ])("reports %s", (_, step, problems) => {
    expect(validateScenario({ steps: [step] }, tier)).toEqual(problems);
  });

  it.each([[null], ["click"], [["click"]]])("reports %j in place of a step", (step) => {
    expect(validateScenario({ steps: [step] }, tier)).toEqual([
      `steps[0] must be a step {label, do, expect}, not ${JSON.stringify(step)}`,
    ]);
  });
});

describe.each(["headless", "browser"] as const)("validating the fields of a %s action", (tier) => {
  it.each<[string, object, string]>([
    ["a selector that is not text", { click: 3 }, '"click" must be a non-empty text, not 3'],
    ["an empty selector", { fill: "", value: "a" }, '"fill" must be a non-empty text, not ""'],
    ["a value the action does not take", { click: "#s", value: "b" }, '"click" takes no "value"'],
    [
      "a payload the action does not take",
      { clickText: "Go", payload: { id: "a" } },
      '"clickText" takes no "payload"',
    ],
    [
      "a payload that is not an object",
      { dispatch: "pick", payload: "a" },
      'a "payload" must be an object, not "a"',
    ],
  ])("reports %s", (_, action, problem) => {
    expect(validateScenario({ steps: [{ do: action }] }, tier)).toEqual([`steps[0]: ${problem}`]);
  });
});

describe("validating the value of an assertion", () => {
  const TEXT_LISTS = {
    headless: ["domIncludes", "domExcludes", "errorIncludes", "actionErrorIncludes"],
    browser: [
      "domIncludes",
      "domExcludes",
      "actionErrorIncludes",
      "visible",
      "hidden",
      "animating",
    ],
  } as const;
  const textLists = (["headless", "browser"] as const).flatMap((tier) =>
    TEXT_LISTS[tier].map((key) => ({ tier, key })),
  );
  const problemsOf = (expected: object, tier: "headless" | "browser"): string[] =>
    validateScenario({ steps: [{ expect: expected }] }, tier);

  it.each(textLists)("takes one text or a list of them as $key ($tier)", ({ tier, key }) => {
    expect(problemsOf({ [key]: "a" }, tier)).toEqual([]);
    expect(problemsOf({ [key]: ["a", "b"] }, tier)).toEqual([]);
  });

  it.each(
    textLists.flatMap((c) => [3, "", [""], ["a", 3], { a: 1 }].map((value) => ({ ...c, value }))),
  )("refuses $value as $key ($tier)", ({ tier, key, value }) => {
    expect(problemsOf({ [key]: value }, tier)).toEqual([
      `steps[0]: "${key}" must be a non-empty text or a list of them, not ${JSON.stringify(value)}`,
    ]);
  });

  it.each<[string, "headless" | "browser", unknown, string]>([
    ["noErrors", "headless", false, "true, or left out"],
    ["noErrors", "browser", "yes", "true, or left out"],
    ["boundaryFired", "headless", "Report", "true or false"],
    ...["save", [3], [{ input: 1 }], [{ effect: "save", with: 1 }]].map(
      (value): [string, "headless", unknown, string] => [
        "emits",
        "headless",
        value,
        'a list of effects, each by its name or as {"effect": name, "input": value}',
      ],
    ),
    ["state", "headless", ["n"], "an object from slot (or dotted path) to expected value"],
    ["state", "browser", "n", "an object from slot (or dotted path) to expected value"],
    ["focused", "browser", ["#a"], "a selector"],
    [
      "elementState",
      "browser",
      { "#a": "x" },
      "an object from selector to an object of its element's properties",
    ],
  ])("refuses the wrong shape as %s (%s)", (key, tier, value, wants) => {
    expect(problemsOf({ [key]: value }, tier)).toEqual([
      `steps[0]: "${key}" must be ${wants}, not ${JSON.stringify(value)}`,
    ]);
  });

  it("names the assertion a misspelt one is closest to", () => {
    expect(problemsOf({ domInclude: "a" }, "headless").join()).toContain(
      'did you mean "domIncludes"?',
    );
  });
});

describe.each(["headless", "browser"] as const)("validating the key of a %s step", (tier) => {
  const problemsOf = (value: unknown): string[] =>
    validateScenario({ steps: [{ do: { key: "#note", value } }] }, tier);

  it.each(["a", "Enter", "shift+Enter", "mod+s", "?"])("accepts %s", (value) => {
    expect(problemsOf(value)).toEqual([]);
  });

  it("refuses one that is written another way, with how it is", () => {
    expect(problemsOf("Shift+K")).toEqual([
      'steps[0]: "Shift+K" writes no key — did you mean "shift+k"?',
    ]);
  });

  it("refuses one that is no text", () => {
    expect(problemsOf(undefined)).toEqual([
      'steps[0]: "key" needs a string "value" (the key to press)',
    ]);
  });
});

describe("validating boundaryFired", () => {
  it.each([true, false])("accepts %s in a scenario", (fired) => {
    expect(validateScenario({ steps: [{ expect: { boundaryFired: fired } }] })).toEqual([]);
  });

  it("is refused in a browser fixture, for a reason of its own", () => {
    const fixture = { steps: [{ expect: { boundaryFired: true, errorIncludes: ["boom"] } }] };
    expect(validateScenario(fixture, "browser")).toEqual([
      'steps[0]: "boundaryFired" is a scenario-tier assertion; this tier reads only what the page shows',
      'steps[0]: "errorIncludes" is a scenario-tier assertion; this tier treats every reported error as fatal',
    ]);
  });
});

describe("validating emits", () => {
  const save = { steps: [{ expect: { emits: ["saev", { effect: "saev", input: 1 }, "save"] } }] };

  it("names the effect that the app does not have, and the nearest one", () => {
    expect(validateScenario(save, "headless", { save: {} })).toEqual([
      'steps[0]: "emits": the app has no effect named "saev" — did you mean "save"?',
    ]);
  });

  it("is refused in a browser fixture", () => {
    expect(validateScenario(save, "browser")).toEqual([
      'steps[0]: "emits" is a scenario-tier assertion; this tier reads only what the page shows',
    ]);
  });
});

describe("validating a scenario's scripted effect results", () => {
  const scripted = (doc: object): string[] =>
    validateScenario({ steps: [{ expect: { noErrors: true } }], ...doc });

  it.each<[string, object]>([
    [
      "an ok and an err, each with a value",
      {
        effects: {
          load: [
            { outcome: "ok", value: 1 },
            { outcome: "err", value: "x" },
          ],
        },
      },
    ],
    ["a script with no value", { effects: { load: [{ outcome: "ok" }] } }],
    ["an effect with no scripts", { effects: { load: [] } }],
    ["no effects at all", { effects: {} }],
    ["a default result", { defaultEffect: { outcome: "err", value: "down" } }],
    [
      "the items of a stream, which then ends or stays open",
      {
        effects: {
          chat: [
            { items: [{ value: "Hel" }, { value: "lo", after: 50 }], outcome: "ok" },
            { items: [] },
          ],
        },
      },
    ],
  ])("accepts %s", (_, doc) => {
    expect(scripted(doc)).toEqual([]);
  });

  it.each<[string, object, string[]]>([
    [
      "an outcome that is neither ok nor err",
      {
        effects: {
          loadSession: [{ outcome: "ok", value: null }, { outcome: "ok" }, { outcome: "error" }],
        },
      },
      ['effects.loadSession[2].outcome must be "ok" or "err", not "error"'],
    ],
    [
      "an outcome in capitals",
      { effects: { load: [{ outcome: "OK" }] } },
      ['effects.load[0].outcome must be "ok" or "err", not "OK"'],
    ],
    [
      "an outcome that is not text",
      { effects: { load: [{ outcome: true }] } },
      ['effects.load[0].outcome must be "ok" or "err", not true'],
    ],
    [
      "a script with no outcome",
      { effects: { load: [{ value: "x" }] } },
      ['effects.load[0].outcome must be "ok" or "err"; it is missing'],
    ],
    [
      "a key a script does not have",
      { effects: { load: [{ outcome: "ok", vaule: 1 }] } },
      [
        'effects.load[0]: unknown key "vaule" (outcome, value, after, items) — did you mean "value"?',
      ],
    ],
    [
      "items that are not a list",
      { effects: { chat: [{ items: "Hel" }] } },
      ['effects.chat[0].items must be a list of {value}, not "Hel"'],
    ],
    [
      "items with no value, another key, or a wait that is none",
      {
        effects: {
          chat: [
            { items: ["Hel", { valeu: 1 }, { value: 1, outcome: "ok" }, { value: 1, after: -1 }] },
          ],
        },
      },
      [
        'effects.chat[0].items[0] must be an item {value}, not "Hel"',
        'effects.chat[0].items[1] must be an item {value}, not {"valeu":1}',
        'effects.chat[0].items[2]: unknown key "outcome" (value, after)',
        "effects.chat[0].items[3].after needs a duration in milliseconds, 0 to 60000, not -1",
      ],
    ],
    [
      "the value of an end that does not say which it is",
      { effects: { chat: [{ items: [], value: "down" }] } },
      ['effects.chat[0].outcome must be "ok" or "err"; it is missing'],
    ],
    [
      "items of the default, which answers every effect",
      { defaultEffect: { outcome: "ok", items: [] } },
      ['defaultEffect: unknown key "items" (outcome, value, after)'],
    ],
    [
      "a script that is text",
      { effects: { load: ["ok"] } },
      ['effects.load[0] must be a scripted result {outcome, value}, not "ok"'],
    ],
    [
      "a script that is null",
      { effects: { load: [{ outcome: "ok" }, null] } },
      ["effects.load[1] must be a scripted result {outcome, value}, not null"],
    ],
    [
      "a script that is a list",
      { effects: { load: [["ok"]] } },
      ['effects.load[0] must be a scripted result {outcome, value}, not ["ok"]'],
    ],
    [
      "scripts that are not a list",
      { effects: { load: { outcome: "ok" } } },
      ['effects.load must be a list of scripted results, not {"outcome":"ok"}'],
    ],
    [
      "scripts that are not a list, beside an effect with a bad script",
      { effects: { a: "x", b: [{ outcome: "no" }] } },
      [
        'effects.a must be a list of scripted results, not "x"',
        'effects.b[0].outcome must be "ok" or "err", not "no"',
      ],
    ],
    [
      "effects that are a list",
      { effects: [{ outcome: "ok" }] },
      ['"effects" must map each effect\'s name to its scripted results, not [{"outcome":"ok"}]'],
    ],
    [
      "effects that are null",
      { effects: null },
      ['"effects" must map each effect\'s name to its scripted results, not null'],
    ],
    [
      "a default whose outcome is neither ok nor err",
      { defaultEffect: { outcome: "fail" } },
      ['defaultEffect.outcome must be "ok" or "err", not "fail"'],
    ],
    [
      "a default with a key a script does not have",
      { defaultEffect: { outcome: "ok", delay: 50 } },
      ['defaultEffect: unknown key "delay" (outcome, value, after)'],
    ],
    [
      "a script that takes longer than a step may wait",
      { effects: { load: [{ outcome: "ok", after: 60_001 }] } },
      ["effects.load[0].after needs a duration in milliseconds, 0 to 60000, not 60001"],
    ],
    [
      "a script that takes a time that is no number",
      { effects: { load: [{ outcome: "ok", after: "1s" }] } },
      ['effects.load[0].after needs a duration in milliseconds, 0 to 60000, not "1s"'],
    ],
    [
      "a default that is not a script",
      { defaultEffect: "ok" },
      ['defaultEffect must be a scripted result {outcome, value}, not "ok"'],
    ],
  ])("refuses %s, by its path", (_, doc, problems) => {
    expect(scripted(doc)).toEqual(problems);
  });

  // The likeliest slip is a script left unwrapped around a large body, which would otherwise fill
  // the whole problem line.
  const long = "x".repeat(300);
  const cycle: { self?: object } = {};
  cycle.self = cycle;
  it.each<[string, object, string]>([
    [
      "effects that are not an object",
      { effects: long },
      `"effects" must map each effect's name to its scripted results, not "${"x".repeat(199)}…`,
    ],
    [
      "scripts that are not a list",
      { effects: { load: { outcome: "ok", value: long } } },
      `effects.load must be a list of scripted results, not {"outcome":"ok","value":"${"x".repeat(175)}…`,
    ],
    [
      "a script that is not an object",
      { effects: { load: [long] } },
      `effects.load[0] must be a scripted result {outcome, value}, not "${"x".repeat(199)}…`,
    ],
    [
      "an outcome that is neither ok nor err",
      { effects: { load: [{ outcome: long }] } },
      `effects.load[0].outcome must be "ok" or "err", not "${"x".repeat(199)}…`,
    ],
    [
      "scripts that JSON cannot write",
      { effects: { load: cycle } },
      "effects.load must be a list of scripted results, not [object Object]",
    ],
  ])("shows %s in at most 200 characters", (_, doc, problem) => {
    expect(scripted(doc)).toEqual([problem]);
  });

  it("reports every script's problems with the rest of the document's", () => {
    const problems = validateScenario({
      stpes: [],
      effects: { a: [{ outcome: "no", extra: 1 }], b: [{}] },
      defaultEffect: { outcome: "maybe" },
    });
    expect(problems).toEqual([
      'unknown scenario key "stpes" (steps, effects, defaultEffect, time, random, fresh) — did you mean "steps"?',
      'effects.a[0]: unknown key "extra" (outcome, value, after, items)',
      'effects.a[0].outcome must be "ok" or "err", not "no"',
      'effects.b[0].outcome must be "ok" or "err"; it is missing',
      'defaultEffect.outcome must be "ok" or "err", not "maybe"',
      'a scenario needs a "steps" array',
    ]);
  });

  it("reports a script for an effect the app does not have, with the closest name", () => {
    const problems = validateScenario(
      {
        steps: [{ expect: { noErrors: true } }],
        effects: { sav: [{ outcome: "fail" }], save: [{ outcome: "ok" }], purge: [] },
      },
      "headless",
      { load: {}, save: {} },
    );
    expect(problems).toEqual([
      'effects.sav: the app has no effect named "sav" — did you mean "save"?',
      'effects.sav[0].outcome must be "ok" or "err", not "fail"',
      'effects.purge: the app has no effect named "purge"',
    ]);
  });

  it("reports the items of an effect that answers once", () => {
    const script = { effects: { load: [{ items: [] }], chat: [{ items: [] }] } };
    const effects = { load: {}, chat: { stream: true as const } };
    const steps = [{ expect: { noErrors: true } }];
    expect(validateScenario({ steps, ...script }, "headless", effects)).toEqual([
      'effects.load[0].items: "load" answers once, and only an effect with out=Stream(T, E) has items',
    ]);
  });

  it("leaves scripted results to the tier that runs them", () => {
    const problems = validateScenario(
      {
        steps: [{ expect: { noErrors: true } }],
        effects: { load: [{ outcome: "error" }] },
        defaultEffect: { outcome: "error" },
      },
      "browser",
    );
    expect(problems).toEqual([
      '"effects" is not supported by the browser tier: it drives a real browser',
      'unknown scenario key "defaultEffect" (steps)',
    ]);
  });
});
