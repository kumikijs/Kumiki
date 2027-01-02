import { readFileSync } from "node:fs";
import { applyFixPlan, fixCmd, lockDef, planFix } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { printed } from "./helpers/console.ts";
import { APP_A, seed } from "./helpers/files.ts";
import { asAgent } from "./helpers/op-log.ts";

/** The one name close to `cont` is a `Text`'s, which the `Int` cannot take. */
const WRONG_NAME = `slot n : Int = 0
slot count : Text = ""
reducer reset on=ui.click(B) do= n := cont
reducer up on=ui.click(C) do= n := n + 1
tile B = button(text="0")
tile C = button(text="+")
tile App = column(B, C, text(n.show), text(count))
${APP_A}`;

/** As {@link WRONG_NAME}, and a name whose repair is right. */
const TWO_NAMES = WRONG_NAME.replace("n + 1", "m + 1");

describe("the dry run of fix", () => {
  it("lists no repair that --apply does not write, and says what it would add", async () => {
    const file = seed(WRONG_NAME);

    const { out, result } = await printed(() => fixCmd(file, false));

    expect(result).toBe(1);
    expect(out.split("\n")).toEqual([
      'error E0103 undef-ref at 3:39: Reference to undefined name "cont"',
      '  refused: replace "cont" with "count" at 3:39 in reducer.reset (it would add 1 error)',
      "    new: error E0201 type-mismatch at 3:39: Expected Int but got Text",
    ]);
    expect(applyFixPlan(file, undefined)).toMatchObject({ applied: 0, refused: [{}] });
  });

  it("marks the one that is not written beside the one that is, as --apply does", async () => {
    const file = seed(TWO_NAMES);

    const dry = await printed(() => fixCmd(file, false));
    const applied = await printed(() => fixCmd(file, true));

    const repairs = (out: string): string[] =>
      out.split("\n").filter((l) => /^ {2}(fix|refused| {2}new): /.test(l));
    expect(repairs(dry.out)).toHaveLength(3);
    expect(repairs(applied.out)).toEqual(repairs(dry.out));
    expect(readFileSync(file, "utf8")).toBe(TWO_NAMES.replace("m + 1", "n + 1"));
  });

  it("gives each refused repair with what it would add", () => {
    const { patches, refused, blocked } = planFix(seed(TWO_NAMES), undefined);

    expect(patches.map((p) => p.description)).toEqual(['replace "m" with "n" at 4:36']);
    expect(refused).toMatchObject([
      {
        patch: { description: 'replace "cont" with "count" at 3:39' },
        blocked: { reason: "introduced", introduced: [{ code: "E0201", pos: { line: 3 } }] },
      },
    ]);
    expect(blocked).toBeUndefined();
  });

  it("marks a repair of a definition another agent locked", async () => {
    const file = seed(TWO_NAMES);
    lockDef(file, "agent:a", "reducer.up");
    asAgent("agent:b");

    const { out } = await printed(() => fixCmd(file, false));

    expect(out).toContain("  refused: ");
    expect(out).toContain("reducer.up is locked by agent:a");
  });
});
