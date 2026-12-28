import { addDef, editDef, removeDef, renameDef, replaceDef } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { APP_A, read, seed } from "./helpers/files.ts";

const TWO_WRONG = `slot a : Int = "x"
slot b : Int = "y"
tile App = column(text(a.show), text(b.show))
${APP_A}`;

describe("a write to a program that has errors", () => {
  it("repairs one of two, and says which is left", SPAWN, () => {
    const file = seed(TWO_WRONG);
    const { stdout, code } = runCli(["replace", file, "slot.a", "Int = 1"]);
    expect(code).toBe(0);
    expect(stdout.split("\n")).toEqual([
      expect.stringMatching(/^replaced slot\.a {2}\(op_\w+\)$/),
      "  already there: E0201 at 2:16 in slot.b: Expected Int but got Text",
      "",
    ]);
    const second = runCli(["replace", file, "slot.b", "Int = 2"]);
    expect(second.stdout).toMatch(/^replaced slot\.b {2}\(op_\w+\)\n$/);
  });

  it.each<[string, (file: string) => { remaining: readonly unknown[] }]>([
    ["add", (file) => addDef(file, "slot", "c", "Int = 0")],
    ["edit", (file) => editDef(file, "slot.a", { find: '"x"', replace: '"z"' })],
    ["remove", (file) => removeDef(file, "app.A", false)],
    // The message and the definition of an error may both hold the name.
    ["rename", (file) => renameDef(file, "slot.a", "first")],
  ])("%s leaves both", (_, write) => {
    const { remaining } = write(seed(TWO_WRONG));
    expect(remaining).toHaveLength(2);
  });

  it("is refused for the error it adds, with its place and its definition, and lists the rest", () => {
    const file = seed(TWO_WRONG);
    let said = "";
    try {
      replaceDef(file, "tile.App", "column(text(a.show), text(nope))");
    } catch (e) {
      said = (e as Error).message;
    }
    expect(said.split("\n")).toEqual([
      expect.stringContaining("replace rejected: Validation failed: it would add 1 error;"),
      expect.stringMatching(/^ {2}new: E0103 at 3:\d+ in tile\.App: /),
      expect.stringMatching(/^ {2}already there: E0201 at 1:16 in slot\.a: /),
      expect.stringMatching(/^ {2}already there: E0201 at 2:16 in slot\.b: /),
    ]);
    expect(read(file)).toBe(TWO_WRONG);
  });

  it("is refused for an error that only moves to another definition", () => {
    const file = seed(`slot a : Int = "x"
slot b : Int = a
tile App = column(text(b.show))
${APP_A}`);
    expect(() => replaceDef(file, "slot.a", 'Text = "x"')).toThrowError(
      /^ {2}new: E0201 at 2:\d+ in slot\.b: /m,
    );
  });

  it("reports what follows from an undefined name only where the name is defined", () => {
    const file = seed(`slot n : Int = 0
reducer go on=ui.click(App) do= n := nope.get.size
tile App = column(text(n.show))
${APP_A}`);
    const { remaining } = replaceDef(file, "slot.n", "Int = 1");
    expect(remaining.map((e) => e.error.code)).toEqual(["E0103"]);
  });
});
