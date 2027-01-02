import { type AppShape, type ReducerSpec, runScenario, type Scenario } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { type StandingClock, standStill } from "../src/scenario/clock.ts";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

const AT = Date.UTC(2026, 2, 7, 9);

describe("a clock that stands still", () => {
  let clock: StandingClock;
  const page = { setTimeout, clearTimeout, setInterval, clearInterval, Date };
  const stand = (): StandingClock => {
    clock = standStill(AT);
    return clock;
  };
  afterEach(() => clock.release());

  it("is what Date reads, and moves by what it is moved alone", async () => {
    const { advance } = stand();
    expect(Date.now()).toBe(AT);
    expect(new Date()).toEqual(new page.Date(AT));
    expect(new Date(5)).toEqual(new page.Date(5));
    expect(new Date()).toBeInstanceOf(page.Date);
    await advance(1500, undefined);
    expect(Date.now()).toBe(AT + 1500);
  });

  it("runs each timer at its time, and in the order they fall due", async () => {
    const { advance } = stand();
    const ran: [string, number][] = [];
    const note = (name: string) => (): void => void ran.push([name, Date.now() - AT]);
    setTimeout(note("late"), 300);
    setTimeout(note("soon"), 100);
    setTimeout(note("soon too"), 100);
    const every = setInterval(note("every"), 120);
    setTimeout(() => setTimeout(note("set by one"), 50), 200);
    clearTimeout(setTimeout(note("cleared"), 10));
    await advance(299, undefined);
    clearInterval(every);
    await advance(100, undefined);
    expect(ran).toEqual([
      ["soon", 100],
      ["soon too", 100],
      ["every", 120],
      ["every", 240],
      ["set by one", 250],
      ["late", 300],
    ]);
  });

  it("lets what a timer starts answer before the next one runs", async () => {
    const { advance } = stand();
    const ran: string[] = [];
    setTimeout(() => {
      setTimeout(() => ran.push("next turn"));
      void Promise.resolve()
        .then(() => {})
        .then(() => ran.push("promise"));
    }, 10);
    setTimeout(() => ran.push("later"), 11);
    await advance(20, undefined);
    expect(ran).toEqual(["promise", "next turn", "later"]);
  });

  it("leaves a timer of the next turn to run without being moved", async () => {
    const { real } = stand();
    const ran: string[] = [];
    setTimeout(() => ran.push("next turn"));
    clearTimeout(setTimeout(() => ran.push("cleared")));
    await new Promise((resolve) => real.setTimeout(resolve, 5));
    expect(ran).toEqual(["next turn"]);
  });

  it("stops where its signal is aborted", async () => {
    const { advance } = stand();
    const stop = new AbortController();
    let ran = 0;
    setInterval(() => {
      if (++ran === 3) stop.abort(new Error("enough"));
    }, 10);
    await expect(advance(1_000_000, stop.signal)).rejects.toThrow("enough");
    expect(ran).toBe(3);
  });

  it("gives back the clock of the page, with the timers that are left", async () => {
    const { advance, release } = stand();
    const ran: string[] = [];
    setTimeout(() => ran.push("left"), 30);
    await advance(20, undefined);
    release();
    expect({ setTimeout, clearTimeout, setInterval, clearInterval, Date }).toEqual(page);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ran).toEqual(["left"]);
  });
});

const count = (name: string, event: ReducerSpec["event"]): ReducerSpec => ({
  name,
  event,
  apply: (live) => ({ slots: { [name]: (live[name] as number) + 1 }, emits: [] }),
});

const go: ReducerSpec = {
  name: "go",
  event: { kind: "lifecycle", name: "never" },
  apply: () => ({ slots: {}, emits: [{ effect: "load", args: [] }] }),
};

/** An app whose `load` runs under `how`, and which counts its answers and a timer of a minute. */
const app = (how: Partial<AppShape["effects"][string]>): AppShape =>
  bareApp({
    slots: { answered: { value: 0 }, failed: { value: 0 }, minute: { value: 0 } },
    effects: {
      load: { name: "load", cap: "", invoke: async () => ({ kind: "ok", value: null }), ...how },
    },
    reducers: [
      go,
      count("answered", { kind: "effect", effect: "load", outcome: "ok" }),
      count("failed", { kind: "effect", effect: "load", outcome: "err" }),
      count("minute", { kind: "timer", intervalMs: 60_000 }),
    ],
    root: () => ({ kind: "column", children: [] }),
  });

