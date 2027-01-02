import { describe, expect, it } from "vitest";
import { BUILTIN_TILES, INPUT_ELEMENTS, TILE_FAMILY } from "../src/builtins.ts";
import { checkSource, pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const source = (home: string, tiles = "") =>
  withApp(`type Pick = {label: Text, value: Text}
type Opts = List(Pick)
type Css  = {color: Text}
type Size = S | L
slot fruit   : Text = "apple"
slot n       : Int  = 0
slot flag    : Bool = true
slot size    : Size = S
slot names   : List(Text) = ["a", "b"]
slot opts    : List(Pick) = [{label: "Ay", value: "a"}]
slot aliased : Opts = [{label: "Ay", value: "a"}]
slot picks   : Set(Pick) = {}
slot wide    : List({label: Text, value: Text, hint: Text}) = [{label: "Ay", value: "a", hint: "h"}]
slot css     : Map(Text, Text) = {"color": "red"}
slot lens    : Map(Text, Int)  = {"margin-top": 4}
slot keyed   : Map(Int, Text)  = {1: "red"}
slot flags   : Map(Text, Bool) = {"color": true}
slot look    : {color: Text}   = {color: "red"}
slot styled  : Css             = {color: "red"}
slot lit     : {color: Text, width: Bool} = {color: "red", width: true}
fn sizes() -> List({label: Text, value: Size}) = [{label: "Small", value: S}, {label: "Large", value: L}]
reducer close on=ui.click(_) do= n := n + 1
tile Card = box(text("c"))
${tiles}
tile App = ${home}`);

const diagnostics = (home: string, tiles?: string) => checkSource(source(home, tiles));

/** The E0201s of `home`, each `[message, the text of `home` from where it points]`. */
const E0201s = (home: string, tiles?: string) =>
  pointedErrorsOf(source(home, tiles)).map((e) => [`${e.code} ${e.message}`, e.text]);

/** `home` from `needle` on: what a diagnostic reported at `needle` points at. */
function from(home: string, needle: string): string {
  const at = home.indexOf(needle);
  if (at < 0) throw new Error(`${needle} does not occur in ${home}`);
  return home.slice(at);
}

type PropType =
  | "Bool"
  | "Text"
  | "Word"
  | "Float"
  | "Options"
  | "Element"
  | "TextMap"
  | "KeyedTexts";

const INPUTS = [
  "button",
  "input",
  "textarea",
  "check",
  "radio",
  "select",
  "slider",
  "switch",
  "editable",
];

const CONTAINERS = [
  "page",
  "region",
  "row",
  "column",
  "stack",
  "grid",
  "box",
  "card",
  "panel",
  "scroll",
];

/** What a value at a user tile's call site is: held to the type its root's kind has, or `$el`'s data. */
type AtCallSite = "held" | "data";

// Transcribed from the tables of props in docs/spec/stdlib, and the props held at a call site.
const SPEC: [props: string[], type: PropType, tiles: string[], atCallSite: AtCallSite][] = [
  [["disabled"], "Bool", INPUTS, "held"],
  [["auto-focus"], "Bool", [...INPUTS, "link", "details", "video"], "held"],
  [["readonly"], "Bool", INPUTS.filter((t) => t !== "button" && t !== "select"), "held"],
  [["required"], "Bool", ["input", "textarea", "check", "radio", "select", "switch"], "held"],
  [["placeholder"], "Text", ["input", "textarea", "select"], "data"],
  [
    ["auto-complete"],
    "Text",
    ["input", "textarea", "check", "radio", "select", "slider", "switch"],
    "held",
  ],
  [["loading"], "Bool", ["button"], "held"],
  [["loading"], "Word", ["image"], "held"],
  [["direction"], "Word", ["scroll"], "held"],
  [["orientation"], "Word", ["divider"], "held"],
  [["align"], "Word", ["overlay"], "held"],
  [["kind"], "Word", ["skeleton"], "held"],
  [["kind"], "Word", ["toast"], "data"],
  [["side"], "Word", ["drawer"], "data"],
  [["placement"], "Word", ["tooltip", "popover"], "data"],
  [["multiple"], "Bool", ["input"], "data"],
  [["value"], "Bool", ["check", "switch"], "data"],
  [["selected"], "Bool", ["radio"], "data"],
  [["options"], "Options", ["select"], "data"],
  [["value", "min", "max", "step"], "Float", ["slider"], "data"],
  [["auto-complete"], "Text", ["form"], "held"],
  [["novalidate"], "Bool", ["form"], "held"],
  [["level"], "Float", ["heading"], "held"],
  [["as"], "Element", CONTAINERS, "held"],
  [["external"], "Bool", ["link"], "held"],
  [["params", "prefetch-args"], "TextMap", ["link"], "data"],
  [["query"], "KeyedTexts", ["link"], "data"],
  [["controls", "autoplay"], "Bool", ["video"], "data"],
  [["ordered"], "Bool", ["list"], "data"],
  [["open"], "Bool", ["modal", "drawer", "popover", "details"], "data"],
  [["value", "max"], "Float", ["progress"], "data"],
  [["alt"], "Text", ["image"], "held"],
];

/** `multiple` is allowed on a file input only (E0206), and `required` is read of a radio in a group (W0226). */
const BASE_ARGS: Record<string, string[]> = { input: [`type="file"`], radio: [`group="g"`] };

const named = (tile: string, prop: string, value: string) =>
  `${tile}(${[...(BASE_ARGS[tile] ?? []), `${prop}=${value}`].join(", ")})`;

const block = (tile: string, prop: string, value: string) =>
  `${tile}(${(BASE_ARGS[tile] ?? []).join(", ")}) {${prop}: ${value}}`;

/** A value of another type, and the E0201 it draws. */
const WRONG: Record<PropType, [value: string, message: string]> = {
  Bool: [`"true"`, "E0201 Expected Bool but got Text"],
  Text: ["true", "E0201 Expected Text but got Bool"],
  Word: ["true", "E0201 Expected Text but got Bool"],
  Float: [`"2"`, "E0201 Expected Float but got Text"],
  Options: [`"a"`, "E0201 Expected List({label: Text, value}) but got Text"],
  Element: ["true", "E0201 Expected Text but got Bool"],
  TextMap: [`"a"`, "E0201 Expected Map(Text, Text) but got Text"],
  KeyedTexts: [`"a"`, "E0201 Expected Map(Text, Text or List(Text)) but got Text"],
};

/** Values of the type: an `Int` is one of a `Float`. */
const RIGHT: Record<PropType, string[]> = {
  Bool: ["true", "n > 3"],
  Text: [`"x"`, "fruit"],
  Word: ["fruit"],
  Float: ["2", "2.5", "n"],
  Options: [`[{label: "A", value: "a"}]`, "opts"],
  Element: [`"nav"`, "fruit"],
  TextMap: [`{"id": "7"}`, "{}", `{"id": fruit}`],
  KeyedTexts: [`{"id": "7"}`, "{}", `{"id": ["7", fruit]}`, `{"id": [], "q": fruit}`],
};

const cases = SPEC.flatMap(([props, type, tiles, atCallSite]) =>
  tiles.flatMap((tile) => props.map((prop) => ({ tile, prop, type, atCallSite }))),
);

const casesAt = (where: AtCallSite) => cases.filter((c) => c.atCallSite === where);

/** A user tile `Own` whose root renders `tile`. */
const over = (tile: string) => `tile Own = ${tile}(${(BASE_ARGS[tile] ?? []).join(", ")})`;

describe.each(cases)("$tile $prop ($type)", ({ tile, prop, type }) => {
  const [value, message] = WRONG[type];

  it("is E0201 at a value of another type, as a named argument", () => {
    expect(E0201s(named(tile, prop, value))).toEqual([[message, `${value})`]]);
  });

  it("is E0201 at a value of another type, in the {…} block", () => {
    expect(E0201s(block(tile, prop, value))).toEqual([[message, `${value}}`]]);
  });

  it.each(RIGHT[type])("takes %s in either spelling", (good) => {
    expect(diagnostics(named(tile, prop, good))).toEqual([]);
    expect(diagnostics(block(tile, prop, good))).toEqual([]);
  });
});

describe("a prop written on a user tile", () => {
  it.each(casesAt("held"))("$prop is held to $type over $tile", ({ tile, prop, type }) => {
    const [value, message] = WRONG[type];
    expect(E0201s(`Own(${prop}=${value})`, over(tile))).toEqual([[message, `${value})`]]);
    expect(E0201s(`Own {${prop}: ${value}}`, over(tile))).toEqual([[message, `${value}}`]]);
    expect(diagnostics(`Own {${prop}: ${RIGHT[type][0]}}`, over(tile))).toEqual([]);
  });

  it.each(casesAt("data"))("$prop is a reducer's data over $tile", ({ tile, prop, type }) => {
    const [value] = WRONG[type];
    expect(diagnostics(`Own(${prop}=${value})`, over(tile))).toEqual([]);
    expect(diagnostics(`Own {${prop}: ${value}}`, over(tile))).toEqual([]);
  });
});

describe("a prop written on a user tile is held to what the tile's root renders", () => {
  it.each<[string, string, string]>([
    ["a tile it calls at its root", "Own", `tile Btn = button(text="Go")\ntile Own = Btn`],
    ["a tile it names with a bare name", "Own", `tile btn = button(text="Go")\ntile Own = btn()`],
    ["a when", "Own", `tile Own = when(flag, button(text="Go"))`],
    ["a for", "Own", `tile Own = for x in names button(text=x)`],
    ["one arm of an if", "Own", `tile Own = if flag then text("off") else button(text="Go")`],
    [
      "one arm of a match",
      "Own",
      `tile Own = match size with | S -> text("s") | L -> button(text="Go")`,
    ],
    ["a tile with an input", `Own("x")`, `tile Own in=Text = button(text=$1)`],
    [
      "the error-boundary fallback of a tile it calls",
      "Own",
      `tile Retry = button(text="Retry")
tile Inner error-boundary=Retry = text(fruit)
tile Own = Inner`,
    ],
    [
      "a fallback of that fallback",
      "Own",
      `tile Last = button(text="Last")
tile Retry error-boundary=Last = text("retry")
tile Inner error-boundary=Retry = text(fruit)
tile Own = Inner`,
    ],
  ])("through %s", (_what, call, tiles) => {
    expect(E0201s(`column(${call} {disabled: "true"})`, tiles)).toEqual([
      ["E0201 Expected Bool but got Text", `"true"})`],
    ]);
    expect(diagnostics(`column(${call} {disabled: flag})`, tiles)).toEqual([]);
  });

  it("leaves a kind under the root out", () => {
    const tiles = `tile Own = box(button(text="Go"))`;
    expect(diagnostics(`Own {disabled: "true"}`, tiles)).toEqual([]);
  });

  it("is reported once where several kinds of the root take it", () => {
    const tiles = `tile Own = if flag then check() else slider()`;
    expect(E0201s(`Own {disabled: "true"}`, tiles)).toEqual([
      ["E0201 Expected Bool but got Text", `"true"}`],
    ]);
  });

  it("leaves the tile's own error-boundary fallback out", () => {
    const tiles = `tile Retry = button(text="Retry")\ntile Own error-boundary=Retry = text(fruit)`;
    expect(diagnostics(`Own {disabled: "true"}`, tiles)).toEqual([]);
  });

  describe("of a name two kinds of the root type apart", () => {
    const tiles = `tile Own = if flag then button(text="Go") else image(src=fruit, alt="a cat")`;

    it.each([`"lazy"`, "true"])("takes %s, which one of them reads", (value) => {
      expect(diagnostics(`Own {loading: ${value}}`, tiles)).toEqual([]);
    });

    it("reports a value neither reads once", () => {
      expect(E0201s(`Own {loading: 7}`, tiles)).toEqual([
        ["E0201 Expected Bool but got Int", "7}"],
      ]);
    });
  });
});

describe("the input elements", () => {
  // The two form containers share the input family's runtime module, but neither takes
  // the input elements' common props: `form`'s are its own rows above, and `fieldset` types none.
  const FORM_CONTAINERS = ["form", "fieldset"];

  it("are the ones the table lists", () => {
    expect([...INPUT_ELEMENTS].sort()).toEqual([...INPUTS].sort());
  });

  it.each(INPUT_ELEMENTS)("%s is a builtin tile of the input family", (tile) => {
    expect(BUILTIN_TILES.has(tile)).toBe(true);
    expect(TILE_FAMILY[tile]).toBe("input");
  });

  it("are every builtin of the input family but the form containers", () => {
    const family = [...BUILTIN_TILES].filter((tile) => TILE_FAMILY[tile] === "input");
    expect(family.filter((tile) => !FORM_CONTAINERS.includes(tile)).sort()).toEqual(
      [...INPUT_ELEMENTS].sort(),
    );
  });
});

describe("a typed prop written as an if, match or let", () => {
  it("is E0201 at the branch of another type", () => {
    const home = `button(disabled=if flag then true else "b")`;
    expect(E0201s(home)).toEqual([["E0201 Expected Bool but got Text", `"b")`]]);
  });
});

describe("select options", () => {
  const OPTION = "E0201 Expected {label: Text, value}";
  const OPTIONS = "E0201 Expected List({label: Text, value})";

  it.each([
    [
      "each Text entry of a literal",
      `select(bind=fruit, options=["apple", "pear"])`,
      [`"apple"`, `"pear"`],
    ],
    [
      "the one entry that is no record",
      `select(options=[{label: "A", value: "a"}, "pear"])`,
      [`"pear"`],
    ],
    [
      "an entry branch that is no record",
      `select(options=[if flag then {label: "A", value: "a"} else "b"])`,
      [`"b"`],
    ],
    [
      "a literal branch's Text entry",
      `select(options=if flag then [{label: "A", value: "a"}] else ["x"])`,
      [`"x"`],
    ],
  ])("is E0201 at %s", (_, home, values) => {
    expect(E0201s(home)).toEqual(values.map((v) => [`${OPTION} but got Text`, from(home, v)]));
  });

  it.each([
    ["no value, which would write nothing when chosen", `{label: "A"}`, "{label: Text}"],
    ["no label, which would show nothing", `{value: "a"}`, "{value: Text}"],
    [
      "a label that is no Text",
      `{label: Some("x"), value: "a"}`,
      "{label: Option(Text), value: Text}",
    ],
    ["a record as its label", `{label: {a: 1}, value: "a"}`, "{label: {a: Int}, value: Text}"],
    ["a number as its label", `{label: 7, value: "a"}`, "{label: Int, value: Text}"],
  ])("is E0201 at a record entry with %s", (_, entry, actual) => {
    const home = `select(options=[${entry}])`;
    expect(E0201s(home)).toEqual([[`${OPTION} but got ${actual}`, from(home, entry)]]);
  });

  it.each([
    ["a list whose element is no option record", "select(options=names)", "names", "List(Text)"],
    ["a Set of option records", "select(options=picks)", "picks", "Set(Pick)"],
    [
      "an if branch that is such a list",
      "select(options=if flag then opts else names)",
      "names",
      "List(Text)",
    ],
    [
      "a match arm that is such a list",
      "select(options=match size with | S -> opts | L -> names)",
      "names",
      "List(Text)",
    ],
    ["the body of a let", "select(options=let o = names in o)", "o)", "List(Text)"],
  ])("is E0201 at %s", (_, home, value, actual) => {
    expect(E0201s(home)).toEqual([[`${OPTIONS} but got ${actual}`, from(home, value)]]);
  });

  it.each([
    ["a record with other fields too, which are not read", `[{label: "A", value: "a", hint: "x"}]`],
    ["a slot of such records", "wide"],
    ["a slot whose element type is an alias", "opts"],
    ["a slot whose list type is an alias", "aliased"],
    ["a fn's declared List of records", "sizes()"],
    ["values of a union", `[{label: "Any", value: None}, {label: "One", value: Some(1)}]`],
    ["branches that are each such a list", "if flag then opts else aliased"],
    ["the empty list", "[]"],
  ])("takes %s", (_, options) => {
    expect(diagnostics(`select(options=${options})`)).toEqual([]);
  });
});

// Transcribed from docs/spec/stdlib/props.md: the props held to Text on every builtin.
const COMMON_TEXT = ["class", "id", "role", "test-id"];

/** Builtins of different kinds, each written so that it checks clean on its own. */
const KINDS = [`text("t")`, `column(text("t"))`, `button(text="b")`, `image(src="a.png", alt="a")`];

const namedOn = (call: string, prop: string, value: string) =>
  `${call.slice(0, -1)}, ${prop}=${value})`;

const blockOn = (call: string, prop: string, value: string) => `${call} {${prop}: ${value}}`;

const commonCases = KINDS.flatMap((call) => COMMON_TEXT.map((prop) => ({ call, prop })));

describe.each(commonCases)("$call $prop (Text, a common prop)", ({ call, prop }) => {
  it.each([
    ["true", "Bool"],
    ["7", "Int"],
    ["names", "List(Text)"],
  ])("is E0201 at %s, in either spelling", (value, actual) => {
    const message = `E0201 Expected Text but got ${actual}`;
    expect(E0201s(namedOn(call, prop, value))).toEqual([[message, `${value})`]]);
    expect(E0201s(blockOn(call, prop, value))).toEqual([[message, `${value}}`]]);
  });

  it.each(RIGHT.Text)("takes %s in either spelling", (good) => {
    expect(diagnostics(namedOn(call, prop, good))).toEqual([]);
    expect(diagnostics(blockOn(call, prop, good))).toEqual([]);
  });
});

// A bare call leaves some builtins short of what they need, so only the class report is asked about.
describe.each([...BUILTIN_TILES])("%s class (a common prop on every builtin)", (tile) => {
  it("is E0201 at a number", () => {
    expect(E0201s(`${tile}() {class: 7}`)).toContainEqual([
      "E0201 Expected Text but got Int",
      "7}",
    ]);
  });
});

describe("style", () => {
  const BLOCK = "E0201 Expected a style block (a record, or a Map keyed by Text) but got";
  const VALUE = "E0201 Expected a style value (Text, or a number for px) but got";

  it.each([
    ["a number", `text("t") {style: 7}`, "7}", `${BLOCK} Int`],
    ["a Text", `text("t") {style: "color: red"}`, `"color: red"}`, `${BLOCK} Text`],
    ["a List", `text("t") {style: names}`, "names}", `${BLOCK} List(Text)`],
    ["a Map keyed by Int", `text("t") {style: keyed}`, "keyed}", `${BLOCK} Map(Int, Text)`],
    ["a Map of Bools", `text("t") {style: flags}`, "flags}", `${BLOCK} Map(Text, Bool)`],
    [
      "a record with a Bool field beside a Text one",
      `text("t") {style: lit}`,
      "lit}",
      `${BLOCK} {color: Text, width: Bool}`,
    ],
    [
      "a block a let binds",
      `text("t") {style: let k = keyed in k}`,
      "k}",
      `${BLOCK} Map(Int, Text)`,
    ],
    ["a number as a named argument", `text("t", style=7)`, "7)", `${BLOCK} Int`],
    ["a Bool declaration", `text("t") {style: {color: true}}`, "true}}", `${VALUE} Bool`],
    [
      "a record declaration",
      `text("t") {style: {padding: {base: "4px"}}}`,
      `{base: "4px"}}}`,
      `${VALUE} {base: Text}`,
    ],
    [
      "a Bool declaration in a Map literal",
      `text("t") {style: {"color": true}}`,
      "true}}",
      `${VALUE} Bool`,
    ],
    [
      "a declaration a let binds",
      `text("t") {style: let c = true in {color: c}}`,
      "c}}",
      `${VALUE} Bool`,
    ],
    [
      "a declaration that is a let",
      `text("t") {style: {color: let c = true in c}}`,
      "c}}",
      `${VALUE} Bool`,
    ],
    [
      "an empty {} declaration",
      `text("t") {style: {color: {}}}`,
      "{}}}",
      `${VALUE} {}, an empty Map, Set or record`,
    ],
    [
      "an empty {} declaration in a Map literal",
      `text("t") {style: {"color": {}}}`,
      "{}}}",
      `${VALUE} {}, an empty Map, Set or record`,
    ],
    [
      "the declaration branch of another type",
      `text("t") {style: {color: if flag then "red" else false}}`,
      "false}}",
      `${VALUE} Bool`,
    ],
    [
      "the block branch of another type",
      `text("t") {style: if flag then {color: "red"} else 7}`,
      "7}",
      `${BLOCK} Int`,
    ],
    [
      "a Map literal's Int key",
      `text("t") {style: {1: "red"}}`,
      `1: "red"}}`,
      "E0201 Expected Text but got Int",
    ],
    // The Text key judges the literal, so its report stands alone, without E0204's.
    [
      "a Map literal's Decoder key",
      `text("t") {style: {Decoder.Text: "red"}}`,
      `Decoder.Text: "red"}}`,
      "E0201 Expected Text but got Decoder",
    ],
  ])("is E0201 at %s", (_, home, needle, message) => {
    expect(E0201s(home)).toEqual([[message, from(home, needle)]]);
  });

  it("is E0201 at each declaration of a literal that is wrong", () => {
    const home = `text("t") {style: {a: true, b: "x", c: false}}`;
    expect(E0201s(home)).toEqual([
      [`${VALUE} Bool`, from(home, "true,")],
      [`${VALUE} Bool`, from(home, "false}}")],
    ]);
  });

  it.each([
    `{color: "red"}`,
    // A number is a length in px.
    `{margin-top: -4}`,
    `{width: 2.5}`,
    `{color: @colors.fg}`,
    `{color: fruit, width: n}`,
    `{"color": "red"}`,
    "css",
    "lens",
    "look",
    "styled",
    `if flag then {color: "red"} else css`,
    // An empty block writes no declaration.
    "{}",
    // A type nothing infers is not judged.
    "css.map($1)",
  ])("takes %s in either spelling", (good) => {
    expect(diagnostics(`text("t") {style: ${good}}`)).toEqual([]);
    expect(diagnostics(`text("t", style=${good})`)).toEqual([]);
  });
});

describe("a common prop written on a user tile", () => {
  it.each([
    "class",
    "id",
    "role",
    "test-id",
    "aria-label",
  ])("%s is held to Text, whatever the root renders", (prop) => {
    expect(E0201s(`column(Card {${prop}: 7})`)).toEqual([
      ["E0201 Expected Text but got Int", "7})"],
    ]);
    expect(diagnostics(`column(Card {${prop}: "x"})`)).toEqual([]);
  });

  it("style is held to a style block", () => {
    expect(E0201s(`column(Card {style: {color: true}})`)).toEqual([
      ["E0201 Expected a style value (Text, or a number for px) but got Bool", "true}})"],
    ]);
    expect(diagnostics(`column(Card {style: {color: "red"}})`)).toEqual([]);
  });
});

describe("what the table does not type is not checked against one", () => {
  it.each([
    // Any value shows its text: `rows="3"` is three rows, `title=1` the title "1".
    `textarea(rows="3")`,
    `modal(text("m"), title=1, onClose=close)`,
    // `bind=` names the slot written, not a value read.
    `select(bind=fruit, options=opts)`,
    // A name no builtin reads is data for a reducer's `$el`.
    `Card {rowId: 7}`,
  ])("%s", (home) => {
    expect(diagnostics(home)).toEqual([]);
  });

  it("a prop of another builtin, which is reported as one nothing reads", () => {
    expect(diagnostics(`text("x", alt=1)`).map((d) => d.code)).toEqual(["W0222"]);
  });
});

describe("the element a container is drawn as", () => {
  it.each([
    "div",
    "section",
    "header",
    "nav",
    "main",
    "footer",
    "aside",
    "article",
    "output",
  ])("may be %s", (name) => {
    expect(diagnostics(`box(text("x"), as="${name}")`)).toEqual([]);
  });

  const NOT_ONE =
    "is not one of div / section / header / nav / main / footer / aside / article / output; the tile would render a <div>";

  it.each<[where: string, home: string, tiles?: string]>([
    ["on the builtin", 'box(text("x")) {as: "script"}'],
    ["in one branch of an if", 'box(text("x")) {as: if flag then "nav" else "script"}'],
    ["at a user tile's call site", 'Own {as: "script"}', 'tile Own = box(text("x"))'],
  ])("is refused at a name off the list, %s", (_where, home, tiles) => {
    expect(E0201s(home, tiles)).toEqual([[`E0201 as="script" ${NOT_ONE}`, from(home, '"script"')]]);
  });

  it("is a prop of the containers alone", () => {
    const [found, ...rest] = diagnostics('text("x") {as: "script"}');
    expect(rest).toEqual([]);
    expect(found?.code).toBe("W0222");
    expect(found?.message).toContain(
      "it is a prop of page / region / row / column / stack / grid / box / card / panel / scroll",
    );
  });
});

describe("a data-* prop named as the runtime names its own", () => {
  it.each<[where: string, home: string, tiles?: string]>([
    ["in the block", 'text("x") {data-kumiki-tile: "box"}'],
    ["as a named argument", 'button(text="x", data-kumiki-tile="box")'],
    ["in another case, which HTML reads as the same name", 'text("x") {data-Kumiki-tile: "box"}'],
    ["at a user tile's call site", 'Own {data-kumiki-tile: "box"}', 'tile Own = text("x")'],
  ])("is E0244 at the name, %s", (_where, home, tiles) => {
    const name = /data-kumiki-tile/i.exec(home)?.[0] ?? "";
    expect(pointedErrorsOf(source(home, tiles)).map((e) => [e.code, e.message, e.text])).toEqual([
      [
        "E0244",
        `"${name}" is named as the attributes the runtime writes and reads back are: name it without "kumiki-"`,
        from(home, name),
      ],
    ]);
  });

  it("is any other data-* prop's to take, whatever its value's type", () => {
    expect(diagnostics('text("x") {data-testid: "k", data-on: flag, data-kumiki: size}')).toEqual(
      [],
    );
  });
});
