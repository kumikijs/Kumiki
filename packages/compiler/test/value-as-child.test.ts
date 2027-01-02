import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { BUILTIN_TILES } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import {
  callOrLetAsChildMessage,
  checkSource,
  codesOf,
  pointedErrorsOf,
  valueAsChildMessage,
  valueInPlaceMessage,
} from "./helpers/diagnostics.ts";
import { withRoot } from "./helpers/programs.ts";

const program = (home: string) => `tile Card in={label: Text} = text($1.label)
tile Home = ${home}
tile lower = text("lower")
slot n : Int = 0
fn three() -> Int = 3
fn cardInput() -> {label: Text} = {label: "a"}
type Shape = Circle | Sized(Int)
slot mode : Light | Dark = Light
app R
    caps   = []
    routes = {"/" -> Home, "/404" -> Home}
    init   = []
`;

const diagnostics = (home: string) =>
  checkSource(program(home)).map((e) => `${e.code} ${e.pos.line}:${e.pos.col} ${e.message}`);

const codes = (home: string) => codesOf(program(home));

const E0128 = (home: string, value: string, builtin = "column") =>
  `E0128 2:${13 + home.indexOf(value)} ${valueAsChildMessage(builtin)}`;

const E0128CallOrLet = (home: string, value: string, builtin = "column") =>
  `E0128 2:${13 + home.indexOf(value)} ${callOrLetAsChildMessage(builtin)}`;

describe("a value written as a child", () => {
  it.each([
    ["an Int", `column(text("a"), 42)`, "42"],
    ["a Text", `column(text("a"), "s")`, `"s"`],
    ["the Unit value", `column(text("a"), ())`, "()"],
    ["a record", `column(text("a"), {label: "x"})`, "{"],
    ["a member read on a slot", `column(text("a"), n.show)`, "n.show"],
    ["a binary expression", `column(text("a"), n.show + "x")`, "n.show"],
    ["a slot, which lowered to a null child", `column(text("a"), n)`, "n)"],
    ["None", `column(text("a"), None)`, "None"],
    ["Some, applied", `column(text("a"), Some(1))`, "Some"],
    ["Ok, applied", `column(Ok(1), text("a"))`, "Ok"],
    ["a program type's tag", `column(text("a"), Circle)`, "Circle"],
    ["a program type's tag, applied", `column(text("a"), Sized(2))`, "Sized"],
    ["a standard-library union's tag, applied", `column(Text("a"))`, "Text"],
    ["a standard-library union's tag", `column(text("a"), Empty)`, "Empty"],
    ["a tag of a union written as a slot's type", "column(Light)", "Light"],
  ])("is E0128 at the value: %s", (_, home, value) => {
    expect(diagnostics(home)).toEqual([E0128(home, value)]);
  });

  it.each([
    ["a fn call", `column(text("a"), three())`, "three()"],
    ["a builtin fn's call", `column(text("a"), fmt("{0}", n))`, "fmt("],
  ])("is E0128 at the value, saying where a call is written instead: %s", (_, home, value) => {
    expect(diagnostics(home)).toEqual([E0128CallOrLet(home, value)]);
  });

  it.each([
    ["table-cell", `table-cell(n.show)`, "n.show"],
    ["list-item", `list-item(n)`, "n)"],
    ["row", `row(Err("x"))`, "Err"],
  ])("is E0128 at the value in a %s", (builtin, home, value) => {
    expect(diagnostics(home)).toEqual([E0128(home, value, builtin)]);
  });

  it.each([
    ["binding a value of the wrong type", "column(let x = 42 in Card(x))"],
    ["binding the Unit value", "column(let x = () in Card(x))"],
    ["binding a value of the right type", `column(let x = {label: "a"} in Card(x))`],
    ["with a builtin in its body", "column(let x = 42 in text(x.show))"],
  ])("is E0128 at a let %s", (_, home) => {
    expect(diagnostics(home)).toEqual([E0128CallOrLet(home, "let")]);
  });

  it("is E0128 once for a let with the tile in its binding", () => {
    const home = `column(let x = Card({label: "a"}) in x)`;
    expect(diagnostics(home)).toEqual([E0128CallOrLet(home, "let")]);
  });

  it("is reported beside a sibling that renders", () => {
    const home = `column(heading("h"), let x = () in Card(x))`;
    expect(diagnostics(home)).toEqual([E0128CallOrLet(home, "let")]);
  });

  it("is reported once per value", () => {
    const home = `column(let x = 1 in Card(x), text("a"), let y = 2 in Card(y))`;
    expect(diagnostics(home)).toEqual([
      E0128CallOrLet(home, "let x"),
      E0128CallOrLet(home, "let y"),
    ]);
  });

  it("is reported under a nested container, naming that container", () => {
    const home = "column(card(let x = 42 in Card(x)))";
    expect(diagnostics(home)).toEqual([E0128CallOrLet(home, "let", "card")]);
  });

  it("is reported in any builtin that renders its children", () => {
    const row = `row(text("a"), let x = 1 in Card({label: x.show}))`;
    expect(diagnostics(row)).toEqual([E0128CallOrLet(row, "let", "row")]);
    const card = `column(card(text("a"), 42))`;
    expect(diagnostics(card)).toEqual([E0128(card, "42", "card")]);
  });

  it("does not stop the rest of the check", () => {
    expect(codes(`column(Card(42), 7)`)).toEqual(["E0201", "E0128"]);
  });
});

