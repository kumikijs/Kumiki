import { BUILTIN_TILES } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { type CheckOptions, checkSource, textAt } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const DEFS = `type Glyph = Dot | Ring
type Label = Text
type Tag = nominal Text where nonempty
slot n     : Int  = 42
slot name  : Text = "Close"
slot flag  : Bool = true
slot g     : Glyph = Dot
slot lbl   : Label = "Close"
slot short : Text where len-lt(10) = "Close"
slot tag   : Tag = "Close"
slot rec   : {title: Text} = {title: "Close"}
slot names : List(Text) = ["Close"]
slot rows  : List({title: Text}) = [{title: "Close"}]
slot maybe : Option(Text) = None
fn caption(k: Int) -> Text = "n is " + k.show
tile Named  = button(text="x")
tile Pic    = image(src="a.png", alt="x")
tile Framed = Pic
tile Either = if flag then image(src="a.png", alt="x") else text("x")
tile Box    = column(text("x"))`;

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
    ['button(aria-label=match g with | Dot -> "Open" | Ring -> 1)', "1", "Int"],
    ["button(aria-label=let k = 1 in k)", "k", "Int"],
    ['button(aria-label="Close") {aria-label: Dot}', "Dot", 'variant "Dot"'],
    ["Named {aria-label: Dot}", "Dot", 'variant "Dot"'],
    ["Named(aria-label=42)", "42", "Int"],
    // At a user tile's call site an `alt` replaces its root's, so where that root is an image
    // it is the image's name, and the image drops one that is no Text.
    ["Pic {alt: 42}", "42", "Int"],
    ["Pic(alt=Dot)", "Dot", 'variant "Dot"'],
    ["Framed(alt=n)", "n", "Int"],
    ["Either {alt: Dot}", "Dot", 'variant "Dot"'],
  ])("is E0201 at the value, and still names the element: %s", (home, value, got) => {
    expect(strict(home)).toEqual([[`E0201 Expected Text but got ${got}`, from(home, value)]]);
  });

  // `Text` names no tags, so a tag no union declares is left to the undefined-variant report.
  it("is the undefined variant alone when it is a tag no union declares", () => {
    const home = "button() {aria-label: Nope}";
    expect(strict(home)).toEqual([
      ['E0116 Reference to undefined variant "Nope" — did you mean "None"?', from(home, "Nope")],
    ]);
  });

  it("is an undefined name when it names nothing, and nothing else", () => {
    expect(strict("button(aria-label=nope)").map(([summary]) => summary.slice(0, 5))).toEqual([
      "E0103",
    ]);
  });

  it.each([
    "Undefined(aria-label=42)",
    "Undefined() {aria-label: 42}",
  ])("is E0201 at the value of a tile no definition names, beside its E0105: %s", (home) => {
    expect(strict(home)).toEqual([
      ['E0105 Reference to undefined tile "Undefined"', `${home})`],
      ["E0201 Expected Text but got Int", from(home, "42")],
    ]);
  });
});

describe("an aria-label, or an image's alt, that is a Text", () => {
  it.each([
    "button(aria-label=name)",
    "button() {aria-label: name}",
    'button(aria-label="")',
    'button(aria-label=if flag then "Open" else "Close")',
    'button(aria-label=match g with | Dot -> "Open" | Ring -> "Close")',
    'button(aria-label=let k = "Close" in k)',
    "button(aria-label=lbl)",
    "button(aria-label=short)",
    "button(aria-label=tag)",
    "button(aria-label=caption(n))",
    "button(aria-label=rec.title)",
    'button(aria-label=maybe.get-or(""))',
    "column(for s in names button(aria-label=s) {key: s})",
    "column(for row in rows button(aria-label=row.title) {key: row.title})",
    'link(to="/", aria-label=name)',
    'image(src="a.png", alt="")',
    'image(src="a.png") {alt: name}',
    'image(src="a.png", alt=if flag then "On" else "Off")',
    'text("x", aria-label="n is " + n.show)',
    "Named {aria-label: name}",
    "Pic {alt: name}",
    "Framed(alt=tag)",
  ])("passes: %s", (home) => {
    expect(strict(home)).toEqual([]);
  });

  // No tile but an image renders `alt`, so on a user tile whose root is none it names nothing.
  it("is not asked of an alt on a user tile whose root is no image", () => {
    expect(strict("Box {alt: 42}")).toEqual([]);
  });
});

describe("aria-label on every builtin tile", () => {
  /** What a builtin needs written before it checks clean. */
  const NEEDS: Record<string, string> = { error: "field=name" };

  const spelled = (tile: string, spelling: "argument" | "prop", value: string) => {
    const needs = NEEDS[tile] === undefined ? [] : [NEEDS[tile]];
    return spelling === "argument"
      ? `${tile}(${[...needs, `aria-label=${value}`].join(", ")})`
      : `${tile}(${needs.join(", ")}) {aria-label: ${value}}`;
  };

  const CASES = [...BUILTIN_TILES].flatMap((tile) =>
    (["argument", "prop"] as const).map((spelling) => [tile, spelling] as const),
  );

  it.each(CASES)("%s, as an %s, refuses a Bool", (tile, spelling) => {
    const home = spelled(tile, spelling, "flag");
    expect(pointed(home)).toEqual([["E0201 Expected Text but got Bool", from(home, "flag")]]);
  });

  it.each(CASES)("%s, as an %s, takes a Text", (tile, spelling) => {
    expect(pointed(spelled(tile, spelling, "name"))).toEqual([]);
  });
});
