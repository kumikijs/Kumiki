import { describe, expect, it } from "vitest";
import { codesOf, messagesOf } from "./helpers/diagnostics.ts";

const program = (tile: string, reducers = "") => `slot n     : Int  = 0
slot open  : Bool = false
slot draft : Text = ""
reducer hit on=app.start do= n := n + 1
${reducers}
tile Plain  = box(text("x"))
tile Stop   = box(text("x")) {tab-stop: true}
tile Holder = column(Stop)
tile Press   = button(text="x")
tile Presses = if open then Press else button(text="y")
tile Oops in=PanicInfo = box(text("x")) {tab-stop: true}
tile Risky error-boundary=Oops = text("ok")
tile It = ${tile}
tile App = column(It, text(n.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

const subscribed = (ev: string, tile: string, to = "It") =>
  codesOf(program(tile, `reducer heard on=ui.${ev}(${to}) do= n := n + 1`));

describe("a tile with a `tab-stop`", () => {
  const focused = ["key", "focus", "blur"];
  const stops = [
    'box(text("x")) {tab-stop: true}',
    'text("x", tab-stop=false)',
    'box(text("x")) {tab_stop: open}',
    "Stop",
    "Holder",
    "Plain {tab-stop: true}",
    "Risky",
    'scroll(input(bind=draft, aria-label="Draft")) {tab-stop: true}',
  ];

  it.each(
    focused.flatMap((ev) => stops.map((tile) => [ev, tile])),
  )("hears ui.%s in %s", (ev, tile) => {
    expect(subscribed(ev, tile)).toEqual([]);
  });

  it.each(focused)("is what ui.%s needs in one that takes no focus", (ev) => {
    expect(subscribed(ev, "Plain")).toEqual(["W0212"]);
  });

  it("leaves what does not come by the focus as it is", () => {
    expect(subscribed("click", "Stop")).toEqual(["W0212"]);
    expect(subscribed("input", "Stop")).toEqual(["W0212"]);
  });

  it.each([
    'box(text("x"), onKeyDown=hit) {tab-stop: true}',
    'box(text("x"), onFocus=hit, onBlur=hit) {tab-stop: false}',
    "Stop {onFocus: hit, onKeyDown: hit}",
    "box(Holder, onKeyDown=hit)",
    "Holder {onKeyDown: hit}",
  ])("runs the handlers in %s", (tile) => {
    expect(codesOf(program(tile))).toEqual([]);
  });

  it("hands the focus of what is in a tile to no handler of the tile", () => {
    expect(codesOf(program("Holder {onFocus: hit}"))).toEqual(["W0213"]);
    expect(codesOf(program("box(Stop, onFocus=hit)"))).toEqual(["W0213"]);
  });

  it.each([
    'box(text("x")) {tab-stop: false, auto-focus: open}',
    'box(text("x"), tab-stop=true, auto-focus=open)',
    'box(text("x")) {tab-stop: true, focus: {bg: "surface"}}',
    "Stop {auto-focus: open}",
    'Stop {focus: {bg: "surface"}}',
    "Plain {tab-stop: true, auto-focus: open}",
    'Plain {tab-stop: true, focus: {bg: "surface"}}',
    'link("x", to="/") {auto-focus: true}',
    'details(text("x"), summary="Q") {auto-focus: true, tab-stop: false}',
    'button(text="x") {tab-stop: false, auto-focus: open}',
  ])("takes the props of the focus in %s", (tile) => {
    expect(codesOf(program(tile))).toEqual([]);
  });

  it("is a Bool", () => {
    expect(codesOf(program('box(text("x")) {tab-stop: "0"}'))).toEqual(["E0201"]);
    expect(codesOf(program('Plain {tab-stop: "0"}'))).toEqual(["E0201"]);
  });

  it("has an `auto-focus` that is a Bool as well", () => {
    expect(codesOf(program('box(text("x")) {tab-stop: true, auto-focus: "yes"}'))).toEqual([
      "E0201",
    ]);
    expect(codesOf(program("Stop {auto-focus: 3}"))).toEqual(["E0201"]);
  });
});

describe("what takes the focus in another way", () => {
  it.each(["tabindex", "tab-index"])("a %s is told of `tab-stop`", (prop) => {
    expect(messagesOf(program(`box(text("x")) {${prop}: "-1"}`))).toEqual([
      `"${prop}" is no prop of box(); write "tab-stop", true for a tabindex of 0 and false for one of -1`,
    ]);
  });

  it("an `auto-focus` that nothing can take is told of it too", () => {
    expect(messagesOf(program('heading("x") {auto-focus: true}'))).toEqual([
      '"auto-focus" does nothing in heading(), which takes no focus; give it a "tab-stop" as well, ' +
        "false where the Tab key is to pass it by",
    ]);
  });

  it.each(["modal", "drawer", "popover"])("a %s has no `tab-stop`", (tile) => {
    expect(messagesOf(program(`${tile}(text("x"), open=open) {tab-stop: true}`))).toEqual([
      `"tab-stop" is no prop of ${tile}(), which the focus goes into by itself`,
    ]);
  });
});

describe("a `scroll`, at which a browser has the Tab key stop while nothing in it is such a stop", () => {
  const scrollHears = (held: string) =>
    codesOf(
      program(
        `scroll(${held}) {id: "outer"}`,
        "reducer heard on=ui.focus(It#outer) do= n := n + 1",
      ),
      { strictSelectorId: true },
    );

  it("does not take the focus with one in it", () => {
    expect(scrollHears('box(text("x")) {id: "in", tab-stop: true}')).toEqual(["E0212"]);
    expect(scrollHears('button(text="x") {id: "in"}')).toEqual(["E0212"]);
    expect(scrollHears('Plain {id: "in", tab-stop: true}')).toEqual(["E0212"]);
    expect(scrollHears('Press {id: "in"}')).toEqual(["E0212"]);
  });

  it.each([
    'box(text("x")) {id: "in", tab-stop: false}',
    'button(text="x") {id: "in", tab-stop: false}',
    'Press {id: "in", tab-stop: false}',
    'Presses {id: "in", disabled: open}',
    'Stop {id: "in", tab-stop: false}',
  ])("may with %s in it, which the Tab key passes by", (held) => {
    expect(scrollHears(held)).toEqual([]);
  });
});
