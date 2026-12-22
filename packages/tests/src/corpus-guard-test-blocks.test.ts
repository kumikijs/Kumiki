import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordOne } from "./helpers/episodes.ts";
import { exampleChecks, testBlockFailures } from "./helpers/examples.ts";
import { loadApp, writeSource } from "./helpers/load.ts";

const PROGRAM = `slot count : Int = 0

reducer inc on=ui.click(IncBtn) do= count := count + 1

tile IncBtn = button(text="+1", onClick=inc)
tile App    = column(heading("Count: " + count.show), IncBtn)

app GuardProbe
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const reducerTest = (after: number): string => `
test inc-adds-one =
    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: ${after}}, effects: []}
`;

const tileTest = (shown: number): string => `
test app-shows-count =
    tile-test App
        given  = {slots: {count: 5}}
        expect = column(heading("Count: ${shown}"), button(text="+1", onClick=inc))
`;

const propertyTest = (step: number): string => `
test inc-raises-count =
    property-test
        for-all   = {count: Int where between(0, 50)}
        given     = {slots: {count: count}, event: {type: ui.click, target: IncBtn}}
        invariant = run-reducer(inc).slots.count == count + ${step}
`;

const episodeTest = (log: string, slots = "from-log"): string => `
test replay-matches =
    episode-test
        load   = "${log}"
        mocks  = {}
        expect = {slots-equal: ${slots}, no-panics: true, no-errors: true}
`;

/** The episode log an `episode-test` in the example written as `name` loads. */
const LOG = (name: string): string => `${name}.fixture.jsonl`;

/** An example written as `name`: `PROGRAM` followed by `blocks`. */
type Example = { name: string; file: string };

function writeExample(name: string, blocks: string): Example {
  return { name, file: writeSource(`corpus-guard-test-blocks/${name}`, PROGRAM + blocks) };
}

/** Writes, as the example's `LOG(name)`, a run of it in which `+1` is clicked once. */
async function recordClick({ name, file }: Example): Promise<void> {
  const episode = await recordOne(() => loadApp(file), { do: { clickText: "+1" } });
  writeFileSync(join(dirname(file), LOG(name)), `${JSON.stringify(episode)}\n`);
}

/** What each of the corpus guard's checks reports for the example at `file`, for those that fail. */
async function guardFailures(file: string): Promise<string[]> {
  const failures: string[] = [];
  for (const check of exampleChecks) {
    try {
      await check.run(file);
    } catch (e) {
      failures.push(`${check.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return failures;
}

describe("the example corpus guard runs an example's test blocks", () => {
  it("passes an example whose blocks of every kind pass", async () => {
    const name = "passing";
    const example = writeExample(
      name,
      reducerTest(1) + tileTest(5) + propertyTest(1) + episodeTest(LOG(name)),
    );
    await recordClick(example);
    expect(await guardFailures(example.file)).toEqual([]);
  });

  it.each<{ kind: string; test: string; blocks: string; diffAt: string; record?: true }>([
    { kind: "reducer-test", test: "inc-adds-one", blocks: reducerTest(2), diffAt: "slots.count" },
    { kind: "tile-test", test: "app-shows-count", blocks: tileTest(6), diffAt: "column[0].text" },
    {
      kind: "property-test",
      test: "inc-raises-count",
      blocks: propertyTest(2),
      diffAt: "(property)",
    },
    // The log is a real run of the click, so the replay runs and lands on a count `expect` refuses.
    {
      kind: "episode-test",
      test: "replay-matches",
      blocks: episodeTest(LOG("episode-test"), "{count: 2}"),
      diffAt: "slots.count",
      record: true,
    },
  ])("fails an example whose $kind fails, naming it and where", async (row) => {
    const example = writeExample(row.kind, row.blocks);
    if (row.record) await recordClick(example);
    const failures = await guardFailures(example.file);
    expect(failures).toEqual([expect.stringContaining(`${row.test} failed: `)]);
    expect(failures[0]).toContain(`"diffAt":"${row.diffAt}"`);
  });

  it("names the failing block alone when a passing one runs before it", async () => {
    const { file } = writeExample("mixed", reducerTest(1) + tileTest(6));
    const failures = await guardFailures(file);
    expect(failures).toEqual([expect.stringContaining("app-shows-count failed")]);
    expect(failures.join("\n")).not.toContain("inc-adds-one");
  });
});

describe("testBlockFailures", () => {
  it("reports a block the run gave no result", () => {
    expect(
      testBlockFailures(
        ["inc-adds-one", "app-shows-count"],
        [{ name: "inc-adds-one", pass: true }],
      ),
    ).toEqual(["app-shows-count has no result"]);
  });
});
