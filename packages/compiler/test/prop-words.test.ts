import { describe, expect, it } from "vitest";
import { WORD_PROPS } from "../src/builtin-props.ts";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const source = (tile: string) =>
  withApp(`slot lit   : Bool = false
slot place : Text = "middle"
slot n     : Int  = 1
slot each  : {base: Text, md: Text} = {base: "start", md: "nowhere"}
slot sizes : {base: Int, md: Int} = {base: 1, md: 2}
tile Pane   = column(text("p"))
tile Layer  = overlay(text("p"), text("q"))
tile Bone   = skeleton(kind="box")
tile Note   = toast(text="p")
tile Either = if lit then row(text("p")) else overlay(text("p"), text("q"))
tile App    = ${tile}`);

/** Each diagnostic of `tile`, with the literal or the name it points at. */
const reported = (tile: string) =>
  pointedDiagnosticsOf(source(tile)).map(({ code, message, text }) => ({
    code,
    message,
    at: text.match(/^(?:"[^"]*"|[\w.]+)/)?.[0],
  }));

const refused = (of: string, word: string, takes: string, near?: string) => ({
  code: "W0234",
  message: `${of} takes no "${word}", but ${takes}${near ? `; did you mean "${near}"?` : ""}`,
  at: `"${word}"`,
});
const mistyped = (message: string, at: string) => ({ code: "E0201", message, at });

const ALIGN = "start / center / end / stretch / baseline, or a value of CSS align-items";
const JUSTIFY =
  "start / center / end / between / around / evenly, or a value of CSS justify-content";
const SIDES = "top / bottom / left / right";
const PLACES = "top / top-end / bottom / bottom-end / left / left-end / right / right-end";
const CORNERS = `center / ${SIDES} / top-left / top-right / bottom-left / bottom-right`;

describe("a prop that takes a word of a list", () => {
  it.each([
    [
      'column(text("a")) {align: "centre"}',
      refused('"align" of column', "centre", ALIGN, "center"),
    ],
    ['row(text("a")) {justify: "middle"}', refused('"justify" of row', "middle", JUSTIFY)],
    [
      'row(text("a")) {justify: "space-betwen"}',
      refused('"justify" of row', "space-betwen", JUSTIFY, "space-between"),
    ],
    [
      'scroll(text("a"), direction="both")',
      refused('"direction" of scroll', "both", "vertical / horizontal"),
    ],
    [
      'divider(orientation="vertcal")',
      refused('"orientation" of divider', "vertcal", "horizontal / vertical", "vertical"),
    ],
    [
      'tooltip(text("a"), text="hi", placement="middle")',
      refused('"placement" of tooltip', "middle", SIDES),
    ],
    [
      'popover(text("a"), open=lit, placement="botom")',
      refused('"placement" of popover', "botom", PLACES, "bottom"),
    ],
    ['drawer(text("a"), side="top", open=lit)', refused('"side" of drawer', "top", "left / right")],
    [
      'toast(text="a", kind="warning")',
      refused('"kind" of toast', "warning", "info / success / warn / error"),
    ],
    ['skeleton(kind="round")', refused('"kind" of skeleton', "round", "box / text / circle")],
    [
      'image(src="/a.png", alt="a", loading="lasy")',
      refused('"loading" of image', "lasy", "lazy / eager", "lazy"),
    ],
    [
      'overlay(text("a"), text("b")) {align: "topright"}',
      refused('"align" of overlay', "topright", CORNERS, "top-right"),
    ],
  ])("warns of another: %s", (tile, report) => {
    expect(reported(tile)).toEqual([report]);
  });

  it.each([
    ["in a branch", 'row(text("a")) {align: if lit then "center" else "middle"}', "row"],
    ["at a breakpoint", 'row(text("a")) {align: {base: "center", md: "middle"}}', "row"],
    ["in the block of a state", 'row(text("a")) {hover: {align: "middle"}}', "row"],
    ["at the call of a tile it styles", 'Pane {align: "middle"}', "column"],
  ])("warns of one %s", (_, tile, kind) => {
    expect(reported(tile)).toEqual([refused(`"align" of ${kind}`, "middle", ALIGN)]);
  });

  it("warns at the call of a tile that renders two kinds only of what neither takes", () => {
    expect(reported('column(Either {align: "stretch"}, Either {align: "top-left"})')).toEqual([]);
    expect(reported('Either {align: "middle"}')).toEqual([
      refused('"align" of row', "middle", ALIGN),
    ]);
  });

  it.each(
    WORD_PROPS.flatMap(({ prop, tiles = ["row"], words, css }) =>
      tiles.flatMap((tile) =>
        [...words, ...(css?.words ?? [])].map((word) => [tile, prop, word] as const),
      ),
    ),
  )("takes each word of the list: %s, %s: %s", (tile, prop, word) => {
    const first = { image: 'src="/a.png", alt="a", ', error: "field=place, " }[tile] ?? "";
    expect(reported(`${tile}(${first}${prop}="${word}")`)).toEqual([]);
  });

  it.each([
    ["a CSS function", 'row(text("a")) {align: "var(--line)"}'],
    ["a CSS value of two words", 'row(text("a")) {justify: "safe center"}'],
    ["a word CSS reads for any property", 'row(text("a")) {align: "inherit"}'],
    ["a CSS value in capitals", 'row(text("a")) {align: "Center"}'],
    ["nothing", 'drawer(text("a"), side="", open=lit)'],
    [
      "a text known as it runs",
      'row(text(place)) {align: place, justify: if lit then place else "end"}',
    ],
    ["a record of texts known as it runs", "row(text(place)) {align: each}"],
    ["a word a tile keeps as data", 'Note {kind: "warning"}'],
  ])("takes %s", (_, tile) => {
    expect(reported(tile)).toEqual([]);
  });

  it.each([
    ['row(text("a")) {wrap: "wrap"}', mistyped("Expected Bool but got Text", '"wrap"')],
    ['row(text("a")) {wrap: {base: true, md: n}}', mistyped("Expected Bool but got Int", "n")],
    ['row(text("a")) {hover: {wrap: n}}', mistyped("Expected Bool but got Int", "n")],
    ['row(text("a")) {align: n}', mistyped("Expected Text but got Int", "n")],
    [
      'row(text("a")) {justify: sizes}',
      mistyped("Expected Text but got {base: Int, md: Int}", "sizes"),
    ],
    ['overlay(text("a"), text("b")) {align: n}', mistyped("Expected Text but got Int", "n")],
    ["skeleton(kind=n)", mistyped("Expected Text but got Int", "n")],
    ['drawer(text("a"), side=n, open=lit)', mistyped("Expected Text but got Int", "n")],
  ])("is held to its type: %s", (tile, report) => {
    expect(reported(tile)).toEqual([report]);
  });
});
