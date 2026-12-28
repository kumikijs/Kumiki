import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { renderedRoot } from "./helpers/module.ts";

/** `tile` beside tiles that render a box, a button and either, and a reducer that runs `body`. */
const program = (tile: string, body = 'picked := "x"') => `slot picked : Text = ""
slot on-it : Bool = false
fn look(b: Bool) -> {bg: Text} = {bg: if b then "danger" else "primary"}
tile Card = box(text("card"))
tile Save = button(text="Save")
tile Either = if on-it then Card else Save
reducer pick on=ui.click(Go) do= ${body}
tile Go = button(text="go")
tile Root = column(Go, ${tile})
app A caps=[] routes={"/" -> Root, "/404" -> Root} init=[]
`;

const reported = (...of: Parameters<typeof program>) =>
  pointedDiagnosticsOf(program(...of)).map(({ code, message, text }) => ({
    code,
    message,
    at: text.match(/^(?:"[^"]*"|\{\}|[\w-]+)/)?.[0],
  }));

const unreached = (what: string, state: string, takers: string) => ({
  code: "W0222",
  message: `${what} is never in the state "${state}", so its style is never used; it is a state of ${takers} (see docs/spec/style.md)`,
  at: state,
});
const CONTROLS = "button / input / textarea / check / radio / select / slider / switch / editable";

describe("the style of a state", () => {
  it.each([
    [
      "the pressed and the pointed-at state, on any tile",
      'image(src="/a", alt="") {hover: {bg: "surface"}, active: {bg: "muted"}}',
    ],
    ["`focus`, where the tile takes it", 'button(text="a") {focus: {shadow: "md"}}'],
    [
      "`focus`, where the tile wraps what takes it",
      'details(text("a"), summary="b") {focus: {shadow: "md"}}',
    ],
    ["`disabled` on a control", 'button(text="a") {disabled: {bg: "muted"}}'],
    [
      "`disabled` beside the control's own",
      'button(text="a", disabled=on-it) {disabled: {bg: "muted"}}',
    ],
    [
      "`disabled` the other way round",
      'button(text="a", disabled={bg: "muted"}) {disabled: on-it}',
    ],
    ["a branch of blocks", 'button(text="a") {disabled: if on-it then {bg: "muted"} else {}}'],
    ["`checked` on a box", 'check(value=on-it, label="a") {checked: {bg: "primary"}}'],
    [
      "`selected` on a bound radio",
      'radio(group="g", label="a", bind=picked, value="a") {selected: {bg: "primary"}}',
    ],
    [
      "`checked` and `selected` on a radio",
      'radio(group="g", label="a", selected=on-it) {selected: {bg: "primary"}, checked: {pad: "md"}}',
    ],
    ["a computed block", 'button(text="a") {hover: look(on-it)}'],
    ["a style block in it", 'button(text="a") {hover: {style: {opacity: 0.5}}}'],
    ["the emphasis of a text", 'text("a") {hover: {bold: true, italic: false}}'],
    ["either spelling of a prop in it", 'button(text="a") {hover: {pad-x: "md", pad_y: "md"}}'],
    ["a call site one of whose roots can be in it", 'Either {focus: {bg: "muted"}}'],
  ])("is taken: %s", (_, tile) => {
    expect(reported(tile)).toEqual([]);
  });

  it.each([
    ["box()", 'box(text("a")) {disabled: {bg: "muted"}}', "disabled", CONTROLS],
    ["button()", 'button(text="a") {checked: {bg: "muted"}}', "checked", "check / radio / switch"],
    ["check()", 'check(value=on-it, label="a") {selected: {bg: "muted"}}', "selected", "radio"],
    ["Card, a box,", 'Card {disabled: {bg: "muted"}}', "disabled", CONTROLS],
  ])("is reported where the tile cannot be in it: %s", (what, tile, state, takers) => {
    expect(reported(tile)).toEqual([unreached(what, state, takers)]);
  });

  it("is reported there though a reducer reads the prop, which it is no value of", () => {
    const tile = 'box(text("a")) {disabled: {bg: "muted"}}';
    expect(reported(tile, "picked := $el.disabled")).toEqual([
      unreached("box()", "disabled", CONTROLS),
    ]);
  });

  it.each([
    ["shaddow", '; did you mean "shadow"?', 'button(text="a") {hover: {shaddow: "md"}}'],
    ["transition", "", 'button(text="a") {hover: {transition: "fade"}}'],
    ["size", "", 'icon(name="check") {hover: {size: "lg"}}'],
    ["bold", "", 'heading("a") {hover: {bold: true}}'],
    ["h", "", "skeleton() {hover: {h: 4}}"],
    ["hidden", "", 'box(text("a")) {hover: {hidden: true}}'],
  ])("reports a prop it does not read: %s", (prop, hint, tile) => {
    expect(reported(tile)).toMatchObject([
      {
        code: "W0222",
        message: `a "hover" style takes no "${prop}"${hint} (see docs/spec/style.md)`,
      },
    ]);
  });

  it.each([
    ["Text", 'button(text="a", hover="danger")', "hover", '"danger"'],
    ["Bool", 'check(checked=on-it, label="a")', "checked", "on-it"],
    ["Int", 'button(text="a") {active: if on-it then {} else 3}', "active", "3"],
  ])("is refused as no block: a %s", (type, tile, state, at) => {
    expect(reported(tile)).toEqual([
      {
        code: "E0201",
        message: `Expected a block of style props for the state "${state}" but got ${type}`,
        at,
      },
    ]);
  });

  it.each([
    "check",
    "switch",
    "radio",
  ])("is refused as no block on a %s whose own `checked` a reducer reads", (tile) => {
    const written = `${tile}(checked=on-it, aria-label="a")`;
    for (const body of ["on-it := $event.checked", "on-it := $el.checked"]) {
      expect(reported(written, body)).toEqual([
        {
          code: "E0201",
          message: 'Expected a block of style props for the state "checked" but got Bool',
          at: "on-it",
        },
      ]);
    }
  });

  it("is held to its values in a style block", () => {
    expect(reported('button(text="a") {hover: {style: {opacity: on-it}}}')).toMatchObject([
      { code: "E0201", at: "on-it" },
    ]);
  });
});

describe("a prop named as a state is", () => {
  it.each([
    ["a user tile's call site", "Card {active: on-it, checked: on-it, selected: on-it}", undefined],
    [
      "a builtin a reducer reads it off",
      'row(text("a")) {active: on-it}',
      'picked := if $el.active then "a" else "b"',
    ],
  ])("is data: at %s", (_, tile, body) => {
    expect(reported(tile, body)).toEqual([]);
  });

  it("is the control's `Bool` where it is no block", () => {
    expect(reported('button(text="a") {disabled: if on-it then {bg: "muted"} else true}')).toEqual([
      { code: "E0201", message: "Expected Bool but got {bg: Text}", at: undefined },
    ]);
  });
});

describe("what a control is handed", () => {
  type Node = { children: Node[]; props: Record<string, unknown> };

  it("is its `Bool` and the state's style as two props, and the first alone on $el", async () => {
    const { children } = await renderedRoot<Node>(
      program(
        'button(disabled=on-it, onClick=pick) {disabled: {bg: "muted"}, hover: {bg: "danger"}, aria-label: "a"}',
      ),
    );
    expect(children[1]?.props).toEqual({
      onClick: expect.anything(),
      disabled: false,
      ":disabled": { bg: "muted" },
      ":hover": { bg: "danger" },
      aria: { "aria-label": "a" },
      el: { disabled: false, aria: { "aria-label": "a" } },
    });
  });

  it.each([
    ["a Bool", "lit", { ":active": { bg: "muted" }, el: { active: true } }],
    ["an Option", "picked", { ":active": { bg: "muted" }, el: { active: { _tag: "None" } } }],
    ["a List", "all", { ":active": { bg: "muted" }, el: { active: [] } }],
    ["a block", '{bg: "danger"}', { ":active": { bg: "danger" } }],
  ])("keeps the root's style under a call site's data of the name, %s", async (_, value, want) => {
    const { props } = await renderedRoot<Node>(
      `slot lit : Bool = true
slot picked : Option(Text) = None
slot all : List(Text) = []
reducer pick on=ui.click(Row) do= lit := false
tile Row = button(text="a") {active: {bg: "muted"}}
tile Root = Row {active: ${value}}
app A caps=[] routes={"/" -> Root, "/404" -> Root} init=[]
`,
    );
    expect(props).toMatchObject(want);
  });

  it("keeps the root's `Bool` under a call site's style", async () => {
    const { props } = await renderedRoot<Node>(
      `slot busy : Bool = true
reducer save on=ui.click(Save) do= busy := false
tile Save = button(text="a", disabled=busy)
tile Root = Save {disabled: {bg: "muted"}}
app A caps=[] routes={"/" -> Root, "/404" -> Root} init=[]
`,
    );
    expect(props).toMatchObject({
      disabled: true,
      ":disabled": { bg: "muted" },
      el: { disabled: true },
    });
  });
});
