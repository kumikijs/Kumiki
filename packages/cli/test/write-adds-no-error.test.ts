import {
  addDef,
  editDef,
  patchApply,
  patchRevert,
  removeDef,
  renameDef,
  replaceDef,
} from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { APP_A, read, seed } from "./helpers/files.ts";

const TWO_WRONG = `slot a : Int = "x"
slot b : Int = "y"
tile App = column(text(a.show), text(b.show))
${APP_A}`;

describe("a rename in a program that has errors", () => {
  it.each<[string, string, string, string[]]>([
    [
      "a field",
      "type User = {age: Int}\nslot user : User = {age: 1}\nslot name : Text = user.name",
      "slot.name",
      ["E0304", "E0108"],
    ],
    [
      "a field and the definition",
      "type User = {age: Int}\nfn name(u: User) -> Text = u.name",
      "fn.name",
      ["E0108"],
    ],
    [
      "an effect",
      'slot n : Int = 0\nreducer name on=ui.click(App) do= emit name("x")',
      "reducer.name",
      ["E0104"],
    ],
  ])("leaves one whose message has the old name as %s", (_, defs, qname, codes) => {
    const file = seed(`${defs}\ntile App = text("a")\n${APP_A}`);
    const { remaining } = renameDef(file, qname, "title");
    expect(remaining.map((e) => e.error.code)).toEqual(codes);
  });

  it("follows two names that trade places", () => {
    const file = seed(TWO_WRONG);
    const rename = (name: string, newName: string) => ({
      op: "rename",
      layer: "slot",
      name,
      newName,
    });
    const { remaining } = patchApply(file, [rename("a", "c"), rename("b", "a"), rename("c", "b")]);
    expect(remaining.map((e) => e.definition)).toEqual(["slot.b", "slot.a"]);
  });

  it("to the name it has lists them too", () => {
    expect(renameDef(seed(TWO_WRONG), "slot.a", "a").remaining).toHaveLength(2);
  });
});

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
    [
      "patch revert of a replace",
      (file) => patchRevert(file, replaceDef(file, "tile.App", 'text("a")').opId),
    ],
    ["patch revert of a remove", (file) => patchRevert(file, removeDef(file, "app.A", false).opId)],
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

  it("is refused for the line it writes above one like it, and names that line", () => {
    const file = seed(`slot n : Int = 0
slot m : Int = 0
reducer go on=ui.click(App) do=
  m := 1
  n := "old"
tile App = column(text(n.show), text(m.show))
${APP_A}`);
    expect(() =>
      editDef(file, "reducer.go", { find: "m := 1", replace: 'm := "new"' }),
    ).toThrowError(
      /^ {2}new: E0201 at 4:8 in reducer\.go: .*\n {2}already there: E0201 at 5:8 in reducer\.go: /m,
    );
  });

  // What a message quotes of another definition is no part of which error it is.
  const HINTED = `type State = Loading | Idle
fn z() -> Bool = Loadng == Loadng
tile App = text(z().show)
${APP_A}`;
  const MATCHED = `type State = Loading | Idle
slot s : State = Idle
tile App = text(match s with | Loading -> "a")
${APP_A}`;

  it.each<[string, string, string, string, string]>([
    ["starts to suggest a name", HINTED, "type.State", "Ready | Idle", "E0116"],
    [
      "suggests a name no more",
      HINTED.replace("Loading", "Ready"),
      "type.State",
      "Loading | Idle",
      "E0116",
    ],
    ["lists one more arm", MATCHED, "type.State", "Loading | Idle | Done", "E0227"],
  ])("leaves an error whose message %s", (_, source, qname, body, code) => {
    const file = seed(source);
    const { remaining } = replaceDef(file, qname, body);
    expect(new Set(remaining.map((e) => e.error.code))).toEqual(new Set([code]));
  });

  it("is refused for another error of the whole definition, which has the place of the one it ends", () => {
    const file = seed(`slot n : Int = 0
tile App = text(n.show)
app A
    caps = [first.missing]
    routes = {"/" -> App, "/404" -> App}
    init = []`);
    expect(() =>
      editDef(file, "app.A", { find: "first.missing", replace: "second.missing" }),
    ).toThrowError(/^ {2}new: E0302 at .* in app\.A: .*second\.missing/m);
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