describe("what renders in a child position is not reported", () => {
  it.each([
    ["a tile call", `column(text("a"), Card({label: "b"}))`],
    ["a when", `column(when(n > 0, text("a")))`],
    ["an if", `column(if n > 0 then text("a") else text("b"))`],
    ["a fn's result shown with a tile", `column(text("a"), text(three().show))`],
    ["a fn's result where a tile's input uses it", `column(Card({label: three().show}))`],
    ["a fn call that is a tile's whole input", `column(Card(cardInput()))`],
  ])("%s", (_, home) => {
    expect(codes(home)).toEqual([]);
  });
});

describe("a value where a value belongs is still a value", () => {
  it.each([
    ["the content of a text builtin", `column(text(let x = 1 in x.show))`],
    ["a user tile's input", `column(Card(let x = "a" in {label: x}))`],
    ["a named argument", `column(button(text=let x = "go" in x))`],
    ["a literal as a text builtin's content", `column(text("a"), heading(n.show))`],
  ])("accepts it as %s", (_, home) => {
    expect(codes(home)).toEqual([]);
  });
});

describe("a let as a user tile's input is compared with its in=", () => {
  it.each([
    ["a value of the wrong type", "column(Card(let x = 42 in x))", "E0201"],
    ["a field of the wrong type", "column(Card(let x = {label: 42} in x))", "E0201"],
  ])("reports %s", (_, home, code) => {
    expect(codes(home)).toEqual([code]);
  });

  it("accepts a value of the right type built from the binding", () => {
    expect(codes(`column(Card(let x = "a" in {label: x}))`)).toEqual([]);
  });
});

describe("the message", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  it.each([
    ["docs/spec/errors.md"],
    ["docs/ja/spec/errors.md"],
  ])("is the one %s documents", (file) => {
    const md = readFileSync(path.join(here, "..", "..", "..", file), "utf8");
    const section = md.slice(md.indexOf("### E0128"));
    // A double-backtick code span drops the space that pads it.
    const quoted = /^> ``(.*)``$/m.exec(section)?.[1]?.trim();
    expect(quoted?.replace("<builtin>", "column")).toBe(valueAsChildMessage("column"));
  });
});

const armProgram = (home: string) => `tile Home = ${home}
tile Header = text("h")
tile Item = text("i")
slot total : Int = 1
slot c : Bool = true
slot xs : List(Int) = [1, 2]
type Shape = Circle | Square
slot shape : Shape = Circle
slot pick : Option(Int) = None
fn greeting() -> Text = "hi"
app R
    caps   = []
    routes = {"/" -> Home, "/404" -> Home}
    init   = []
`;

