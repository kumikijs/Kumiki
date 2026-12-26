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

describe("validating boundaryFired", () => {
  it.each([true, false])("accepts %s in a scenario", (fired) => {
    expect(validateScenario({ steps: [{ expect: { boundaryFired: fired } }] })).toEqual([]);
  });

  it("refuses the tile's name, which would read as true whatever caught the panic", () => {
    expect(validateScenario({ steps: [{ expect: { boundaryFired: "Report" } }] })).toEqual([
      'steps[0]: "boundaryFired" must be true or false, not "Report"',
    ]);
  });

  it("is refused in a browser fixture, for a reason of its own", () => {
    const fixture = { steps: [{ expect: { boundaryFired: true, errorIncludes: ["boom"] } }] };
    expect(validateScenario(fixture, "browser")).toEqual([
      'steps[0]: "boundaryFired" is a scenario-tier assertion; this tier reads only what the page shows',
      'steps[0]: "errorIncludes" is a scenario-tier assertion; this tier treats every reported error as fatal',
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
      ['effects.load[0]: unknown key "vaule" (outcome, value)'],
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
      ['defaultEffect: unknown key "delay" (outcome, value)'],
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
      'unknown scenario key "stpes" (steps, effects, defaultEffect)',
      'effects.a[0]: unknown key "extra" (outcome, value)',
      'effects.a[0].outcome must be "ok" or "err", not "no"',
      'effects.b[0].outcome must be "ok" or "err"; it is missing',
      'defaultEffect.outcome must be "ok" or "err", not "maybe"',
      'a scenario needs a "steps" array',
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
