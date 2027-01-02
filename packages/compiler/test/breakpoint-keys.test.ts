import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";

const LIGHT = 'theme Light = {breakpoints: {wide: "1800px"}}';
const DARK = 'theme Dark = {breakpoints: {tall: "900px", md: "700px"}}';

/** Each diagnostic of `tile` as the root of an app, and the key it points at. */
const reported = (tile: string, themes = "", clause = "") =>
  pointedDiagnosticsOf(`slot lit : Bool = false
slot n   : Int  = 2
tile Pane = column(text("p"))
tile Root = ${tile}
${themes}
app A caps=[] routes={"/" -> Root, "/404" -> Root} init=[] ${clause}
`).map(({ code, message, text }) => ({
    code,
    message,
    at: text.match(/^(?:"[^"]*"|[\w-]+)/)?.[0],
  }));

const unknown = (key: string, prop: string, near?: string, keys = "base / sm / md / lg / xl") => ({
  code: "W0235",
  message: `"${key}" is no breakpoint, so "${prop}" never has its value: the keys are ${keys}${near ? `; did you mean "${near}"?` : ""} (see docs/spec/style.md)`,
  at: key,
});

describe("the keys of a prop's value for each breakpoint", () => {
  it.each([
    ['grid(text("a")) {cols: {base: 1, mdd: 2}}', unknown("mdd", "cols", "md")],
    ['grid(text("a")) {rows: {base: 1, large: 2}}', unknown("large", "rows")],
    ['row(text("a")) {gap: {bse: "sm"}}', unknown("bse", "gap", "base")],
    ['box(text("a")) {max-w: {base: 100, xxl: 200}}', unknown("xxl", "max-w", "xl")],
    ['text("a") {bold: {base: true, mdd: lit}}', unknown("mdd", "bold", "md")],
    ['scroll(text("a")) {max-height: {base: 1, mdd: 2}}', unknown("mdd", "max-height", "md")],
    ['row(text("a")) {hidden: {base: true, mdd: false}}', unknown("mdd", "hidden", "md")],
    ['row(text("a")) {hover: {pad: {base: "sm", mdd: "md"}}}', unknown("mdd", "pad", "md")],
    ['Pane {gap: if lit then {mdd: "sm"} else "md"}', unknown("mdd", "gap", "md")],
  ])("are reported where no theme has it: %s", (tile, report) => {
    expect(reported(tile)).toEqual([report]);
  });

  it("are pointed at where they are written as texts", () => {
    expect(reported('row(text("a")) {gap: {"base": "sm", "mdd": "md"}}')).toEqual([
      { ...unknown("mdd", "gap", "md"), at: '"mdd"' },
    ]);
  });

  it.each([
    ["the built-in ones", "{base: 1, sm: 1, md: 2, lg: 3, xl: 4}", "", ""],
    ["one a theme adds", "{base: 1, wide: 2}", LIGHT, ""],
    ["one of several themes adds", "{base: 1, tall: 2}", `${LIGHT}\n${DARK}`, "theme=Light"],
  ])("may be %s", (_, cols, themes, clause) => {
    expect(reported(`grid(text("a")) {cols: ${cols}}`, themes, clause)).toEqual([]);
  });

  it("list the ones of every theme", () => {
    const keys = "base / sm / md / lg / xl / wide / tall";
    expect(reported('row(text("a")) {gap: {wid: "sm"}}', `${LIGHT}\n${DARK}`)).toEqual([
      unknown("wid", "gap", "wide", keys),
    ]);
  });

  it.each([
    ["a style block", 'box(text("a")) {style: {color: "red"}}'],
    ["a map a tile takes as an attribute", 'box(text("a")) {aria: {expanded: "true"}}'],
    ["a map of what a tile keeps as data", "Pane {cols: {base: 1, mdd: 2}}"],
    ["a map of parameters", 'link("a", to="/404", query={"page": "2"})'],
  ])("are not looked for in %s", (_, tile) => {
    expect(reported(tile)).toEqual([]);
  });
});
