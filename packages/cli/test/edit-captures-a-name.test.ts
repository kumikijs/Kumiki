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

  it("edit that respells a fn away from a builtin's name is refused", () => {
    const source = rolls("fn random() -> Float = 0.5\n");
    const file = seed(source);
    expect(() =>
      editDef(file, "fn.random", { find: "fn random", replace: "fn dice" }),
    ).toThrowError(
      "edit rejected: reducer.go names random at 3:40, where it reads fn.random and would read the builtin random instead",
    );
    expect(read(file)).toBe(source);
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
    expect(() => patchApplyFile(file, ops)).toThrowError(captured("patch apply", "2:40"));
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

describe("an edit that would change which type an existing name reads", () => {
  const parses = (defs = ""): string => `${defs}slot ok : Bool = Email.parse("nope").is-some
tile App = text(ok.show)
${APP_A}`;

  it.each([
    ["the qualifier of a parse", parses(), "slot.ok names Email at 1:18"],
    [
      "a declared type",
      `slot to : Email = "a@example.com"\ntile App = text(to)\n${APP_A}`,
      "slot.to names Email at 1:11",
    ],
  ])("add of a type under a standard type's name is refused at %s", (_where, source, names) => {
    const file = seed(source);
    expect(errorsIn(file)).toEqual([]);
    expect(() => addDef(file, "type", "Email", "nominal Text")).toThrowError(
      `add rejected: ${names}, where it reads the standard type Email and would read type.Email instead`,
    );
    expect(read(file)).toBe(source);
  });

  it("edit that respells a type away from a standard type's name is refused", () => {
    const source = parses("type Email = nominal Text\n");
    const file = seed(source);
    expect(errorsIn(file)).toEqual([]);
    expect(() =>
      editDef(file, "type.Email", { find: "type Email", replace: "type Mail" }),
    ).toThrowError(
      "edit rejected: slot.ok names Email at 2:18, where it reads type.Email and would read the standard type Email instead",
    );
    expect(read(file)).toBe(source);
  });

  it("rename to a standard type's name names the standard type", () => {
    const file = seed(parses("type Mail = nominal Text\n"));
    expect(() => renameDef(file, "type.Mail", "Email")).toThrowError(
      "Cannot rename type.Mail to Email: slot.ok names Email at 2:18, where it reads the standard type Email and would read type.Email instead",
    );
  });

  it("add of a type under a reserved name reports that the name is reserved", () => {
    const file = seed(`slot left : Duration = Duration.s(1)\ntile App = text("a")\n${APP_A}`);
    expect(() => addDef(file, "type", "Duration", "nominal Int")).toThrowError(
      /^add rejected: Validation failed: .*\n {2}new: E0231 at \d+:\d+ in type\.Duration: /,
    );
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
    [
      "the call is an operand of an error the fn repairs",
      rolls("", "1 + random()").replace("roll : Float = 0.0", "roll : Int = 0"),
      "fn",
      "random",
      "() -> Int = 4",
    ],
    [
      "the call is a let's value and the error is where the let is read",
      rolls("", "let r = random() in r").replace("roll : Float = 0.0", "roll : Int = 0"),
      "fn",
      "random",
      "() -> Int = 4",
    ],
    [
      "no name in the file reads the standard type",
      `tile App = text("a")\n${APP_A}`,
      "type",
      "Email",
      "nominal Text",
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