// Each error with the source text it points at, to the end of its line.
const armErrors = (home: string) => pointedErrorsOf(armProgram(home));

const uncalled = (name: string, builtin: string) =>
  `\`${name}\` is a builtin tile named without its call: ${builtin} renders a positional ` +
  `argument only when it is a tile, so this one renders nothing. Call it — \`${name}()\``;

describe("a value written as an arm or a tile body", () => {
  it.each([
    ["a slot in a when", "column(when(c, total))", "total))", "a `when` arm"],
    ["a fn call in a when", "column(when(c, greeting()))", "greeting()))", "a `when` arm"],
    ["a loop variable in a when", "column(for x in xs when(c, x))", "x))", "a `when` arm"],
    [
      "a builtin call in a when",
      `column(when(c, fmt("{0}", total)))`,
      `fmt("{0}", total)))`,
      "a `when` arm",
    ],
    ["an input the tile does not declare", "column(when(c, $1))", "$1))", "a `when` arm"],
    ["a slot in an if", "column(if c then total else Header)", "total else Header)", "an `if` arm"],
    [
      "a fn call in an if",
      "column(if c then Header else greeting())",
      "greeting())",
      "an `if` arm",
    ],
    [
      "a loop variable in an if",
      "column(for x in xs if c then Header else x)",
      "x)",
      "an `if` arm",
    ],
    [
      "a slot in a match",
      "match shape with | Circle -> total | Square -> Header",
      "total | Square -> Header",
      "a `match` arm",
    ],
    [
      "a fn call in a match",
      "column(match shape with | Circle -> Header | Square -> greeting())",
      "greeting())",
      "a `match` arm",
    ],
    [
      "a loop variable in a match",
      "column(for x in xs match shape with | Circle -> x | Square -> Header)",
      "x | Square -> Header)",
      "a `match` arm",
    ],
    [
      "a match binding in a match",
      "match pick with | Some(v) -> v | None -> Header",
      "v | None -> Header",
      "a `match` arm",
    ],
    ["a slot in a for", "column(for x in xs total)", "total)", "a `for` arm"],
    ["a fn call in a for", "column(for x in xs greeting())", "greeting())", "a `for` arm"],
    ["a loop variable in a for", "column(for x in xs x)", "x)", "a `for` arm"],
    ["a slot as a tile body", "total", "total", "a tile's body"],
    ["a fn call as a tile body", "greeting()", "greeting()", "a tile's body"],
    [
      "a constructor in a when",
      `column(when(c, None), text("end"))`,
      `None), text("end"))`,
      "a `when` arm",
    ],
    [
      "an applied constructor in an if",
      "column(if c then Header else Some(1))",
      "Some(1))",
      "an `if` arm",
    ],
    ["a program type's tag in a for", "column(for x in xs Circle)", "Circle)", "a `for` arm"],
    [
      "an applied constructor in a match",
      "match shape with | Circle -> Some(1) | Square -> Header",
      "Some(1) | Square -> Header",
      "a `match` arm",
    ],
    ["a constructor as a tile body", "None", "None", "a tile's body"],
  ])("is E0128 at the value: %s", (_, home, text, place) => {
    expect(armErrors(home)).toEqual([{ code: "E0128", message: valueInPlaceMessage(place), text }]);
  });

  it.each([
    ["a slot", "total"],
    ["a constructor", "None"],
  ])("is E0128 at %s written as a tile-test's expect", (_, value) => {
    const src = `${armProgram("Header")}test t = tile-test Header given={slots:{}} expect=${value}\n`;
    expect(pointedErrorsOf(src)).toEqual([
      { code: "E0128", message: valueInPlaceMessage("a tile-test's `expect`"), text: value },
    ]);
  });

  it("checks nothing written on the value", () => {
    const home = `column(when(c, greeting(nope)), if c then Header else total {id: nope})`;
    expect(armErrors(home)).toEqual([
      {
        code: "E0128",
        message: valueInPlaceMessage("a `when` arm"),
        text: "greeting(nope)), if c then Header else total {id: nope})",
      },
      { code: "E0128", message: valueInPlaceMessage("an `if` arm"), text: "total {id: nope})" },
    ]);
  });

  it("checks nothing written on a constructor", () => {
    const home = "column(Some(nope) {id: nope}, when(c, Some(nope)))";
    expect(armErrors(home)).toEqual([
      {
        code: "E0128",
        message: valueAsChildMessage("column"),
        text: "Some(nope) {id: nope}, when(c, Some(nope)))",
      },
      { code: "E0128", message: valueInPlaceMessage("a `when` arm"), text: "Some(nope)))" },
    ]);
  });
});

