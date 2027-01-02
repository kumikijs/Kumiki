import { compile, joinFiles, type KumikiError, parseSource, placeOf } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { codesOf, locatedSummariesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp, withButtonApp, withRoot } from "./helpers/programs.ts";

/** What the program reports, each as `"<code> at <text from there on>"`. */
const pointsOf = (src: string): string[] =>
  pointedDiagnosticsOf(src).map(({ code, text }) => `${code} at ${text}`);

describe("a program with several definitions that do not parse", () => {
  const SOURCE = `slot a : Int = = 1
slot b : Int = "text"
fn f(x: Int -> Int = x
tile Home = page(text(b.show))
app A caps=[] routes={"/" -> Home} init=[]
`;

  it("has each syntax error and the errors of the others reported in one run", () => {
    expect(locatedSummariesOf(SOURCE)).toEqual([
      "E0000 1:16 Expected a value, got `=`",
      "E0000 3:13 Expected `,` or `)`, got `->`",
      "E0201 2:16 Expected Int but got Text",
    ]);
  });

  it("is a failed compile with the same errors, not a throw", () => {
    const result = compile(SOURCE, { runtimeSpecifier: "./runtime.js" });
    expect(result).toMatchObject({
      kind: "fail",
      errors: [{ code: "E0000" }, { code: "E0000" }, { code: "E0201" }],
    });
  });

  it("is read without them, and what they are named is told apart", () => {
    const { program } = parseSource(SOURCE);
    expect(program.defs.map((d) => d.name)).toEqual(["b", "Home", "A"]);
    expect(program.unread?.defs.map(({ layer, name }) => `${layer}.${name}`)).toEqual([
      "slot.a",
      "fn.f",
    ]);
  });

  it("has nothing unread once it parses", () => {
    const { program } = parseSource(SOURCE.replace("= = 1", "= 1").replace("Int ->", "Int) ->"));
    expect(program.defs).toHaveLength(5);
    expect(program).not.toHaveProperty("unread");
  });
});

describe("the definitions around a syntax error are read", () => {
  /** `slot bad`, whose error shows that what is written below `broken` is checked. */
  const below = (broken: string): string => withButtonApp(`${broken}\nslot bad : Int = "x"`);

  it.each<[string, string, string[]]>([
    ["the value is missing", "slot a : Int =", ['E0000 at slot bad : Int = "x"']],
    ["it ends with a bracket too many", "slot a : Int = 1)", ["E0000 at )"]],
    ["the junk is on a line of its own", "slot a : Int = 1\n}", ["E0000 at }"]],
    ["a bracket is never closed", "type T = { n: Int\ntype U = Int", ["E0000 at type U = Int"]],
    [
      "it has two errors, of which the first is reported",
      "fn f(x Int) -> Int = = x",
      ["E0000 at Int) -> Int = = x"],
    ],
    ["a string is not closed", 'slot a : Text = "abc\nslot c : Text = "d"', ['E0000 at "abc']],
    ["it has a character that no token starts with", "slot a : Int = 1 ^ 2", ["E0000 at ^ 2"]],
    ["its word is misspelt", "slto a : Int = 1", ["E0000 at slto a : Int = 1"]],
    [
      "the word of the one below it is misspelt",
      "slot a : Int = = 1\nslto c : Int = 1",
      ["E0000 at = 1", "E0000 at slto c : Int = 1"],
    ],
    [
      "it is a definition of another language",
      "const a = {\n  x: 1,\n  y: 2,\n}",
      ["E0000 at const a = {"],
    ],
  ])("where %s", (_, broken, errors) => {
    expect(pointsOf(below(broken))).toEqual([...errors, 'E0201 at "x"']);
  });

  it("where two share a line", () => {
    const line = 'slot a : Int = slot bad : Int = "x"';
    expect(pointsOf(withButtonApp(line))).toEqual([
      'E0000 at slot bad : Int = "x"',
      'E0201 at "x"',
    ]);
  });

  it("where the one that is wrong at its first word is indented below it", () => {
    const { program } = parseSource(
      "slot a : Int = 0\n  effect load in=Unit out=Unit\nslot b : Int = 1",
    );
    expect(program.defs.map((d) => d.kind === "SlotDef" && d.name)).toEqual(["a", "b"]);
    expect(program.unread?.defs).toMatchObject([{ layer: "effect", name: "load" }]);
  });

  it("where they are in several files, each error at its place in its file", () => {
    const source = joinFiles([
      { path: "a.kumiki", text: "slot a : Int = = 1\n" },
      { path: "b/c.kumiki", text: withButtonApp('\nslot bad : Int = "x"\nslot c : Int = (1') },
    ]);
    const places = (found: readonly KumikiError[]): string[] =>
      found.map((d) => `${d.code} ${placeOf(d.pos)}`);
    const result = compile(source, { runtimeSpecifier: "./runtime.js" });
    expect(result.kind === "fail" && places(result.errors)).toEqual([
      "E0000 a.kumiki:1:16",
      "E0000 b/c.kumiki:4:1",
      "E0201 b/c.kumiki:2:18",
    ]);
  });
});

