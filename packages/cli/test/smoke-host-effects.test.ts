import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { smokeFile, smokeLines } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { seed } from "./helpers/files.ts";

/** A program that asks its host for the dropped file as it opens, and has no `.err` reducer. */
const program = (cap: string): string => `slot shown : Text = "-"
effect drops cap=${cap} in=Unit out=Result(Text, Text)
reducer go  on=app.start        do= emit drops()
reducer got on=drops.ok($t, _)  do= shown := $t
tile Home = page(text(shown))
app A
    caps   = [${cap}]
    routes = {"/" -> Home}
    init   = []
`;

/** The file of {@link program}, with what `effects` answers beside it. */
function hosted(effects?: string): string {
  const file = seed(program("page.drops"));
  if (effects !== undefined) writeFileSync(join(dirname(file), "app.effects.json"), effects);
  return file;
}

const DROPS = ["page.drops"];

describe("smoke of an effect that only the host answers", () => {
  it("leaves it waiting, and says so", async () => {
    const file = hosted();
    const report = await smokeFile(file, DROPS);
    expect(report.issues).toEqual([]);
    expect(report.waiting).toEqual([{ effect: "drops", cap: "page.drops" }]);
    expect(smokeLines(report, { program: file, pathOption: "--path" }).slice(1)).toEqual([
      "  left waiting for the host: drops (page.drops) — app.effects.json can answer",
    ]);
  });

  it("answers it from the file beside the program", async () => {
    const answered = await smokeFile(
      hosted('{"drops": [{"outcome": "ok", "value": "a.txt"}]}'),
      DROPS,
    );
    expect(answered).toMatchObject({ ok: true, waiting: [] });
    const failed = await smokeFile(hosted('{"drops": [{"outcome": "err", "value": "no"}]}'), DROPS);
    expect(failed.issues.map((i) => i.message)).toEqual([
      '[kumiki] effect "drops" returned an error with no .err reducer: no',
    ]);
  });

  it.each([
    ['{"drop": []}', 'drop: the app has no effect named "drop" — did you mean "drops"?'],
    [
      '{"drops": [{"outcome": "ok", "value": 3}]}',
      'drops[0].value does not fit the out= of "drops": expected Text',
    ],
    ["[]", "it must map each effect's name to its scripted results, not []"],
  ])("refuses a file that holds %s", async (effects, problem) => {
    const file = hosted(effects);
    await expect(smokeFile(file, DROPS)).rejects.toThrow(
      `${join(dirname(file), "app.effects.json")} does not answer the effects of the program:\n  ${problem}`,
    );
  });

  it("fails as before on a capability that is not registered", async () => {
    const report = await smokeFile(seed(program("analytics.send")));
    expect(report.ok).toBe(false);
    expect(report.waiting).toEqual([]);
    expect(report.issues.map((i) => i.message).join("\n")).toContain(
      "no analytics.send of its own",
    );
  });

  it("is what `kumiki smoke` does", SPAWN, () => {
    const { out, code } = runCli(["smoke", feature("91-custom-capability")]);
    expect(code).toBe(0);
    expect(out).not.toContain("left waiting");
  });
});
