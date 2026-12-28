import { copyFileSync, readFileSync } from "node:fs";
import { testFile } from "@kumikijs/cli";
import { parseEpisodeLogText } from "@kumikijs/compiler/node";
import { feature } from "@kumikijs/examples";
import type { EpisodeLogEntry } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { recordScenario, untimed, withFixture } from "./helpers/episodes.ts";
import { writeSource } from "./helpers/load.ts";
import { editedIn } from "./helpers/source.ts";

const EXAMPLE = feature("464-sign-in-and-the-episode-log");
const beside = (path: string, ending: string) => path.replace(/\.kumiki$/, ending);
const FIXTURE = beside(EXAMPLE, ".fixture.jsonl");
const SOURCE = readFileSync(EXAMPLE, "utf8");

/** The log the example's scenario records of `source`. */
async function logOf(name: string, source: string): Promise<EpisodeLogEntry[]> {
  const path = writeSource(`sign-in-episode-log/${name}`, source);
  copyFileSync(beside(EXAMPLE, ".scenario.json"), beside(path, ".scenario.json"));
  return recordScenario(path);
}

describe("the log of a sign-in whose password and token are in volatile slots", () => {
  it("is the example's fixture, and holds neither", async () => {
    const log = await recordScenario(EXAMPLE);
    const kept = parseEpisodeLogText(readFileSync(FIXTURE, "utf8")) as EpisodeLogEntry[];
    expect(log.map(untimed)).toEqual(kept.map(untimed));
    const text = JSON.stringify(log);
    expect(text).toContain("yui@example.com");
    expect(text).not.toMatch(/horse|t-81f3/);
  });

  it("replays to the slots it recorded", async () => {
    const results = await testFile(withFixture(EXAMPLE, await recordScenario(EXAMPLE)));
    expect(results).toMatchObject([{ name: "replay-the-sign-in", pass: true }]);
  });

  it.each([
    ["password", "correct horse"],
    ["token", "t-81f3"],
  ])("holds the %s of a program whose slot is not volatile", async (slot, text) => {
    const { source } = editedIn(SOURCE, [`slot ${slot} `], "volatile ", "");
    expect(JSON.stringify(await logOf(slot, source))).toContain(text);
  });

  it("holds no password a control bound to the slot wrote, which its submit still sends", async () => {
    const { source } = editedIn(
      SOURCE,
      ["tile PasswordBox"],
      'input(value=password, type="password")',
      "input(bind=password)",
    );
    const log = await logOf("bound", source);
    expect(JSON.stringify(log)).not.toContain("horse");
    const sent = log.flatMap((ep) => ep.steps.filter((s) => s.kind === "effect-start"));
    expect(sent.map((s) => s.args)).toContainEqual({
      email: "yui@example.com",
      password: "[volatile]",
    });
  });
});