const time = "2026-03-07T09:00:00Z";
const failures = async (given: AppShape, scenario: Scenario): Promise<string[]> => {
  const { steps } = await runScenario(given, freshRoot(), scenario);
  return steps.flatMap((s) => [...s.failures, ...s.errors, ...(s.actionError ?? [])]);
};

describe("a scenario that gives the time", () => {
  it.each<[string, AppShape, Omit<Scenario, "time">]>([
    [
      "a timer",
      app({}),
      {
        steps: [
          { do: { wait: 59_999 }, expect: { state: { minute: 0 } } },
          { do: { wait: 1 }, expect: { state: { minute: 1 } } },
          { do: { wait: 600_000 }, expect: { state: { minute: 11 } } },
        ],
      },
    ],
    [
      "a debounce",
      app({ policy: { kind: "debounce", ms: 300 } }),
      {
        steps: [
          { do: { dispatch: "go" }, expect: { state: { answered: 0 } } },
          { do: { wait: 200 }, expect: { state: { answered: 0 } } },
          { do: { dispatch: "go" }, expect: { state: { answered: 0 } } },
          { do: { wait: 299 }, expect: { state: { answered: 0 } } },
          { do: { wait: 1 }, expect: { state: { answered: 1 } } },
        ],
      },
    ],
    [
      "the waits of a retry",
      app({ retry: { kind: "exponential", n: 3, ms: 1000, factor: 2 } }),
      {
        effects: {
          load: [
            { outcome: "err", value: { status: 503, message: "busy" } },
            { outcome: "err", value: { status: 503, message: "busy" } },
            { outcome: "ok" },
          ],
        },
        steps: [
          { do: { dispatch: "go" }, expect: { emits: ["load"] } },
          { do: { wait: 1000 }, expect: { emits: ["load"], state: { answered: 0 } } },
          { do: { wait: 1999 }, expect: { emits: [] } },
          { do: { wait: 1 }, expect: { emits: ["load"], state: { answered: 1, failed: 0 } } },
        ],
      },
    ],
    [
      "a scripted result",
      app({}),
      {
        effects: { load: [{ outcome: "ok", after: 86_400_000 }] },
        steps: [
          { do: { dispatch: "go" }, expect: { state: { answered: 0 } } },
          { do: { wait: 86_400_000 }, expect: { state: { answered: 1 } } },
        ],
      },
    ],
  ])("has %s fall due without waiting for it", async (_, given, scenario) => {
    expect(await failures(given, { time, ...scenario })).toEqual([]);
    expect(Math.abs(Date.now() - AT)).toBeGreaterThan(1000);
  });

  it("waits in real time without one", async () => {
    const begun = Date.now();
    expect(await failures(app({}), { steps: [{ do: { wait: 60 } }] })).toEqual([]);
    expect(Date.now() - begun).toBeGreaterThanOrEqual(60);
  });
});

describe("what a scenario document says of the environment", () => {
  const steps = [{ expect: { state: {} } }];
  it.each<[string, object, string]>([
    [
      "time",
      { time: "tomorrow" },
      '"time" must be a date and time such as "2026-03-07T09:00:00Z", not "tomorrow"',
    ],
    [
      "random",
      { random: [0.5, 1] },
      '"random" must be a list of numbers, each from 0 up to but not 1, not [0.5,1]',
    ],
    ["fresh", { fresh: "t1" }, '"fresh" must be a list of ids, each a text, not "t1"'],
    [
      "a wait longer than a timer holds",
      { time, steps: [{ do: { wait: 3e9 } }] },
      'steps[0]: "wait" needs a duration in milliseconds, 0 to 2147483647',
    ],
    [
      "a wait longer than a minute without a time",
      { steps: [{ do: { wait: 60_001 } }] },
      'steps[0]: "wait" needs a duration in milliseconds, 0 to 60000',
    ],
  ])("is refused: %s", async (_, document, problem) => {
    expect(await failures(app({}), { steps, ...document } as Scenario)).toEqual([problem]);
  });
});
