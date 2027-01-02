import { describe, expect, it } from "vitest";
import { codesOf, pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

/** `body` on the event `on`, over `tiles` that declare `App`. */
const program = (on: string, body: string, tiles: string, defs = ""): string =>
  withApp(`slot t : Text = ""
slot n : Int = 0
slot f : Float = 0.5
slot b : Bool = false
slot doc : Option(File) = None
${defs}
reducer r on=${on} do= ${body}
${tiles}`);

/** The errors alone: a prop no reducer reads is a warning besides. */
const errorCodes = (src: string): string[] => codesOf(src).filter((code) => code.startsWith("E"));

/** The type a reducer on `on` reads `read` as, of the one tile `Subject`. */
const typeRead = (on: string, read: string, subject: string, defs?: string): string[] =>
  summariesOf(
    program(
      on,
      `never := ${read}`,
      `tile Subject = ${subject}\ntile App = column(Subject)`,
      ['slot never : Bytes = Bytes.from-text("")', defs ?? ""].join("\n"),
    ),
  );
const readAs = (type: string) => [`E0201 Expected Bytes but got ${type}`];

describe("what a ui event says, by the tile it fires on", () => {
  it.each([
    ["ui.input(Subject)", "$event.value", "input(value=t)", "Text"],
    ["ui.input(Subject)", "$event.value", "textarea(value=t)", "Text"],
    ["ui.input(Subject)", "$event.value", "editable(t)", "Text"],
    ["ui.change(Subject)", "$event.value", "input(value=t)", "Text"],
    ["ui.change(Subject)", "$event.value", 'input(value=t, type="number")', "Text"],
    ["ui.change(Subject)", "$event.value", "textarea(value=t)", "Text"],
    ["ui.change(Subject)", "$event.files", 'input(type="file")', "List(File)"],
    ["ui.change(Subject)", "$event.checked", "check(value=b)", "Bool"],
    ["ui.change(Subject)", "$event.checked", "switch(value=b)", "Bool"],
    ["ui.change(Subject)", "$event.checked", 'radio(group="g", value="x")', "Bool"],
    ["ui.change(Subject)", "$event.value", "slider(value=n)", "Int"],
    ["ui.change(Subject)", "$event.value", "slider(value=n, min=1, max=9, step=2)", "Int"],
    ["ui.change(Subject)", "$event.value", "slider(value=f, step=0.1)", "Float"],
    ["ui.change(Subject)", "$event.value", "slider(value=f, min=0.5)", "Float"],
    ["ui.key(Subject)", "$event.key", "input(value=t)", "Text"],
    ["ui.key(Subject)", "$event.code", 'button(text="b")', "Text"],
  ])("%s hands over %s from %s as a %s", (on, read, subject, type) => {
    expect(typeRead(on, read, subject)).toEqual(readAs(type));
  });

  it.each([
    ["written out", '[{label: "Two", value: 2}]', "Int"],
    ["a slot", "choices", "Fruit"],
    ["one list or another", 'if b then [{label: "One", value: 1}] else []', "Int"],
  ])("a select hands over a value of its options, %s", (_, options, type) => {
    const defs = `type Fruit = Apple | Pear
slot choices : List({label: Text, value: Fruit}) = []`;
    const subject = `select(options=${options}, onChange=r, aria-label="s")`;
    expect(typeRead("ui.change(Subject)", "$event.value", subject, defs)).toEqual(readAs(type));
  });

  it("an input of a computed kind hands over a value or files, typed as neither", () => {
    const subject = 'input(type=if b then "file" else "text")';
    expect(typeRead("ui.change(Subject)", "$event.value", subject)).toEqual([]);
    expect(typeRead("ui.change(Subject)", "$event.files", subject)).toEqual([]);
  });

  it("a slider whose scale has no known type hands over a value that is held to none", () => {
    const subject = "slider(value=n, min=[].head.get, max=9)";
    expect(typeRead("ui.change(Subject)", "$event.value", subject)).toEqual([]);
  });

  it("what the event says replaces the prop of the same name", () => {
    const subject = "input(value=n.show) {code: n}";
    expect(typeRead("ui.click(_)", "$event.code", subject)).toEqual([]);
    expect(typeRead("ui.focus(Subject)", "$event.code", subject)).toEqual(readAs("Int"));
    expect(typeRead("ui.key(Subject)", "$event.code", subject)).toEqual(readAs("Text"));
  });
});

describe("a field the event does not hand over", () => {
  const field = 'tile Field = input(bind=t, id="q")\ntile App = column(Field)';

  it.each([
    [
      "$event.vaule",
      "ui.input(Field)",
      ' — did you mean "value"? `ui.input(Field)` hands over "id" and "value"',
    ],
    ["$event.files", "ui.input(Field)", '. `ui.input(Field)` hands over "id" and "value"'],
    // The bind is what the control writes, and no data of the tile.
    [
      "$el.value",
      "ui.key(Field)",
      '. `ui.key(Field)` hands over "id", "key", "code", "shift", "ctrl", "alt" and "meta"',
    ],
    [
      '$event["vaule"]',
      "ui.change(Field#q)",
      ' — did you mean "value"? `ui.change(Field#q)` hands over "id" and "value"',
    ],
  ])("%s on %s is E0108", (read, on, rest) => {
    const [bind = ""] = read.split(/[.[]/);
    const name = read.replace(/^\$\w+(\.|\[")/, "").replace('"]', "");
    expect(pointedErrorsOf(program(on, `t := ${read}`, field)).map((e) => e.message)).toEqual([
      `"${bind}" has no field "${name}"${rest}`,
    ]);
  });

  it("is reported wherever the body reads it, and not off a name the body declares", () => {
    const body = `let $el = {vaule: "x"}
        t := $el.vaule + (if b then $event.vaule else $event.value)`;
    expect(errorCodes(program("ui.input(Field)", body, field))).toEqual(["E0108"]);
  });

  it("leaves the member every value has", () => {
    expect(errorCodes(program("ui.input(Field)", "t := $event.show", field))).toEqual([]);
  });

  it("is refused as a value of another type, as is the whole payload", () => {
    expect(summariesOf(program("ui.key(Field)", "n := $event.key", field))).toEqual([
      "E0201 Expected Int but got Text",
    ]);
    expect(summariesOf(program("ui.input(Field)", "t := $event", field))).toEqual([
      "E0201 Expected Text but got {id: Text, value: Text}",
    ]);
  });
});

describe("$el, from the props where the tile is used", () => {
  const defs = `type TodoId = nominal Text
type Todo = {id: TodoId, title: Text}
slot todos : List(Todo) = []
slot picked : Option(TodoId) = None`;
  const codes = (on: string, body: string, tiles: string) =>
    errorCodes(program(on, body, tiles, defs));

  it.each([
    ["the tile's own body", "button(text=$1.title) {todo: $1.id}", "for x in todos Row(x)"],
    ["a call of the tile", "button(text=$1.title)", "for x in todos Row(x) {todo: x.id}"],
    ["the wrapper that calls it", "button(text=$1.title)", "for x in todos Wrap(x) {todo: x.id}"],
  ])("reads what %s writes", (_, row, use) => {
    const tiles = `tile Row in=Todo = ${row}
tile Wrap in=Todo = Row($1)
tile App = column(${use})`;
    expect(codes("ui.click(Row)", "picked := Some($el.todo)", tiles)).toEqual([]);
    expect(codes("ui.click(Row)", "n := $el.todo", tiles)).toEqual(["E0201"]);
    expect(codes("ui.click(Row)", "n := $el.tood", tiles)).toEqual(["E0108"]);
  });

  it("is what the outermost call writes, where two write one prop", () => {
    const tiles = `tile Row = button(text="a") {n: "inner"}
tile App = column(Row {n: 1})`;
    expect(codes("ui.click(Row)", "n := $el.n", tiles)).toEqual([]);
    expect(codes("ui.click(Row)", "t := $el.n", tiles)).toEqual(["E0201"]);
  });

  it("holds a tile inside to its own props, and not to those around it", () => {
    const tiles = `tile Bar = row(button(text="a") {act: "a"}) {pad: "md"}
tile App = column(Bar)`;
    expect(codes("ui.click(Bar)", "t := $el.act", tiles)).toEqual([]);
    expect(codes("ui.click(Bar)", "t := $el.pad", tiles)).toEqual(["E0108"]);
  });

  it("reads a prop of a name bound around the call, as a pattern's", () => {
    const tiles = `tile Go = button(text="go")
tile App = column(match picked with | Some(id) -> Go {todo: id} | None -> Go {todo: "none"})`;
    expect(codes("ui.click(Go)", "picked := Some($el.todo)", tiles)).toEqual([]);
  });

  it.each([
    ["handlers", "$el.onClick"],
    ["the key", "$el.key"],
    ["its style", "$el.style"],
  ])("holds none of %s", (_, read) => {
    const tiles = `tile Go = button(text="go", onClick=r) {key: "k", style: {color: "red"}}
tile App = column(Go)`;
    expect(codes("ui.click(Go)", `t := ${read}`, tiles)).toEqual(["E0108"]);
  });
});

describe("an event that several elements fire", () => {
  const bar = (second: string) => `tile Bar = row(button(text="a") {act: "a", id: "a"}, ${second})
tile App = column(Bar)`;

  it("hands over the field each of them writes, as the type they share", () => {
    const tiles = bar('button(text="b") {act: "b"}');
    expect(errorCodes(program("ui.click(Bar)", "n := $el.act", tiles))).toEqual(["E0201"]);
    expect(
      errorCodes(program("ui.click(Bar)", "n := $el.act", bar('button(text="b") {act: 1}'))),
    ).toEqual([]);
  });

  it("names the one that does not write the field", () => {
    const src = program("ui.click(Bar)", "t := $el.act", bar('switch(value=b, aria-label="s")'));
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0108",
        message: expect.stringMatching(
          /^"\$el" has no field "act" where the event comes from the switch at \d+:\d+, which writes none: /,
        ),
        text: expect.stringMatching(/^\.?act|^\$el/),
      },
    ]);
  });

  it("asks only the element the selector's id names", () => {
    const tiles = bar('button(text="b", id="b")');
    expect(errorCodes(program("ui.click(Bar#a)", "t := $el.act", tiles))).toEqual([]);
    expect(errorCodes(program("ui.click(Bar#b)", "t := $el.act", tiles))).toEqual(["E0108"]);
  });

  it("asks each element whose handler prop names the reducer", () => {
    const tiles = (props: string) => `tile Go = button(text="go") {act: "go"}
tile App = column(Go, input(value=t, onKeyDown=r) {${props}})`;
    expect(errorCodes(program("ui.click(Go)", "t := $el.act", tiles('act: "typed"')))).toEqual([]);
    expect(errorCodes(program("ui.click(Go)", "t := $el.act", tiles("")))).toEqual(["E0108"]);
    expect(errorCodes(program("ui.click(Go)", "t := $el.key", tiles("")))).toEqual(["E0108"]);
  });

  it("types a handler no selector subscribes, on the elements that name it", () => {
    const tiles = `tile Sheet = modal(open=b, title="s", onClose=r) {step: n}
tile App = column(Sheet)`;
    expect(errorCodes(program("ui.click(_)", "n := $el.step", tiles))).toEqual([]);
    expect(errorCodes(program("ui.click(_)", "t := $el.step", tiles))).toEqual(["E0201"]);
    expect(errorCodes(program("ui.click(_)", "t := $el.setp", tiles))).toEqual(["E0108"]);
  });

  it("asks no element that never delivers the event", () => {
    const on = (event: string, body: string, app: string) =>
      errorCodes(program(event, body, `tile App = column(${app})\ntile Panel = ${SCROLLED}`));
    const SCROLLED = 'scroll(input(value=t, aria-label="q") {act: "a"})';
    const reads = "t := $el.act";
    expect(on("ui.focus(Panel)", reads, "Panel")).toEqual([]);
    const field = 'input(value=t, aria-label="f", onFocus=r) {act: "f"}';
    const deaf = 'check(value=b, aria-label="c", onFocus=r)';
    expect(on("ui.click(_)", reads, `${field}, ${deaf}`)).toEqual([]);
    const still = 'text("x", onKeyDown=r)';
    expect(on("ui.click(_)", "t := $el.key", `${field}, ${still}`)).toEqual(["E0108"]);
  });

  it("reads a handler on a builtin's call off the builtin, though a tile has its name", () => {
    const tiles = `tile slider = select(options=[{label: "a", value: "b"}], value=t, aria-label="z")
tile App = column(slider(value=n, onChange=r, aria-label="q"))`;
    expect(errorCodes(program("ui.change(_)", "n := $event.value", tiles))).toEqual([]);
    expect(errorCodes(program("ui.change(_)", "t := $event.value", tiles))).toEqual(["E0201"]);
  });

  it.each([
    ["no element fires it", "ui.submit(App)", 'tile App = column(button(text="b"))'],
    ["nothing names the reducer", "ui.click(_)", 'tile App = column(button(text="b"))'],
  ])("says nothing where %s", (_, on, tiles) => {
    expect(errorCodes(program(on, "t := $el.act", tiles))).toEqual([]);
  });
});

describe("a test's given.event, on a ui trigger", () => {
  const tested = (event: string) => `${program(
    "ui.key(Field)",
    't := if $event.key == "Enter" then "sent" else t',
    'tile Field = input(bind=t, id="q")\ntile App = column(Field)',
  )}
test enter =
    reducer-test r
        given  = {slots: {t: "x"}, event: ${event}}
        expect = {slots: {t: "x"}, effects: []}`;

  it.each([
    ["the fields it needs", '{type: ui.key, target: Field, key: "a"}'],
    ["none", "{type: ui.key, target: Field}"],
    ["the element as `el`", '{type: ui.key, target: Field, el: {key: "a", id: "q"}}'],
  ])("may write %s", (_, event) => {
    expect(codesOf(tested(event))).toEqual([]);
  });

  it("is E0108 at a name the event does not hand over", () => {
    const message =
      'Reducer "r" is handed no field "keyy" — did you mean "key"? `ui.key(Field)` hands over ' +
      '"id", "key", "code", "shift", "ctrl", "alt" and "meta"';
    for (const event of ['{type: ui.key, target: Field, keyy: "Enter"}', '{el: {keyy: "Enter"}}']) {
      expect(pointedErrorsOf(tested(event))).toEqual([
        { code: "E0108", message, text: expect.stringMatching(/^keyy: "Enter"/) },
      ]);
    }
  });

  it("is E0201 at a value of another type", () => {
    expect(summariesOf(tested("{type: ui.key, target: Field, key: 13}"))).toEqual([
      "E0201 Expected Text but got Int",
    ]);
  });

  it("writes a picked file as its fields", () => {
    const picked = (files: string) => `${program(
      "ui.change(Picker)",
      "doc := $event.files.head",
      'tile Picker = input(type="file", aria-label="p")\ntile App = column(Picker)',
    )}
test pick =
    reducer-test r
        given  = {slots: {}, event: {type: ui.change, target: Picker, files: ${files}}}
        expect = {slots: {}, effects: []}`;
    expect(errorCodes(picked('[{name: "a.png", size: 3, type: "image/png"}]'))).toEqual([]);
    expect(errorCodes(picked('[{name: "a.png", size: "3", type: "image/png"}]'))).toEqual([
      "E0201",
    ]);
  });

  const property = (event: string, forAll = "{k: Int}") => `${program(
    "ui.change(Sl)",
    "n := $event.value",
    `tile Sl = slider(value=n, aria-label="s") {row: "a"}
tile Go = button(text="go") {value: b}
tile App = column(Sl, Go)`,
    "reducer go on=ui.click(Go) do= n := n + 1",
  )}
test holds =
    property-test
        for-all   = ${forAll}
        given     = {slots: {n: 0}, event: ${event}}
        invariant = run-reducer(r).run-reducer(go).slots.n >= 0`;

  it("holds a field two reducers are handed as different types to neither", () => {
    expect(errorCodes(property("{value: 3}"))).toEqual([]);
    expect(errorCodes(property("{value: 3, valeu: 3}"))).toEqual(["E0108"]);
  });

  it("asks a value that is no literal for no field but the ones it has", () => {
    expect(errorCodes(property("{el: e}", "{e: {row: Text}}"))).toEqual([]);
    expect(errorCodes(property('{el: if true then {row: "a"} else {row: "b"}}'))).toEqual([]);
    expect(errorCodes(property("{el: e}", "{e: {row: Int}}"))).toEqual(["E0201"]);
    expect(errorCodes(property("{el: e}", "{e: {rwo: Text}}"))).toEqual(["E0108"]);
  });
});
