import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ProgramDiagnostic } from "../src/diagnostic.ts";
import { type CliResult, runCli, SPAWN, spawns } from "./helpers/cli.ts";
import { APP_A, seed, seedFiles } from "./helpers/files.ts";

const TWO_ERRORS = `slot count : Int = "none"
tile App = column(
  text(cuont))
${APP_A}`;

/** The whole of stdout, which holds nothing but the array. */
const reported = ({ stdout }: CliResult): ProgramDiagnostic[] => JSON.parse(stdout);

describe("kumiki check --json", () => {
  it("prints an empty array for a program with nothing to report", SPAWN, () => {
    const result = runCli(["check", seed(`tile App = text("ok")\n${APP_A}`), "--json"]);
    expect(result).toMatchObject({ stdout: "[]\n", stderr: "", code: 0 });
  });

  it(
    "gives each diagnostic its file, place and definition, and exits 1 for an error",
    SPAWN,
    () => {
      const result = runCli(["check", seed(TWO_ERRORS, "shop.kumiki"), "--json"]);
      expect(result).toMatchObject({ stderr: "", code: 1 });
      expect(reported(result)).toEqual([
        {
          code: "E0201",
          kind: "type-mismatch",
          message: "Expected Int but got Text",
          file: "shop.kumiki",
          line: 1,
          col: 20,
          definition: "slot.count",
          severity: "error",
        },
        expect.objectContaining({ code: "E0103", line: 3, col: 8, definition: "tile.App" }),
      ]);
    },
  );

  it("reports the diagnostics the narrowing flags leave", SPAWN, () => {
    const result = runCli(["check", seed(TWO_ERRORS), "--json", "--refs"]);
    expect(reported(result).map(({ code }) => code)).toEqual(["E0103"]);
  });

  it("carries the field that names the repair", SPAWN, () => {
    const unlisted = `slot m : Map(Text, Int) = {}
tile App = column(for x in m text(x))
${APP_A}`;
    expect(reported(runCli(["check", seed(unlisted), "--json"]))).toEqual([
      expect.objectContaining({ code: "E0218", accessor: "keys", definition: "tile.App" }),
    ]);
  });

  it("lists a warning, and exits 0 for warnings alone", SPAWN, () => {
    const never = `slot n : Int = 0
reducer hit on=ui.submit(Go) do= n := n + 1
tile Go = button(text="go")
tile App = column(text(n), Go)
${APP_A}`;
    const result = runCli(["check", seed(never), "--json"]);
    expect(result).toMatchObject({ stderr: "", code: 0 });
    expect(reported(result)).toEqual([
      expect.objectContaining({ code: "W0212", severity: "warning", definition: "reducer.hit" }),
    ]);
  });

  it(
    "reports a definition that does not parse as E0000, and the rest of the program",
    SPAWN,
    () => {
      const result = runCli(["check", seed("slot n : \n"), "--json"]);
      expect(result).toMatchObject({ stderr: "", code: 1 });
      expect(reported(result)).toEqual([
        {
          code: "E0000",
          kind: "parse-error",
          message: "Expected a type, got the end of the file",
          file: "app.kumiki",
          line: 2,
          col: 1,
          definition: "slot.n",
          severity: "error",
        },
        expect.objectContaining({ code: "E0003" }),
      ]);
    },
  );

  it("puts a missing app in no definition, though one starts where it is reported", SPAWN, () => {
    const [missing] = reported(runCli(["check", seed('tile T = text("a")\n'), "--json"]));
    expect(missing).toMatchObject({ code: "E0003", line: 1, col: 1 });
    expect(missing).not.toHaveProperty("definition");
  });

  it("names no file for a missing app of a program in several", SPAWN, () => {
    const dir = seedFiles({ "count/slots.kumiki": "slot n : Int = 0\n" });
    const [missing] = reported(runCli(["check", dir, "--json"]));
    expect(missing).toMatchObject({ code: "E0003" });
    expect(missing).not.toHaveProperty("file");
  });

  it("names the file of a program in several, and the line in it", SPAWN, () => {
    const dir = seedFiles({
      "app.kumiki": APP_A,
      "count/slots.kumiki": "slot n : Int = 0\n",
      "count/tiles.kumiki": "# The page\ntile App = text(nn)\n",
    });
    expect(reported(runCli(["check", dir, "--json"]))).toEqual([
      expect.objectContaining({
        code: "E0103",
        file: "count/tiles.kumiki",
        line: 2,
        definition: "tile.App",
      }),
    ]);
  });

  it("prints nothing on stdout when there is no program to check", spawns(2), () => {
    const missing = runCli(["check", "missing.kumiki", "--json"]);
    expect(missing).toMatchObject({ stdout: "", code: 1 });
    expect(missing.stderr).toContain("not found");

    const file = seed(`tile App = text("ok")\n${APP_A}`);
    writeFileSync(join(dirname(file), "kumiki.caps.json"), "{");
    const unreadable = runCli(["check", file, "--json"]);
    expect(unreadable).toMatchObject({ stdout: "", code: 1 });
    expect(unreadable.stderr).toContain("capability manifest error");
  });

  it("names definitions the other verbs take, until none is reported", spawns(6), () => {
    const file = seed(TWO_ERRORS);
    expect(runCli(["fix", file, "--apply"]).code).toBe(1);
    const [left, ...others] = reported(runCli(["check", file, "--json"]));
    expect(others).toEqual([]);
    const definition = left?.definition ?? "";
    expect(runCli(["view", file, definition]).stdout).toBe('slot count : Int = "none"\n');
    expect(runCli(["replace", file, definition, "Int = 0"]).code).toBe(0);
    expect(reported(runCli(["check", file, "--json"]))).toEqual([]);
  });
});
