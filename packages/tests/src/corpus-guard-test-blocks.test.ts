import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordOne } from "./helpers/episodes.ts";
import { exampleChecks } from "./helpers/examples.ts";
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

const episodeTest = (log: string): string => `
test replay-matches =
    episode-test
        load   = "${log}"
        mocks  = {}
        expect = {slots-equal: from-log, no-panics: true, no-errors: true}
`;

/** The episode log an `episode-test` in the example written as `name` loads. */
const LOG = (name: string): string => `${name}.fixture.jsonl`;

/** `PROGRAM` followed by `blocks`, written as `name`, with a way to write its `LOG(name)`. */
function writeExample(
  name: string,
  blocks: string,
): { file: string; writeLog: (log: string) => void } {
  const file = writeSource(`corpus-guard-test-blocks/${name}`, PROGRAM + blocks);
  return { file, writeLog: (log) => writeFileSync(join(dirname(file), LOG(name)), log) };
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
    const { file, writeLog } = writeExample(
      name,
      reducerTest(1) + tileTest(5) + propertyTest(1) + episodeTest(LOG(name)),
    );
    const episode = await recordOne(() => loadApp(file), { do: { clickText: "+1" } });
    writeLog(`${JSON.stringify(episode)}\n`);
    expect(await guardFailures(file)).toEqual([]);
  });

  it.each<{ kind: string; test: string; blocks: string; log?: string }>([
    { kind: "reducer-test", test: "inc-adds-one", blocks: reducerTest(2) },
    { kind: "tile-test", test: "app-shows-count", blocks: tileTest(6) },
    { kind: "property-test", test: "inc-raises-count", blocks: propertyTest(2) },
    // A log with no episodes in it fails its `episode-test`, whatever the test expects.
    {
      kind: "episode-test",
      test: "replay-matches",
      blocks: episodeTest(LOG("episode-test")),
      log: "",
    },
  ])("fails an example whose $kind fails, naming it", async ({ kind, test, blocks, log }) => {
    const { file, writeLog } = writeExample(kind, blocks);
    if (log !== undefined) writeLog(log);
    expect(await guardFailures(file)).toEqual([expect.stringContaining(test)]);
  });
});
