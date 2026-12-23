import { writeFileSync } from "node:fs";
import {
  addDef,
  editDef,
  load,
  patchApplyFile,
  patchRevert,
  readOpLog,
  removeDef,
  renameDef,
} from "@kumikijs/cli";
import { check } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { APP_A, read, seed } from "./helpers/files.ts";

const errorsIn = (file: string): string[] => check(load(file).program).map((d) => d.code);

/** A reducer that calls the builtin `random`, and an app; `defs` go first, on lines of their own. */
const rolls = (defs = "", call = "random()"): string => `${defs}slot roll : Float = 0.0
reducer go on=ui.click(Go) do= roll := ${call}
tile Go = button(text="go")
tile App = column(Go, text(roll.show))
${APP_A}`;

const DICE = "fn dice() -> Float = 0.5\n";

const captured = (verb: string, at: string): string =>
  `${verb} rejected: reducer.go names random at ${at}, where it reads the builtin random and would read fn.random instead`;

describe("an edit that would change which function an existing call runs", () => {
  it.each([
    {
      name: "random",
      body: "() -> Float = 0.5",
      source: rolls(),
      names: "reducer.go names random at 2:40",
    },
    {
      name: "fmt",
      body: '(s: Text, n: Float) -> Text = "x"',
      source: `slot n : Float = 1.0\ntile App = column(text(fmt("{0}", n)))\n${APP_A}`,
      names: "tile.App names fmt at 2:24",
    },
    {
      name: "prefers-dark",
      body: "() -> Bool = true",
      source: `slot d : Bool = prefers-dark()\ntile App = text(d.show)\n${APP_A}`,
      names: "slot.d names prefers-dark at 1:17",
    },
    {
      name: "run-reducer",
      body: "(n: Int) -> {slots: {n: Int}} = {slots: {n: n}}",
      source: `slot n : Int = 0
reducer bump on=ui.click(App) do= n := n + 1
tile App = button(text=n.show)
test grows =
    property-test
        for-all   = {k: Int where between(0, 5)}
        given     = {slots: {n: k}, event: {type: ui.click, target: App}}
        invariant = run-reducer(bump).slots.n > 0
${APP_A}`,
      names: "test.grows names run-reducer at 8:21",
    },
  ])("add fn $name is refused, naming the builtin, and writes nothing", ({
    name,
    body,
    source,
    names,
  }) => {
    const file = seed(source);
    expect(errorsIn(file)).toEqual([]);
    expect(() => addDef(file, "fn", name, body)).toThrowError(
      `add rejected: ${names}, where it reads the builtin ${name} and would read fn.${name} instead`,
    );
    expect(read(file)).toBe(source);
    expect(readOpLog(file)).toEqual([]);
  });

  it("rename to a builtin's name names the builtin", () => {
    const file = seed(rolls(DICE));
    expect(() => renameDef(file, "fn.dice", "random")).toThrowError(
      "Cannot rename fn.dice to random: reducer.go names random at 3:40, where it reads the builtin random and would read fn.random instead",
    );
    expect(read(file)).toBe(rolls(DICE));
  });

  it("edit that respells the definition's own name is refused", () => {
    const file = seed(rolls(DICE));
    expect(() => editDef(file, "fn.dice", { find: "fn dice", replace: "fn random" })).toThrowError(
      captured("edit", "3:40"),
    );
    expect(read(file)).toBe(rolls(DICE));
  });

  it("patch apply rolls the whole patch back", () => {
    const source = rolls();
    const file = seed(source);
    const ops = `${file}.ops`;
    const add = (layer: string, name: string, body: string): string =>
      JSON.stringify({ op: "add", layer, name, body });
    writeFileSync(
      ops,
      `${add("slot", "x", "Int = 0")}\n${add("fn", "random", "() -> Float = 0.5")}\n`,
    );
    expect(() => patchApplyFile(file, ops)).toThrowError(captured("add", "2:40"));
    expect(read(file)).toBe(source);
  });

  it("patch revert does not bring back a fn whose name is now called as the builtin", () => {
    const file = seed(rolls("fn random() -> Float = 0.5\n", "1.0"));
    const { opId } = removeDef(file, "fn.random", false);
    editDef(file, "reducer.go", { find: "1.0", replace: "random()" });
    const source = read(file);
    expect(() => patchRevert(file, opId)).toThrowError(captured("add", "2:40"));
    expect(read(file)).toBe(source);
  });

  it("add of a theme is refused where the app reads a slot under its name", () => {
    const source = `theme Dark = {colors: {bg: "#000"}}
slot mode : Text = "Dark"
tile App = text("a")
${APP_A}    theme  = mode
`;
    const file = seed(source);
    expect(errorsIn(file)).toEqual([]);
    expect(() => addDef(file, "theme", "mode", '{colors: {bg: "#fff"}}')).toThrowError(
      "add rejected: app.A names mode at 8:14, where it reads slot.mode and would read theme.mode instead",
    );
    expect(read(file)).toBe(source);
  });
});

describe("an edit that changes no working call", () => {
  it.each([
    ["no call has the name", rolls("", "1.0"), "fn", "random", "() -> Float = 0.5"],
    [
      "the only call has a local's value",
      rolls("", "let random = 1.0 in random"),
      "fn",
      "random",
      "() -> Float = 0.5",
    ],
    [
      "the call was an error the fn repairs",
      rolls("", "random(2.0)"),
      "fn",
      "random",
      "(max: Float) -> Float = max",
    ],
    ["a call names nothing yet", rolls("", "dice()"), "fn", "dice", "() -> Float = 0.5"],
    [
      "a value stands where the tile belongs",
      `slot leaf : Text = "x"\ntile App = column(leaf, text(leaf))\n${APP_A}`,
      "tile",
      "leaf",
      'text("tile")',
    ],
  ])("is written when %s", (_when, source, layer, name, body) => {
    const file = seed(source);
    addDef(file, layer, name, body);
    expect(errorsIn(file)).toEqual([]);
  });

  it("renames a fn to a builtin's name no call has", () => {
    const file = seed(rolls(DICE, "dice()"));
    renameDef(file, "fn.dice", "random");
    expect(read(file)).toBe(rolls("fn random() -> Float = 0.5\n"));
  });
});
