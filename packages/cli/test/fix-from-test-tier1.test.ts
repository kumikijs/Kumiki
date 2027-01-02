import { readFileSync } from "node:fs";
import { fixCmd, fixFromTest, runFixFromTest } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { printed } from "./helpers/console.ts";
import { seed, seedLines } from "./helpers/files.ts";
import { tiedCounts } from "./helpers/tie.ts";

const REPAIR_INTRODUCES_AN_ERROR = [
  "slot n  : Int  = 0",
  'slot cn : Text = ""',
  "reducer bump on=ui.click(Btn) do= n := cnt + 1",
  'tile Btn  = button(text="go")',
  "tile Page = column(Btn, text(n))",
  "test bumps =",
  "    reducer-test bump",
  "        given  = {slots: {n: 0}, event: {type: ui.click, target: Btn}}",
  "        expect = {slots: {n: 9}}",
  "app A",
  "    caps   = []",
  '    routes = {"/" -> Page, "/404" -> Page}',
  "    init   = []",
];

describe("tier-1 repair is gated the way every other write is", () => {
  it("rolls back a repair that introduces an error, and leaves the file alone", async () => {
    const file = seedLines(REPAIR_INTRODUCES_AN_ERROR);
    const before = readFileSync(file, "utf8");

    const outcome = await runFixFromTest(file, "bumps", true);

    expect(readFileSync(file, "utf8")).toBe(before);
    expect(outcome.status).toBe("compile-blocked");
    // Distinguishable from "no patch available": one was found, and refused.
    if (outcome.status === "compile-blocked") {
      expect(outcome.blocked.reason).toBe("introduced");
      if (outcome.blocked.reason === "introduced") {
        expect(outcome.blocked.introduced.map((e) => e.code)).toEqual(["E0201"]);
      }
      // The errors reported are the author's own, not the ones the repair made.
      expect(outcome.compileErrors.map((e) => e.code)).toEqual(["E0103"]);
    }
    expect(outcome).not.toHaveProperty("compileFixes");
  });

  it("prints the refusal in the same words `fix --apply` prints", async () => {
    const file = seedLines(REPAIR_INTRODUCES_AN_ERROR);
    const refusal = [
      "(auto-patch refused: it would add 1 error)",
      "  new: error E0201 type-mismatch at 3:40: Expected Int but got Text",
    ];

    const fromFix = await printed(() => fixCmd(file, true));
    const said = await printed(() => fixFromTest(file, "bumps", true));

    expect(fromFix.out.split("\n")).toEqual(refusal);
    expect(said.out.split("\n").slice(0, 2)).toEqual(refusal);
    // Never the header that says a repair landed.
    expect(said.out.split("\n").some((l) => l.startsWith("applied "))).toBe(false);
    expect(said.err).toBe('error E0103 undef-ref at 3:40: Reference to undefined name "cnt"');
  });

  it("says in a dry run what --apply says", async () => {
    const file = seedLines(REPAIR_INTRODUCES_AN_ERROR);

    const dry = await printed(() => fixFromTest(file, "bumps", false));

    expect(dry.result.status).toBe("compile-blocked");
    expect(dry.lines).toEqual((await printed(() => fixFromTest(file, "bumps", true))).lines);
  });

  it("proposes a repair the gate accepts the way `fix` prints one, and counts it", async () => {
    const file = seedLines(
      REPAIR_INTRODUCES_AN_ERROR.map((l) => l.replace('slot cn : Text = ""', "slot cn : Int = 0")),
    );
    const before = readFileSync(file, "utf8");

    const said = await printed(() => fixFromTest(file, "bumps", false));

    expect(said.result).toMatchObject({ status: "compile-proposed", compileFixes: 1 });
    expect(said.out.split("\n")).toEqual([
      'test "bumps" is blocked by compile errors; proposed fixes (dry-run):',
      'error E0103 undef-ref at 3:40: Reference to undefined name "cnt"',
      '  fix: replace "cnt" with "cn" at 3:40 in reducer.bump',
    ]);
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("still reaches compile-remaining when the gate passes and errors are left", async () => {
    const file = seedLines([
      'slot seen : Text = ""',
      "reducer clicked on=ui.click(B) do= seen := $route.path",
      "reducer other   on=ui.click(B) do= seen := nowhere",
      'tile B = button(text="go")',
      "tile App = column(B, text(seen))",
      "test t =",
      "    reducer-test clicked",
      '        given  = {slots: {seen: ""}, event: {type: ui.click, target: B}}',
      '        expect = {slots: {seen: "/x"}}',
      "app A",
      "    caps   = []",
      '    routes = {"/" -> App, "/404" -> App}',
      "    init   = []",
    ]);

    const outcome = await runFixFromTest(file, "t", true);

    expect(outcome.status).toBe("compile-remaining");
    if (outcome.status === "compile-remaining") {
      expect(outcome.compileFixes).toBe(1);
      expect(outcome.compileErrors?.map((e) => e.code)).toEqual(["E0103"]);
    }
    expect(readFileSync(file, "utf8")).toContain("seen := route.path");
  });
});

describe("a tie between close names at the compile tier", () => {
  // The compile tier answers before the named test is looked up, so the file needs no test.
  it.each([
    false,
    true,
  ])("is no-patch with the tied names, and writes nothing (apply: %s)", async (apply) => {
    const source = tiedCounts("countA", "countB");
    const file = seed(source);

    const outcome = await runFixFromTest(file, "any", apply);

    expect(outcome).toMatchObject({
      status: "no-patch",
      reason: "close-names-tied",
      candidates: ["countA", "countB"],
    });
    expect(readFileSync(file, "utf8")).toBe(source);
  });
});
