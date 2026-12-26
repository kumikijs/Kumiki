import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";

/** `tile` as the root of an app, beside the tiles in `defs`. */
const program = (tile: string, defs = "") => `slot s : Text = ""
slot n : Float = 0
slot b : Bool = false
fn opts() -> List({label: Text, value: Text}) = [{label: "A", value: "a"}]
${defs}
tile Root = ${tile}
app A caps=[] routes={"/" -> Root, "/404" -> Root} init=[]
`;

const reported = (...of: Parameters<typeof program>) =>
  pointedDiagnosticsOf(program(...of), { strictA11y: true }).map(({ code, message, text }) => ({
    code,
    message,
    at: text.match(/^\w+/)?.[0],
  }));

const BY_LABEL = "an aria-label, or an id that a label {for: …} names";
const unnamed = (tile: string, how = BY_LABEL) => ({
  code: "E0706",
  message: `${tile} must have ${how}`,
  at: tile,
});

describe("a control nothing names", () => {
  it.each([
    ["input(bind=s)", "input", BY_LABEL],
    ["textarea(bind=s)", "textarea", BY_LABEL],
    ["select(bind=s, options=opts())", "select", BY_LABEL],
    ["slider(bind=n)", "slider", BY_LABEL],
    ["check(bind=b)", "check", "a label or an aria-label"],
    ['radio(group="g", value="a")', "radio", "a label or an aria-label"],
    ["switch(bind=b)", "switch", "an aria-label"],
  ])("is reported: %s", (tile, name, how) => {
    expect(reported(tile)).toEqual([unnamed(name, how)]);
  });

  it.each([
    ["a placeholder", 'input(bind=s, placeholder="Name")'],
    ["a text beside it", 'row(text("Name"), input(bind=s))'],
    [
      "an id no label names",
      'row(label(text="Name") {for: "nick"}, input(bind=s, id="name"), text("n") {id: "nick"})',
    ],
    ["an aria map that names nothing", "input(bind=s) {aria: {invalid: true}}"],
  ])("is reported with %s", (_, tile) => {
    expect(reported(tile)).toEqual([unnamed("input")]);
  });

  it("is reported with a type that a label names in one of its branches", () => {
    expect(reported('input(type=if b then "submit" else "password", value=s)')).toEqual([
      unnamed("input"),
    ]);
  });

  // The `id` is on the wrapping `<label>`, which another label's `for` names to no effect.
  it("is reported on a wrapped control whose id a label names", () => {
    expect(reported('row(label(text="Dark") {for: "dark"}, switch(bind=b) {id: "dark"})')).toEqual([
      unnamed("switch", "an aria-label"),
    ]);
  });

  it("is reported where a call site writes no name", () => {
    expect(reported('Field {class: "wide"}', "tile Field = input(bind=s)")).toEqual([
      unnamed("input"),
    ]);
  });

  it("is reported below the root its tile's call site merges onto", () => {
    expect(reported('Field {aria-label: "Name"}', "tile Field = row(input(bind=s))")).toEqual([
      unnamed("input"),
    ]);
  });

  it("is not reported without the option", () => {
    expect(pointedDiagnosticsOf(program("input(bind=s)"))).toEqual([]);
  });
});

describe("a control something names, or may", () => {
  it.each([
    ["an aria-label argument", 'input(bind=s, aria-label="Name")'],
    ["an aria-label prop", 'switch(bind=b) {aria-label: "Dark"}'],
    ["an aria-labelledby", 'row(text("Name") {id: "t"}, input(bind=s) {aria-labelledby: "t"})'],
    ["an aria map", 'input(bind=s) {aria: {label: "Name"}}'],
    ["a check's label", 'check(bind=b, label="Done")'],
    ["a radio's label", 'radio(group="g", value="a") {label: "A"}'],
    ["a label that names its id", 'row(label(text="Name") {for: "n"}, input(bind=s, id="n"))'],
    ["a computed id", "input(bind=s, id=s)"],
    ["a computed for", 'row(label(text="Name") {for: s}, input(bind=s, id="n"))'],
    ["a computed aria map", 'input(bind=s) {aria: {"" + s: s}}'],
    ["a type no label names", 'row(input(type="hidden", value=s), input(type="submit"))'],
    [
      "a type no label names in any branch",
      'input(type=if b then "submit" else "button", value=s)',
    ],
    ["a computed type", "input(type=s, value=s)"],
  ])("is not reported: %s", (_, tile) => {
    expect(reported(tile)).toEqual([]);
  });

  it.each([
    ["the call site", 'Field {aria-label: "Name"}'],
    ["the call site's id", 'row(label(text="Name") {for: "n"}, Field(id="n"))'],
    ["a call site further up", 'Outer {aria-label: "Name"}'],
  ])("is not reported where %s names it", (_, tile) => {
    const defs = "tile Field = when(true, input(bind=s))\ntile Outer = Field";
    expect(reported(tile, defs)).toEqual([]);
  });

  it("is not reported where the call site names the fallback that renders in its tile's place", () => {
    const defs = `tile Last  = input(value=s)
tile Plain error-boundary=Last = input(value=s)
tile Field error-boundary=Plain = input(bind=s)
tile City = Field`;
    expect(reported('City {aria-label: "City"}', defs)).toEqual([]);
  });
});
