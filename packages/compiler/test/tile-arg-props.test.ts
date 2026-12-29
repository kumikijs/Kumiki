import { check, codegen, compile, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { checkSource, codesOf, soleMessageOf } from "./helpers/diagnostics.ts";
import { loweredOf, renderedRoot } from "./helpers/module.ts";
import { withRoot } from "./helpers/programs.ts";

/** A program whose page at `/` is the tile expression `tile`, after the definitions in `extra`. */
const probe = (tile: string, extra = ""): string => `${extra}
tile Probe = ${tile}

app P
    caps   = []
    routes = {"/" -> Probe, "/404" -> Probe}
    init   = []
`;

function emit(tile: string, extra = ""): string {
  const program = parse(lex(probe(tile, extra)));
  const errors = check(program).filter((e) => e.severity !== "warning");
  if (errors.length > 0) throw new Error(errors.map((e) => `${e.code} ${e.message}`).join(", "));
  return codegen(program, { runtimeSpecifier: "@kumikijs/runtime" }).js;
}

/** A host program the user-tile cases are written against. */
const HOST = `slot n : Int = 0
slot draft : Text = ""
reducer bump on=app.start do= n := n + 1
tile Btn = button(text="go")
tile Row in=Text = button(text=$1)
tile Wrap in=Text = column(Row($1))`;

/** The diagnostics of a program `emit` would refuse to compile. */
function codesFor(tile: string, extra = ""): string[] {
  return checkSource(probe(tile, extra))
    .filter((e) => e.severity !== "warning")
    .map((e) => e.code);
}

/** The props object of the first tile node in the emitted route table. */
function propsOf(js: string): string {
  const at = js.indexOf("props: {");
  if (at === -1) throw new Error("no props emitted");
  return js.slice(at, js.indexOf("\n", at));
}

describe("a named argument reaches props", () => {
  it("carries an argument the kind does not lift", () => {
    const js = propsOf(emit('image(src="/a.png", alt="A cat", width=120, loading="lazy")'));
    expect(js).toContain('alt: "A cat"');
    expect(js).toContain("width: 120");
    expect(js).toContain('loading: "lazy"');
  });

  it("puts it in the $el payload too, as the id fold always did", () => {
    const js = propsOf(emit('button(text="go", disabled=true, onClick=bump)', HOST));
    expect(js).toContain("el: {");
    expect(js.slice(js.indexOf("el: {"))).toContain(`"disabled": true`);
  });

  it("leaves an lvalue bind out of the props", () => {
    const js = propsOf(emit("input(bind=draft)", 'slot draft : Text = ""'));
    expect(js).not.toContain("bind:");
    const block = propsOf(emit("input() {bind: draft}", 'slot draft : Text = ""'));
    expect(block).not.toContain("bind:");
  });

  it("lets the props block win over an argument of the same name", () => {
    const js = propsOf(emit('button(text="go", disabled=false) {disabled: true}'));
    expect(js).toContain("disabled: true");
    expect(js).not.toContain("disabled: false");
  });

  it("folds a bare aria-* into the aria map rather than a prop of its own", () => {
    const js = propsOf(emit('region(text("x")) {aria: {hidden: "true"}, aria-label: "Main"}'));
    expect(js).toContain('aria: { ..._s.showEach({ "hidden": "true" }), "aria-label": "Main" }');
    expect(js).not.toContain("aria_label");
  });
});

describe("a prop a kind lifts into its node reads either spelling", () => {
  // Up to the node's own props: its children's nodes, props included, are nested a level deeper.
  const fieldsOf = (js: string, kind: string): string => {
    const start = js.indexOf(`kind: ${JSON.stringify(kind)}`);
    let depth = 0;
    for (let i = start; start !== -1 && i < js.length; i++) {
      const c = js[i] ?? "";
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      else if (depth === 0 && js.startsWith("props:", i)) return js.slice(start, i);
    }
    throw new Error(`no ${kind} node with props`);
  };
  const SLOTS = 'slot pick : Text = "a"';

  it.each([
    ["modal", 'modal(text("m")) {open: false}', "open: !!(false)"],
    ["drawer", 'drawer(text("m")) {open: false}', "open: !!(false)"],
    ["popover", 'popover(text("m")) {open: false}', "open: !!(false)"],
    ["details", 'details(text("m")) {open: true}', "open: !!(true)"],
    ["list", 'list(text("a")) {ordered: true}', "ordered: !!(true)"],
    ["select", 'select(bind=pick) {options: [{label: "A", value: "a"}]}', '"label": "A"'],
    ["select", "select() {bind: pick}", 'bind: "pick"'],
  ])("lowers %s's %s from the block", (kind, tile, field) => {
    expect(fieldsOf(emit(tile, SLOTS), kind)).toContain(field);
  });

  it.each([
    [
      "a link's prefetch and prefetch-args",
      'link("go", to="/x") {prefetch: load, prefetch-args: {"id": "1"}}',
      'link("go", to="/x", prefetch=load, prefetch-args={"id": "1"})',
    ],
    [
      "a for row's key",
      "column(for p in xs text(p) {key: p})",
      "column(for p in xs text(p, key=p))",
    ],
    [
      "a user tile row's Tuple key",
      "column(for t in ts Row {key: t})",
      "column(for t in ts Row(key=t))",
    ],
    ["a button's text", 'button() {text: "Go"}', 'button(text="Go")'],
    ["a button's text from a slot", "button() {text: label}", "button(text=label)"],
  ])("lowers %s the same from either spelling", (_, block, arg) => {
    const defs = `slot xs : List(Text) = []
slot ts : List(Tuple(Int, Text)) = []
tile Row = text("r")
slot n : Int = 0
slot label : Text = "Go"
reducer load on=route.enter("/") do= n := 1`;
    expect(emit(arg, defs)).toBe(emit(block, defs));
  });

  it.each([
    ["list", 'list(text("a"), ordered=false) {ordered: true}', "ordered: !!(true)", "false"],
    ["button", 'button(text="Named") {text: "Block"}', '"Block"', '"Named"'],
  ])("lowers the value the block writes when both spellings are written on %s", (kind, tile, read, dropped) => {
    const fields = fieldsOf(emit(tile), kind);
    expect(fields).toContain(read);
    expect(fields).not.toContain(dropped);
  });

  it.each([
    'button(text="Go")',
    'button() {text: "Go"}',
  ])("counts the text of %s as the button's name under strictA11y", (tile) => {
    expect(codesOf(withRoot(tile, ""), { strictA11y: true })).toEqual([]);
  });

  it("asks a button with neither for its text or an aria-label, in no one spelling", () => {
    expect(soleMessageOf("E0701", withRoot("button()", ""), { strictA11y: true })).toBe(
      "button must have text or aria-label",
    );
  });

  it("reads no block in a tile-test's expected tree, which compares arguments only", () => {
    const source = `
tile Probe = list(text("a")) {ordered: true}

app P
    caps   = []
    routes = {"/" -> Probe, "/404" -> Probe}
    init   = []

test probe-list =
    tile-test Probe
        given  = {slots: {}}
        expect = list(text("a")) {ordered: true}
`;
    const js = codegen(parse(lex(source)), {
      runtimeSpecifier: "@kumikijs/runtime",
      includeTests: true,
    }).js;
    const expected = js.slice(js.indexOf("const _expected = "));
    expect(fieldsOf(expected, "list")).toContain("ordered: false");
    expect(fieldsOf(js, "list")).toContain("ordered: !!(true)");
  });
});

describe("the checker reads a tile-test's expected tree as its lowering does", () => {
  const tileTest = (defs: string, tile: string, expected: string) => `${defs}
tile Probe = ${tile}

app P
    caps   = []
    routes = {"/" -> Probe, "/404" -> Probe}
    init   = []

test probe =
    tile-test Probe
        given  = {slots: {}}
        expect = ${expected}
`;

  it.each([
    [
      "an error's field, as E0230",
      'slot mail : Text = "a"',
      "error(field=mail)",
      "error() {field: mail}",
      "E0230",
    ],
    [
      "a bound radio's value, as E0225",
      "slot n : Int = 0",
      "radio(bind=n, value=2)",
      "radio(bind=n) {value: 2}",
      "E0225",
    ],
  ])("reports %s when the block alone writes it", (_, defs, tile, expected, code) => {
    expect(codesOf(tileTest(defs, tile, expected))).toEqual([code]);
  });

  it.each([
    ["an error's field", 'slot mail : Text = "a"', "error(field=mail)", "error(field=mail)"],
    [
      "a bound radio's value",
      "slot n : Int = 0",
      "radio(bind=n, value=2)",
      "radio(bind=n, value=2)",
    ],
  ])("accepts %s written as an argument", (_, defs, tile, expected) => {
    expect(codesOf(tileTest(defs, tile, expected))).toEqual([]);
  });

  // A value builtin's named content is content, not a prop, so the expected tree compares it in
  // either spelling, as the tile it tests renders it.
  it.each([
    ["a label's text", 'label(text="A")', 'label() {text: "A"}', []],
    ["a text builtin's text, as E0129", 'heading("x")', 'heading() {text: "x"}', ["E0129"]],
    [
      "a positional argument shadowing it, as E0129",
      'label("B")',
      'label("B") {text: "C"}',
      ["E0129"],
    ],
  ])("reads the content the block writes: %s", (_, tile, expected, codes) => {
    expect(codesOf(tileTest("", tile, expected))).toEqual(codes);
  });
});

describe("the props a user tile's call merges into the tile's root", () => {
  /** How many times the page at `/` merges a call's props into a root. */
  const merges = (tile: string): number => {
    const js = emit(tile, HOST);
    const route = js.slice(js.indexOf('pattern: "/"'), js.indexOf('pattern: "/404"'));
    return route.split("_attachProps(").length - 1;
  };

  it.each([
    ["a bare name", "column(Btn, text(n.show))"],
    ["only a handler", "column(Btn(onClick=bump), text(n.show))"],
    ["only its input", 'column(Row("hi"), text(n.show))'],
    ["its input and a handler", 'column(Row(onClick=bump, "hi"), text(n.show))'],
  ])("are none where the call writes %s", (_, tile) => {
    expect(merges(tile)).toBe(0);
  });

  it.each([
    ["a tile with no input", 'column(Btn {size: "lg"}, text(n.show))'],
    ["a tile with an input", 'column(Row("hi") {size: "lg"}, text(n.show))'],
  ])("are merged once for %s", (_, tile) => {
    expect(merges(tile)).toBe(1);
  });
});

describe("which argument a user tile takes as its input", () => {
  const inputArg = (js: string, tile: string): string => {
    const route = js.slice(js.indexOf('pattern: "/"'), js.indexOf('pattern: "/404"'));
    const applied = `, ${JSON.stringify(tile)}); })(`;
    const at = route.indexOf(applied);
    if (at === -1) {
      if (!route.includes(`, ${JSON.stringify(tile)})`)) {
        throw new Error(`tile "${tile}" is not rendered in the route`);
      }
      return "";
    }
    // The input ends where the call's props begin, or the call does when it writes none.
    const rest = route.slice(at + applied.length);
    return rest.slice(0, rest.search(/, \{|\)/));
  };

  it("takes no input from a handler argument on a tile that declares none", () => {
    const js = emit("column(Btn(onClick=bump), text(n.show))", HOST);
    // No input to pass means no IIFE to pass it to.
    expect(inputArg(js, "Btn")).toBe("");
    expect(js).not.toContain("})(bump,");
  });

  it("still delivers that handler to the tile's root", () => {
    const js = emit("column(Btn(onClick=bump), text(n.show))", HOST);
    expect(js).toMatch(
      /\(\{ kind: "button", written: \d+, text: "go", props: \{ onClick: _h\("bump"\)/,
    );
  });

  it("takes the positional argument even when a named one is written first", () => {
    const js = emit('column(Row(onClick=bump, "hi"), text(n.show))', HOST);
    expect(inputArg(js, "Row")).toBe('"hi"');
    expect(js).toContain('onClick: _h("bump")');
  });

  it("takes the positional argument over a named one that is not a handler", () => {
    expect(inputArg(emit('column(Row(alt="x", "hi"), text(n.show))', HOST), "Row")).toBe('"hi"');
    expect(inputArg(emit('column(Row(title=draft, "hi"), text(n.show))', HOST), "Row")).toBe(
      '"hi"',
    );
  });

  // Outside an event handler, a named argument parses as a value, so only a `when` or a
  // `for` puts a tile there.
  it.each([
    'column(Btn(header=when(n > 0, text("inner"))), text(n.show))',
    'column(Btn(header=for x in [1] text("inner")), text(n.show))',
  ])("reports a tile written as a named argument, which nothing renders: %s", (tile) => {
    expect(codesFor(tile, HOST)).toEqual(["E0201"]);
  });

  it("reads the outer call's input when the tile renders another user tile", () => {
    const js = emit('column(Wrap(onClick=bump, "hi"), text(n.show))', HOST);
    expect(inputArg(js, "Wrap")).toBe('"hi"');
    expect(inputArg(js, "Row")).toBe("_d_1");
  });

  it("still reports the arity a tile declares", () => {
    expect(codesFor("column(Row(), text(n.show))", HOST)).toEqual(["E0213"]);
    expect(codesFor('column(Row("a", "b"), text(n.show))', HOST)).toEqual(["E0213"]);
    expect(codesFor('column(Btn("x"), text(n.show))', HOST)).toEqual(["E0213"]);
  });

  it("answers a wrong arity with the diagnostic, not with output", () => {
    const result = compile(
      `${HOST}
tile Probe = column(Row("a", "b"), text(n.show))

app P
    caps   = []
    routes = {"/" -> Probe, "/404" -> Probe}
    init   = []
`,
      { runtimeSpecifier: "@kumikijs/runtime" },
    );
    expect(result.kind === "fail" && result.errors.map((e) => e.code)).toEqual(["E0213"]);
  });
});

describe("which argument a builtin takes as its content", () => {
  /** The node the tile expression `tile` renders as the page at `/`. */
  const rendered = (tile: string): Promise<Record<string, unknown>> =>
    renderedRoot(probe(tile), { prefix: "tile-arg" });

  it("shows the positional argument and keeps the named one a prop", async () => {
    expect(await rendered('heading(level=2, "Title")')).toMatchObject({
      text: "Title",
      props: { level: 2 },
    });
  });

  it.each([
    ["a label's text", 'label() {text: "Name"}', 'label(text="Name")'],
    ["a link's text", 'link(to="/x") {text: "Home"}', 'link(text="Home", to="/x")'],
    ["an editable's text", 'editable() {text: "draft"}', 'editable(text="draft")'],
    ["an image's src", 'image(alt="a") {src: "a.png"}', 'image(src="a.png", alt="a")'],
    ["an icon's name", 'icon() {name: "home"}', 'icon(name="home")'],
  ])("lowers %s the same from the block as from its argument", (_, block, arg) => {
    expect(emit(block)).toBe(emit(arg));
  });

  it.each([
    ['label(text="Named") {text: "Block"}', { text: "Block" }],
    ['link(to="/x", text="Named") {text: "Block"}', { text: "Block" }],
    ['editable(text="Named") {text: "Block"}', { text: "Block" }],
    ['image(alt="a", src="named.png") {src: "block.png"}', { src: "block.png" }],
    ['icon(name="home") {name: "plus"}', { name: "plus" }],
  ])("shows the block's content when %s writes both spellings", async (tile, content) => {
    expect(await rendered(tile)).toMatchObject(content);
  });
});

describe("button(type=…) reaches the tile node", () => {
  it("emits the type when the tile says one", () => {
    const js = loweredOf(withRoot("Send", 'tile Send = button(text="send", type="submit")'));
    expect(js).toContain('type: "submit"');
  });

  it("emits nothing when the tile does not, leaving the HTML default", () => {
    const js = loweredOf(withRoot("Plain", 'tile Plain = button(text="plain")'));
    const node = js.slice(js.indexOf('kind: "button"'));
    expect(node.slice(0, node.indexOf("props:"))).not.toContain("type");
  });

  it("rejects a literal type that is not one of the three", () => {
    const src = withRoot("Bad", 'tile Bad = button(text="x", type="submmit")');
    expect(codesOf(src)).toEqual(["E0201"]);
    for (const ok of ["submit", "button", "reset"]) {
      expect(codesOf(withRoot("Ok", `tile Ok = button(text="x", type="${ok}")`)), ok).toEqual([]);
    }
  });

  it("reads and checks a type written in the {…} block as one written as an argument", () => {
    const js = loweredOf(withRoot("Send", 'tile Send = button(text="send") {type: "button"}'));
    const node = js.slice(js.indexOf('kind: "button"'));
    expect(node.slice(0, node.indexOf("props:"))).toContain('type: "button"');
    expect(codesOf(withRoot("Bad", 'tile Bad = button(text="x") {type: "submmit"}'))).toEqual([
      "E0201",
    ]);
  });

  it("takes an expression, not only a literal", () => {
    const src = withRoot(
      "Send",
      `slot mode : Text = "button"
tile Send = button(text="send", type=mode)`,
    );
    expect(loweredOf(src)).toContain('type: _live["mode"]');
    expect(codesOf(src)).toEqual([]);
  });
});