describe("a name that is neither a tile nor a value", () => {
  it.each([
    ["a misspelt tile in a when", "column(when(c, Hedaer))", "Hedaer", "Hedaer))", "Header"],
    ["a lower-cased name in a when", "column(when(c, totl))", "totl", "totl))"],
    ["a call in a when", "column(when(c, greting()))", "greting", "greting()))"],
    ["a tile body", "Hedaer", "Hedaer", "Hedaer", "Header"],
    ["a lower-cased name in a container", 'column(text("a"), totl)', "totl", "totl)"],
    ["a capitalised call in a container", 'column(text("a"), Sizd(2))', "Sizd", "Sizd(2))"],
    ["a call in a container", "column(greting())", "greting", "greting())"],
    [
      "a call with a named argument",
      "column(wdget(size=1), Header)",
      "wdget",
      "wdget(size=1), Header)",
    ],
    ["a call with props", "column(wdget() {size: 1})", "wdget", "wdget() {size: 1})"],
    ["a name with props alone", "column(wdget {size: 1})", "wdget", "wdget {size: 1})"],
  ])("is E0105 at the name: %s", (_, home, name, text, near?: string) => {
    const hint = near === undefined ? "" : ` — did you mean "${near}"?`;
    expect(armErrors(home)).toEqual([
      { code: "E0105", message: `Reference to undefined tile "${name}"${hint}`, text },
    ]);
  });

  it("is a value where its call is part of an expression", () => {
    expect(armErrors("column(greting().show)")).toEqual([
      { code: "E0128", message: valueAsChildMessage("column"), text: "greting().show)" },
    ]);
  });
});

describe("a name read after the scope that declared it ended", () => {
  // The name is a value whose scope is over: E0103 says so, where E0105 would offer a tile.
  it.each([
    ["in a container", `column(for item in xs text("a"), item)`, "for-expr", "item)"],
    ["in an arm", `column(for item in xs text("a"), when(c, item))`, "for-expr", "item))"],
    [
      "in a sibling match arm",
      "match pick with | Some(v) -> Header | None -> v",
      "match-expr",
      "v",
    ],
  ])("is E0103 with the scope that ended: %s", (_, home, scope, text) => {
    const errors = checkSource(armProgram(home));
    expect(errors.map((e) => [e.code, e.endedScope])).toEqual([["E0103", scope]]);
    expect(armErrors(home).map((e) => e.text)).toEqual([text]);
  });

  // No value in scope has the name, so an arm reads it as the builtin, as it reads its call.
  it.each([
    [
      "after a sibling for in a when",
      'column(for spinner in xs text("a"), when(c, spinner))',
      'column(for spinner in xs text("a"), when(c, spinner()))',
    ],
    [
      "after a sibling for in an if",
      'column(for divider in xs text("a"), if c then divider else Header)',
      'column(for divider in xs text("a"), if c then divider() else Header)',
    ],
    [
      "in a sibling match arm",
      "match pick with | Some(spinner) -> Header | None -> spinner",
      "match pick with | Some(spinner) -> Header | None -> spinner()",
    ],
    [
      "before a later for",
      'column(when(c, spinner), for spinner in xs text("a"))',
      'column(when(c, spinner()), for spinner in xs text("a"))',
    ],
  ])("is the builtin when it names one, in an arm: %s", (_, bare, called) => {
    expect([armErrors(bare), armErrors(called)]).toEqual([[], []]);
  });

  // No value in scope has the name, so it is the variant's constructor, in a container as in an arm.
  // The loop's name is E0130 whatever reads it.
  it.each([
    [
      "after the loop, in a container",
      `column(for Circle in xs text("a"), Circle)`,
      "Circle)",
      valueAsChildMessage("column"),
    ],
    [
      "after the loop, in an arm",
      `column(for Circle in xs text("a"), when(c, Circle))`,
      "Circle))",
      valueInPlaceMessage("a `when` arm"),
    ],
    [
      "before the loop, in an arm",
      `column(when(c, Circle), for Circle in xs text("a"))`,
      `Circle), for Circle in xs text("a"))`,
      valueInPlaceMessage("a `when` arm"),
    ],
  ])("is the constructor when a variant tag has the name: %s", (_, home, text, message) => {
    expect(armErrors(home).filter((e) => e.code !== "E0130")).toEqual([
      { code: "E0128", message, text },
    ]);
  });
});

