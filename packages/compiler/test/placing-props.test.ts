import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const source = (tile: string, defs = "") =>
  withApp(`slot lit : Bool = false
${defs}
tile Pane   = card(text("p"))
tile Mark   = text("p")
tile Either = if lit then Pane else Mark
tile App    = page(${tile})`);

const reported = (...of: Parameters<typeof source>) =>
  pointedDiagnosticsOf(source(...of)).map(({ code, message }) => ({ code, message }));

const idle = (prop: string, on: string) => ({
  code: "W0222",
  message: `"${prop}" places nothing in ${on}; it is a prop of what places its children, such as a row or a column`,
});

describe("a prop that places children", () => {
  it.each(
    [
      "page",
      "column",
      "stack",
      "row",
      "box",
      "card",
      "panel",
      "region",
      "form",
      "fieldset",
      "grid",
    ].map((kind) => [
      `${kind}(text("a")) {gap: "sm", gap-x: 4, align: "center", justify: "between"}`,
    ]),
  )("is taken by %s", (tile) => {
    expect(reported(tile)).toEqual([]);
  });

  it.each([
    ['text("a") {gap: "sm"}', idle("gap", "text()")],
    ['button(text="a") {align: "start"}', idle("align", "button()")],
    ['heading("a") {justify: "center"}', idle("justify", "heading()")],
    ['spinner() {gap_x: "sm"}', idle("gap_x", "spinner()")],
    ['grid(text("a")) {wrap: true}', idle("wrap", "grid()")],
    ['card(text("a")) {wrap: true}', idle("wrap", "card()")],
    ['modal(text("a"), open=lit, title="A") {gap: "sm"}', idle("gap", "modal()")],
    ['Mark {gap: "sm"}', idle("gap", "Mark, a text")],
  ])("is reported where nothing is placed by it: %s", (tile, diagnostic) => {
    expect(reported(tile)).toEqual([diagnostic]);
  });

  it.each([
    'Pane {gap: "sm"}',
    'Either {gap: "sm"}',
  ])("is taken by a tile that may be one of those: %s", (tile) => {
    expect(reported(tile)).toEqual([]);
  });

  it("is data for a reducer that reads it", () => {
    const read = "reducer keep on=ui.click(Save) do= lit := $el.gap == 1";
    const save = 'tile Save = button(text="a", gap=1)';
    expect(reported("Save", save)).toEqual([idle("gap", "button()")]);
    expect(reported("Save", `${save}\n${read}`)).toEqual([]);
  });

  it("is no style of a state where it places nothing", () => {
    const refused = { code: "W0222", message: 'a "hover" style takes no "gap"' };
    expect(reported('button(text="a") {hover: {gap: 4}}')).toEqual([refused]);
    expect(reported('card(text("a")) {hover: {gap: 4}}')).toEqual([]);
  });
});

describe("align on a tile of text", () => {
  it.each(["text", "heading", "label", "link", "markdown"])("aligns the text of a %s", (kind) => {
    const tile = (align: string) =>
      `${kind}(${kind === "link" ? 'to="/", text="a"' : '"a"'}) {align: "${align}"}`;
    for (const align of ["start", "center", "end", "justify"]) {
      expect(reported(tile(align))).toEqual([]);
    }
    expect(reported(tile("stretch"))).toEqual([
      {
        code: "W0234",
        message: `"align" of ${kind} takes no "stretch", but start / center / end, or a value of CSS text-align`,
      },
    ]);
  });
});