describe("a definition with an error that it can be read around is checked too", () => {
  it.each<[string, string, string[]]>([
    [
      "a comment of another language",
      '// one\n// two\nslot bad : Int = "x" /* three */',
      ["E0000 at // one", "E0000 at /* three */"],
    ],
    ["an escape there is none of", 'slot bad : Int = "\\x"', ['E0000 at x"']],
    [
      "a name that is too long",
      `slot ${"n".repeat(40)} : Int = "x"`,
      [`E0000 at ${"n".repeat(40)} : Int = "x"`],
    ],
  ])("%s", (_, defs, errors) => {
    expect(pointsOf(withButtonApp(defs)).map((e) => e.replace(/^E0201 .*/, "E0201"))).toEqual([
      ...errors,
      "E0201",
    ]);
  });
});

describe("what may only follow from a definition that does not parse is not reported", () => {
  it.each<[string, string]>([
    ["a slot", withRoot("text(n.show)", "slot n : Int = = 0")],
    [
      "a slot that is written",
      withButtonApp("slot n : Int = = 0\nreducer r on=ui.click(B) do= n := 1"),
    ],
    ["a type", withRoot("text(t.name)", 'type T = { name Text }\nslot t : T = { name: "a" }')],
    [
      "the tag of a type",
      withRoot(
        'match s with | Open -> text("o") | Done -> text("d")',
        "type S = | Open | Done |\nslot s : S = Open",
      ),
    ],
    ["a fn", withRoot("text(f(1))", "fn f(x: Int) -> Text == x.show")],
    ["a tile", withRoot("Row", 'tile Row = text("a"')],
    [
      "the tile that reads its input",
      withRoot('text("a")', "tile Row in=Int = text($1.show))\ntile Rows = column(Row(1))"),
    ],
    [
      "a reducer that a tile names",
      withRoot(
        'button(text="a", onClick=add)',
        "slot n : Int = 0\nreducer add on=ui.click(App) do= n = 1",
      ),
    ],
    [
      "the reducer that takes the answer of an effect",
      withApp(
        `slot got : Text = ""
effect load cap=storage.read in=Text out=Result(Option(Text), Text) map-request={key: $1, decode: Decoder.Json(Text)}
reducer go on=ui.click(App) do= emit load("k")
reducer stored on=load.ok($v, _) do= got = $v.get-or("")
tile App = button(text="a")`,
        { caps: "storage.read" },
      ),
    ],
    ["a motion", withRoot('text("a", transition=fade)', "motion fade = { enter ")],
    [
      "the app, with its capabilities and its routes",
      `slot n : Int = 0
effect save cap=storage.write in=Int out=Result(Unit, Text) map-request={key: "n", value: $1}
reducer go on=ui.click(App) do= emit save(n)
reducer saved on=save.ok(_, _) do= n := 0
reducer failed on=save.err(_, _) do= n := 1
tile App = button(text="a")
app A caps=[storage.write routes={"/" -> App} init=[]`,
    ],
  ])("%s", (_, source) => {
    expect(codesOf(source)).toEqual(["E0000"]);
  });

  it("but what is wrong whatever it is", () => {
    const source = withRoot("text(n.show), text(m.show)", "slot n : Int = = 0");
    expect(pointsOf(source)).toEqual(["E0000 at = 0", expect.stringMatching(/^E0103 at m\.show/)]);
  });
});