describe("a tile's name written where a tile belongs", () => {
  const LEAF = `tile leaf = text("leaf")\ntile Leaf = text("Leaf")\n`;
  const NEEDS = `tile needs in=Int = text($1.show)\ntile Needs in=Int = text($1.show)\n`;
  // Each error with its position and message; `extra` follows the app, so `home` stays on line 1.
  const found = (home: string, extra: string) =>
    checkSource(`${armProgram(home)}${extra}`).map(
      (e) => `${e.code} ${e.pos.line}:${e.pos.col} ${e.message}`,
    );
  const at = (home: string, text: string) => `1:${13 + home.indexOf(text)}`;
  const calledWithNothing = (name: string) => `Tile "${name}" expects 1 argument(s) but got 0`;
  const E0127_LEAF = `"leaf" is a fn, and a fn is not a value — write the call: leaf()`;

  const LOADING = "type Phase = Loading | Done\ntile Loading = spinner()\n";

  it.each([
    ["with no other definition of the name", "column(leaf)", LEAF],
    ["beside a slot of the same name", "column(leaf)", `${LEAF}slot leaf : Text = "s"\n`],
    ["under a loop variable of the same name", "column(for leaf in xs column(leaf))", LEAF],
  ])("is the tile %s", (_, home, extra) => {
    expect(found(home, extra)).toEqual([]);
  });

  it("is the tile where a variant tag has the name too, in a container and in an arm", () => {
    expect(found("column(Loading, when(c, Loading))", LOADING)).toEqual([]);
  });

  it("is the tile called where a variant tag has the name too", () => {
    const home = "column(Loading(1))";
    expect(found(home, LOADING)).toEqual([
      `E0213 ${at(home, "Loading(")} Tile "Loading" expects 0 argument(s) but got 1`,
    ]);
  });

  // Every builtin's name but the two the tile and its column are written with.
  const BUILTIN_NAMED = [...BUILTIN_TILES].filter((n) => n !== "column" && n !== "text");

  it.each(
    BUILTIN_NAMED,
  )("is the program's tile %s written alone in a container, with none of the builtin's checks", (name) => {
    const src = withRoot(name, `tile ${name} = text("mine")`);
    expect([checkSource(src), checkSource(src, { strictA11y: true })]).toEqual([[], []]);
  });

  it("is the tile beside a fn of the same name, which a value position still reads", () => {
    const home = "column(leaf, text(leaf))";
    expect(found(home, `${LEAF}fn leaf() -> Text = "f"\n`)).toEqual([
      `E0127 ${at(home, "leaf))")} ${E0127_LEAF}`,
    ]);
  });

  it.each([
    ["with no other definition of the name", "column(leaf(), Leaf())", LEAF],
    ["beside a slot of the same name", "column(leaf())", `${LEAF}slot leaf : Text = "s"\n`],
    [
      "beside a fn of the same name, which a value position still calls",
      "column(leaf(), text(leaf()))",
      `${LEAF}fn leaf() -> Text = "f"\n`,
    ],
    ["under a loop variable of the same name", "column(for leaf in xs column(leaf()))", LEAF],
    ["given its input, as its capitalised twin is", "column(needs(total), Needs(total))", NEEDS],
    ["given a loop variable as its input", "column(for x in xs column(needs(x)))", NEEDS],
  ])("is the tile called %s", (_, home, extra) => {
    expect(found(home, extra)).toEqual([]);
  });

  it.each([
    ["needs", "()", "1", "0", NEEDS],
    ["needs", "(1, 2)", "1", "2", NEEDS],
    ["leaf", "(1)", "0", "1", LEAF],
  ])("is E0213 called %s%s, as its capitalised twin is", (lower, args, wants, got, extra) => {
    const upper = lower[0]?.toUpperCase() + lower.slice(1);
    const home = `column(${lower}${args}, ${upper}${args})`;
    const arity = (name: string) => `Tile "${name}" expects ${wants} argument(s) but got ${got}`;
    expect(found(home, extra)).toEqual([
      `E0213 ${at(home, `${lower}(`)} ${arity(lower)}`,
      `E0213 ${at(home, `${upper}(`)} ${arity(upper)}`,
    ]);
  });

  it.each([
    ["a value of the wrong type", `"a"`],
    ["an undefined name", "nope"],
  ])("checks its input, %s, as its capitalised twin's", (_, input) => {
    const messages = (home: string) => checkSource(armProgram(home) + NEEDS).map((e) => e.message);
    const twin = messages(`column(Needs(${input}))`);
    expect(twin).not.toEqual([]);
    expect(messages(`column(needs(${input}))`)).toEqual(twin);
  });

  it.each([
    ["alone", "column(needs, Needs)", NEEDS],
    ["beside a slot of the same name", "column(needs, Needs)", `${NEEDS}slot needs : Int = 0\n`],
  ])("is E0213 for a tile that declares `in=`, as its capitalised twin is: %s", (_, home, extra) => {
    expect(found(home, extra)).toEqual([
      `E0213 ${at(home, "needs,")} ${calledWithNothing("needs")}`,
      `E0213 ${at(home, "Needs)")} ${calledWithNothing("Needs")}`,
    ]);
  });

  it("is E0213 under a loop variable of the same name, which the child does not read", () => {
    const home = "column(for needs in xs column(needs))";
    expect(found(home, NEEDS)).toEqual([
      `E0213 ${at(home, "needs))")} ${calledWithNothing("needs")}`,
    ]);
  });

  it.each([
    ["button", `column(button(leaf, text="go"))`, `column(button(Leaf, text="go"))`, "`text=`"],
    [
      "progress",
      "column(progress(leaf, value=1))",
      "column(progress(Leaf, value=1))",
      "`value=` or `max=`",
    ],
  ])("is E0129 under %s, which renders no positional argument, as its capitalised twin is", (name, lower, upper, shown) => {
    const said =
      `${name} renders no positional argument, so this one is never rendered. ` +
      `Write it as ${shown}, or show it beside the ${name}`;
    expect(found(lower, LEAF)).toEqual([`E0129 ${at(lower, "leaf,")} ${said}`]);
    expect(found(upper, LEAF)).toEqual([`E0129 ${at(upper, "Leaf,")} ${said}`]);
  });

  it("is a value when only a slot has the name", () => {
    const src = `${armProgram("column(big)")}slot big : Int = 1\n`;
    expect(pointedErrorsOf(src)).toEqual([
      { code: "E0128", message: valueAsChildMessage("column"), text: "big)" },
    ]);
  });
});

describe("a builtin tile named without its call", () => {
  it.each([
    ["in a column", "column(divider)", "divider", "column", "divider)"],
    ["beside a sibling in a row", `row(text("a"), spinner)`, "spinner", "row", "spinner)"],
  ])("is E0128 naming the call: %s", (_, home, name, builtin, text) => {
    expect(armErrors(home)).toEqual([{ code: "E0128", message: uncalled(name, builtin), text }]);
  });

  it("is E0129 under a builtin that renders no positional argument, where a call renders nothing either", () => {
    expect(armErrors(`column(button(text="x", divider))`)).toEqual([
      {
        code: "E0129",
        message:
          "button renders no positional argument, so this one is never rendered. " +
          "Write it as `text=`, or show it beside the button",
        text: "divider))",
      },
    ]);
  });

  it("is the value a loop variable of that name holds", () => {
    expect(armErrors("column(for spinner in xs row(spinner))")).toEqual([
      { code: "E0128", message: valueAsChildMessage("row"), text: "spinner))" },
    ]);
  });

  it("is a call of it in an arm, which reads a name as a tile call", () => {
    expect(armErrors("column(when(c, divider), if c then spinner else Header)")).toEqual([]);
  });

  it.each([
    ...BUILTIN_TILES,
  ])("is a call of it in an arm when nothing else has its name: %s", (name) => {
    expect(codesOf(armProgram(`column(when(c, ${name}))`))).toEqual(
      codesOf(armProgram(`column(when(c, ${name}()))`)),
    );
  });
});

describe("a builtin's name that a value in scope has too", () => {
  it.each([
    [
      "a loop variable in a when",
      "column(for spinner in xs when(c, spinner))",
      "spinner))",
      "a `when` arm",
    ],
    [
      "a loop variable in an if",
      "column(for spinner in xs if c then spinner else Header)",
      "spinner else Header)",
      "an `if` arm",
    ],
    ["a loop variable in a for", "column(for divider in xs divider)", "divider)", "a `for` arm"],
    [
      "a loop variable in a match",
      "column(for spinner in xs match shape with | Circle -> spinner | Square -> Header)",
      "spinner | Square -> Header)",
      "a `match` arm",
    ],
    [
      "a match binding in a match",
      "match pick with | Some(spinner) -> spinner | None -> Header",
      "spinner | None -> Header",
      "a `match` arm",
    ],
  ])("is that value in an arm, as in a container: %s", (_, home, text, place) => {
    expect(armErrors(home)).toEqual([{ code: "E0128", message: valueInPlaceMessage(place), text }]);
  });

  it.each([
    ["a tile's body", "divider", ""],
    [
      "a tile-test's `expect`",
      "Header",
      "test t = tile-test Header given={slots:{}} expect=divider\n",
    ],
  ])("is the slot as %s", (place, home, test) => {
    const src = `${armProgram(home)}slot divider : Int = 1\n${test}`;
    expect(pointedErrorsOf(src)).toEqual([
      { code: "E0128", message: valueInPlaceMessage(place), text: "divider" },
    ]);
  });

  it.each([
    ["a `when` arm", "column(when(c, divider))", "divider))"],
    ["a tile's body", "divider", "divider"],
  ])("is the fn as %s", (place, home, text) => {
    const src = `${armProgram(home)}fn divider() -> Text = "d"\n`;
    expect(pointedErrorsOf(src)).toEqual([
      { code: "E0128", message: valueInPlaceMessage(place), text },
    ]);
  });

  it.each([
    "column(when(c, divider()))",
    "divider()",
  ])("is the builtin beside a fn of its name when it is called: %s", (home) => {
    expect(pointedErrorsOf(`${armProgram(home)}fn divider() -> Text = "d"\n`)).toEqual([]);
  });

  it.each([
    ["its call", "column(for spinner in xs when(c, spinner()))"],
    ["a prop block", `column(for divider in xs divider {id: "d"})`],
  ])("is the builtin when it is written with %s", (_, home) => {
    expect(armErrors(home)).toEqual([]);
  });
});

describe("a variant tag where only a tile can be named", () => {
  it.each([
    [
      "a tile-test's target",
      "test t = tile-test None given={slots:{}} expect=Header",
      "None given={slots:{}} expect=Header",
    ],
    [
      "a test event's target",
      "test t = reducer-test go given={slots:{}, event: {type: ui.click, target: None}} expect={slots:{}}",
      "None}} expect={slots:{}}",
    ],
  ])("is E0105, naming no tile: %s", (_, test, text) => {
    const extra = `reducer go on=ui.click(Header) do= c := false\n${test}\n`;
    expect(pointedErrorsOf(`${armProgram("Header")}${extra}`)).toEqual([
      { code: "E0105", message: `Reference to undefined tile "None"`, text },
    ]);
  });
});
