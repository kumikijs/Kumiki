import { BUILTIN_TILES } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { type CheckOptions, checkSource, textAt } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `type Glyph = Dot | Ring
slot n    : Int  = 42
slot name : Text = "Close"
slot flag : Bool = true
tile Named = button(text="x")`;

/** Each diagnostic of `home`, the one child of `App`, as `[code message, the text it points at]`. */
function pointed(home: string, opts?: CheckOptions): [string, string][] {
  const src = withApp(`${DEFS}\ntile App = column(${home})`);
  return checkSource(src, opts).map((e) => [`${e.code} ${e.message}`, textAt(src, e.pos)]);
}

const strict = (home: string) => pointed(home, { strictA11y: true });

/** The text a diagnostic at `value` points at: `home` from there on, and the column's `)`. */
const from = (home: string, value: string) => `${home.slice(home.lastIndexOf(value))})`;

describe("an aria-label, or an image's alt, that is no Text", () => {
  it.each([
    ["button(aria-label=42)", "42", "Int"],
    ["button() {aria-label: 42}", "42", "Int"],
    ["button(aria-label=Dot)", "Dot", 'variant "Dot"'],
    ["button() {aria-label: Dot}", "Dot", 'variant "Dot"'],
    ['link(to="/", aria-label=Dot)', "Dot", 'variant "Dot"'],
    ['link(to="/") {aria-label: n}', "n", "Int"],
    ['image(src="a.png", alt=42)', "42", "Int"],
    ['image(src="a.png") {alt: Dot}', "Dot", 'variant "Dot"'],
    ['image(src="a.png", alt=n)', "n", "Int"],
    ['text("x", aria-label=n)', "n", "Int"],
    ['button(aria-label=if flag then "Open" else 1)', "1", "Int"],
    ['button(aria-label="Close") {aria-label: Dot}', "Dot", 'variant "Dot"'],
    ["Named {aria-label: Dot}", "Dot", 'variant "Dot"'],
    ["Named(aria-label=42)", "42", "Int"],
    // A tag no type declares is judged as any variant is, so it is this one report and no E0116.
    ["button() {aria-label: Nope}", "Nope", 'variant "Nope"'],
  ])("is E0201 at the value, and still names the element: %s", (home, value, got) => {
    expect(strict(home)).toEqual([[`E0201 Expected Text but got ${got}`, from(home, value)]]);
  });

  it("is an undefined name when it names nothing, and nothing else", () => {
    expect(strict("button(aria-label=nope)").map(([summary]) => summary.slice(0, 5))).toEqual([
      "E0103",
    ]);
  });
});

describe("an aria-label, or an image's alt, that is a Text", () => {
  it.each([
    "button(aria-label=name)",
    "button() {aria-label: name}",
    'button(aria-label="")',
    'button(aria-label=if flag then "Open" else "Close")',
    'link(to="/", aria-label=name)',
    'image(src="a.png", alt="")',
    'image(src="a.png") {alt: name}',
    'image(src="a.png", alt=if flag then "On" else "Off")',
    'text("x", aria-label="n is " + n.show)',
    "Named {aria-label: name}",
  ])("passes: %s", (home) => {
    expect(strict(home)).toEqual([]);
  });
});

describe("aria-label on every builtin tile", () => {
  /** What a builtin needs written before it checks clean. */
  const NEEDS: Record<string, string> = { error: "field=name" };

  const spellings = (tile: string, value: string) => {
    const needs = NEEDS[tile] === undefined ? [] : [NEEDS[tile]];
    return [
      `${tile}(${[...needs, `aria-label=${value}`].join(", ")})`,
      `${tile}(${needs.join(", ")}) {aria-label: ${value}}`,
    ];
  };

  it.each([...BUILTIN_TILES])("%s holds it to Text in either spelling", (tile) => {
    for (const home of spellings(tile, "flag")) {
      expect(pointed(home)).toEqual([["E0201 Expected Text but got Bool", from(home, "flag")]]);
    }
    for (const home of spellings(tile, "name")) expect(pointed(home)).toEqual([]);
  });
});
