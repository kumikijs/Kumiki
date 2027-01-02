import { runScenarioSource, testFile } from "@kumikijs/cli";
import type { Scenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { writeSource } from "./helpers/load.ts";

const PROGRAM = `type NoteId = nominal Text
slot opened : Time         = now
slot first  : NoteId       = NoteId.fresh()
slot due    : Time         = Time.parse("2030-01-01T00:00:00Z").get-or(now)
slot ids    : List(NoteId) = []
slot dice   : List(Int)    = []
slot kept   : Option(Time) = None

effect keep
    cap         = storage.write
    in          = Time
    out         = Result(Unit, Text)
    map-request = {key: "opened", value: $1}

reducer mint on=ui.click(Mint) do= ids := ids.push(NoteId.fresh())
reducer roll on=ui.click(Roll) do= dice := dice.push((random() * 6).floor + 1)
reducer hold on=ui.click(Hold) do= kept := Some(now)

tile Mint = button(text="Mint")
tile Roll = button(text="Roll")
tile Hold = button(text="Hold")
tile Due  = text(if due < now then "overdue" else "in " + (due.diff(now).to-ms / 86400000).floor.show + " days")
tile Home = page(Mint, Roll, Hold, Due)

app A
    caps   = [storage.write]
    routes = {"/" -> Home}
    init   = [keep(now)]
`;

const AT = `Time.parse("2026-03-07T09:00:00Z").get`;

/** Whether each of `tests`, run in turn in one app, passes, and what is said of it otherwise. */
const outcomes = (...tests: string[]): Promise<(true | string)[]> => outcomesOf(PROGRAM, ...tests);

const outcomesOf = async (program: string, ...tests: string[]): Promise<(true | string)[]> => {
  const written = tests.map((t, i) => `test t${i} = ${t}\n`).join("");
  const results = await testFile(writeSource("given-environment", `${program}${written}`));
  return results.map((r) => r.pass || (r.error ?? `${r.actual} at ${r.diffAt}`));
};

describe("a test that gives the environment", () => {
  it("has the same time in what it seeds, in what it runs and in what it expects", async () => {
    const due = `tile-test Due given={time: ${AT}, slots: {due: now.plus(Duration.d(3))}} expect=text("in 3 days")`;
    expect(await outcomes(...Array.from({ length: 5 }, () => due))).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(
      await outcomes(
        `reducer-test hold given={time: ${AT}} expect={slots: {kept: Some(${AT})}}`,
        `property-test for-all={n: Int} given={time: ${AT}, slots: {due: now}} invariant=due == now && due == ${AT}`,
      ),
    ).toEqual([true, true]);
  });

  it("answers random() and fresh() from its lists in turn, each case of a property-test from the start", async () => {
    expect(
      await outcomes(
        `reducer-test roll given={random: [0, 0.99], slots: {dice: [(random() * 6).floor]}} expect={slots: {dice: [0, 6]}}`,
        `reducer-test mint given={fresh: ["a", "b", "c"]} expect={slots: {first: "a", ids: ["b"]}}`,
        `property-test for-all={n: Int} given={random: [0.5]} invariant=run-reducer(roll).slots.dice == [4]`,
      ),
    ).toEqual([true, true, true]);
  });

  it("draws the initial values from its lists once, also where a property-test runs reducers", async () => {
    const seeded = PROGRAM.replace("slot opened", "slot seed : Float = random()\nslot opened");
    expect(
      await outcomesOf(
        seeded,
        `property-test for-all={n: Int} given={random: [0.1, 0.5]} invariant=run-reducer(roll).slots.dice == [4]`,
        `property-test for-all={n: Int} given={random: [0.1, 0.5, 0.9]} invariant=run-reducer(roll).slots.dice == [4] && run-reducer(roll).slots.dice == [6]`,
        `property-test for-all={n: Int} given={random: [0], fresh: ["a", "b"]} invariant=run-reducer(mint).slots.ids == ["b"] && first == "a"`,
      ),
    ).toEqual([true, true, true]);
  });

  it("gives the time to the initial values, and takes it back for the next test", async () => {
    expect(
      await outcomes(
        `reducer-test roll given={time: ${AT}, random: [0]} expect={slots: {opened: ${AT}}}`,
        `reducer-test roll given={random: [0]} expect={slots: {opened: ${AT}}}`,
      ),
    ).toEqual([true, expect.stringContaining("slots.opened")]);
  });

  it("fails where more is asked for than it gives, or a number random() never answers", async () => {
    expect(
      await outcomes(
        "reducer-test roll given={random: []} expect={slots: {dice: [1]}}",
        "reducer-test roll given={random: [1]} expect={slots: {dice: [7]}}",
      ),
    ).toEqual([
      "Error: random() has no value left: 0 given, and one more asked for",
      "Error: random() answers a number from 0 up to but not 1, not 1",
    ]);
  });
});

describe("a scenario that gives the environment", () => {
  const run = async (scenario: Scenario): Promise<string[]> => {
    const { steps } = await runScenarioSource(PROGRAM, scenario);
    return steps.flatMap((s) => [...s.failures, ...s.errors]);
  };

  it("opens the app at its time, and moves it by what each step waits", async () => {
    const at = Date.parse("2029-12-29T12:00:00Z");
    expect(
      await run({
        time: "2029-12-29T12:00:00Z",
        fresh: ["n1", "n2"],
        random: [0.5],
        steps: [
          {
            expect: {
              state: { opened: at, first: "n1" },
              emits: [{ effect: "keep", input: at }],
              domIncludes: "in 2 days",
            },
          },
          { do: { clickText: "Mint" }, expect: { state: { ids: ["n2"] } } },
          { do: { clickText: "Roll" }, expect: { state: { dice: [4] } } },
          { do: { wait: 86_400_000 } },
          {
            do: { clickText: "Hold" },
            expect: {
              state: { kept: { _tag: "Some", _0: at + 86_400_000 } },
              domIncludes: "in 1 days",
            },
          },
        ],
      }),
    ).toEqual([]);
  });

  it("reports the reducer that asks for more than it gives", async () => {
    const [said] = await run({ random: [], steps: [{ do: { clickText: "Roll" } }] });
    expect(said).toContain('error in reducer "roll": random() has no value left');
  });

  it("leaves the next run the clock and the ids of the page", async () => {
    await run({ time: "2001-01-01T00:00:00Z", fresh: ["n1"], steps: [{ expect: { state: {} } }] });
    const { steps } = await runScenarioSource(PROGRAM, { steps: [{ expect: { state: {} } }] });
    expect(steps[0]?.state.opened).toBeGreaterThan(Date.parse("2026-01-01"));
    expect(steps[0]?.state.first).toMatch(/^[0-9a-f-]{36}$/);
  });
});
