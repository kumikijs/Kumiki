import { describe, expect, it } from "vitest";
import { codesOf, messagesOf } from "./helpers/diagnostics.ts";

const program = (tile: string) => `slot n    : Int  = 0
slot draft : Text = ""
slot open  : Bool = false
reducer hit on=app.start do= n := n + 1
tile Field  = input(bind=draft)
tile Plain  = box(text("x"))
tile Framed = box(Field)
tile Either = if open then text("a") else Field
tile Faq    = details(summary="Q", text("a"))
tile Fields = row(for x in ["a", "b"] input(value=x))
tile Dialog = column(modal(Field, open=open))
tile Oops in=PanicInfo = button(text="Retry")
tile Risky error-boundary=Oops = text("ok")
tile Shell  = column(route-outlet())
tile Outlet = route-outlet()
tile App = column(${tile}, text(n.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

const TARGETS = {
  focus: "button / editable / input / link / scroll / select / slider / textarea / video",
  key: "button / check / editable / input / link / radio / select / slider / switch / textarea / video",
};

describe.each([
  ["onFocus", "focus"],
  ["onBlur", "blur"],
])("%s", (handler, ev) => {
  const dropped = (tile: string, because: string) =>
    `"${handler}" on ${tile}() is dropped — ${because}. Put it on ${TARGETS.focus}, or on a tile with a "tab-stop", or subscribe ` +
    `with a reducer's on=ui.${ev}(<Tile>) on a tile that takes focus itself`;
  const noFocus = (kinds: string) =>
    `${kinds} takes no focus, and the "${ev}" of a tile inside it does not bubble to it`;

  it.each([
    [`text("x", ${handler}=hit)`, dropped("text", "a text takes no focus")],
    [`box(text("x"), ${handler}=hit)`, dropped("box", noFocus("a box"))],
    [`box(Field, ${handler}=hit)`, dropped("box", noFocus("a box"))],
    [`form(Field) {${handler}: hit}`, dropped("form", noFocus("a form"))],
    [
      `Plain(${handler}=hit)`,
      dropped(
        "Plain",
        `Plain renders nothing at its root where "${ev}" reaches it: ${noFocus("a box")} ` +
          "(observed at its root: box)",
      ),
    ],
    [
      `Framed(${handler}=hit)`,
      dropped(
        "Framed",
        `Framed renders nothing at its root where "${ev}" reaches it: ${noFocus("a box")} ` +
          "(observed at its root: box)",
      ),
    ],
    [`route-outlet(${handler}=hit)`, dropped("route-outlet", noFocus("a route-outlet"))],
    [
      `Outlet(${handler}=hit)`,
      dropped(
        "Outlet",
        `Outlet renders nothing at its root where "${ev}" reaches it: ` +
          `${noFocus("a route-outlet")} (observed at its root: route-outlet)`,
      ),
    ],
  ])("is reported in %s", (tile, message) => {
    expect(messagesOf(program(tile))).toEqual([message]);
  });

  it.each([
    `input(bind=draft, ${handler}=hit)`,
    `scroll(text("x"), ${handler}=hit)`,
    `Field(${handler}=hit)`,
    `Either(${handler}=hit)`,
  ])("is not reported in %s, whose element may take focus", (tile) => {
    expect(messagesOf(program(tile))).toEqual([]);
  });
});

describe("onKeyDown", () => {
  const dropped = (tile: string, kinds: string) =>
    `"onKeyDown" on ${tile}() is dropped — ${tile} renders nothing that takes focus, so no key is ` +
    `pressed in it (observed in it: ${kinds}). Put it on ${TARGETS.key}, or on a tile with a "tab-stop", or subscribe with a ` +
    "reducer's on=ui.key(<Tile>) on a tile that takes focus itself";

  it.each([
    ['text("x", onKeyDown=hit)', dropped("text", "text")],
    ['box(row(text("x")), onKeyDown=hit)', dropped("box", "box, row, text")],
    ["box(Plain) {onKeyDown: hit}", dropped("box", "box, text")],
    ["Plain(onKeyDown=hit)", dropped("Plain", "box, text")],
  ])("is reported in %s", (tile, message) => {
    expect(messagesOf(program(tile))).toEqual([message]);
  });

  it.each([
    "Field(onKeyDown=hit)",
    "box(Field, onKeyDown=hit)",
    "Framed(onKeyDown=hit)",
    "row(check(bind=open), onKeyDown=hit)",
    "Either(onKeyDown=hit)",
    "box(Fields, onKeyDown=hit)",
    "Dialog(onKeyDown=hit)",
    "Faq(onKeyDown=hit)",
    'scroll(text("x"), onKeyDown=hit)',
    "box(Risky, onKeyDown=hit)",
    "Shell(onKeyDown=hit)",
    "route-outlet(onKeyDown=hit)",
  ])("is not reported in %s, which holds something that may take focus", (tile) => {
    expect(messagesOf(program(tile))).toEqual([]);
  });
});

describe("a handler on a tile whose content a name that is no tile hides", () => {
  const MIXED = "tile Mix = if open then box(Field) else Feild";

  it.each([
    ["a mistyped child", "", "box(Feild, onKeyDown=hit)", ["E0105"]],
    ["an uncalled builtin", "", "box(input, onKeyDown=hit)", ["E0128"]],
    ["a mistyped child, deeper in", "", "box(row(Feild), onKeyDown=hit)", ["E0105"]],
    ["one in a tile it places", "tile In = row(Feild)", "box(In, onKeyDown=hit)", ["E0105"]],
    [
      "a fallback it places",
      'tile In error-boundary=Opps = text("ok")',
      "box(In, onKeyDown=hit)",
      ["E0105"],
    ],
    ["a branch of its root, for onFocus", MIXED, "Mix(onFocus=hit)", ["E0105"]],
    ["a branch of its root, for onBlur", MIXED, "Mix(onBlur=hit)", ["E0105"]],
    ["a branch of its root, for onClick", MIXED, "Mix(onClick=hit)", ["E0105"]],
  ])("is not reported beside %s", (_, defs, tile, codes) => {
    expect(codesOf(`${defs}\n${program(tile)}`)).toEqual(codes);
  });

  it.each([
    ["onFocus, which only the root hears", "box(Feild, onFocus=hit)"],
    ["onClick, which is merged onto the root", "box(Feild, onClick=hit)"],
  ])("is reported beside a mistyped child for %s", (_, tile) => {
    expect(codesOf(program(tile)).sort()).toEqual(["E0105", "W0213"]);
  });
});
