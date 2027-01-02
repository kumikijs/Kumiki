import { runScenarioSource, smokeSource } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";

/** A reducer that emits again what it is the answer to, from the event `starts` on. */
const endless = (starts: string): string => `slot n : Int = 0
effect ping cap=storage.write
            in=Int
            out=Result(Unit, Text)
            map-request={key: "k", value: $1}
reducer go    on=${starts}        do= emit ping(n)
reducer again on=ping.ok(_, _)    do= { n := n + 1; emit ping(n) }
reducer err   on=ping.err(_, _)   do= n := 0
tile Go   = button(text="go")
tile Home = page(text(n.show), Go)
app A
    caps   = [storage.write]
    routes = {"/" -> Home}
    init   = []
`;

const CUT = 'effect chain still running after 10000 reducers — stopped, "again" not run';

describe("an effect chain that never settles", () => {
  it.each([
    ["app.start", undefined],
    ["ui.click(Go)", 'click button[0] ("go")'],
  ])("fails smoke with the reducer that would run next, from %s", async (starts, trigger) => {
    const report = await smokeSource(endless(starts));
    expect(report.ok).toBe(false);
    expect(report.issues).toMatchObject([{ phase: "async", message: CUT, trigger }]);
  });

  it.each([
    ["app.start", "mount"],
    ["ui.click(Go)", 'clickText "go"'],
  ])("ends a scenario at the step it starts in, from %s", async (starts, at) => {
    const { ok, steps } = await runScenarioSource(endless(starts), {
      steps: [{ do: { clickText: "go" } }, { expect: { state: { n: 0 } } }],
    });
    expect(ok).toBe(false);
    expect(steps.map((s) => [s.label ?? s.action, s.errors, s.failures])).toEqual([
      [at, [CUT], []],
    ]);
  });

  it("is not cut where its answers take time", async () => {
    const { ok } = await runScenarioSource(endless("app.start"), {
      steps: [{ do: { wait: 50 } }],
      effects: { ping: [{ outcome: "ok", after: 1 }] },
    });
    expect(ok).toBe(true);
  });
});
