import { describe, expect, it } from "vitest";
import { checkSource, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";

/** `tile` as the root of an app; `themes` are its definitions, and `clause` the app's `theme=`. */
const program = (tile: string, themes = "", clause = "") => `slot lit : Bool = false
slot picked : Text = "Dark"
tile Card = box(text("card"))
tile Mark = icon(name="check")
tile Root = ${tile}
${themes}
app A caps=[] routes={"/" -> Root, "/404" -> Root} init=[] ${clause}
`;

const LIGHT =
  'theme Light = {colors: {brand: "#06c", ink: 7}, spacing: {tight: 2}, typography: {weight: {thick: "900"}}}';
const DARK = 'theme Dark = {colors: {brand: "#9cf", night: "#000"}}';
const BOTH = `${LIGHT}\n${DARK}`;

/** What is reported but for W0243, of a theme that the app may switch to and that has less. */
const reported = (...of: Parameters<typeof program>) =>
  pointedDiagnosticsOf(program(...of))
    .filter(({ code }) => code !== "W0243")
    .map(({ code, message, text }) => ({
      code,
      message,
      at: text.match(/^(?:"[^"]*"|@[\w.-]+)/)?.[0],
    }));

const hint = (near?: string) => (near ? `; did you mean "${near}"?` : "");
const dropped = (prop: string, word: string, token: string, near?: string) => ({
  code: "W0224",
  message: `${prop}: "${word}" names no ${token} token and CSS reads no such value there, so the browser drops it${hint(near)}`,
  at: `"${word}"`,
});
const unresolved = (ref: string, near?: string) => ({
  code: "W0224",
  message: `${ref} names no token, so the browser drops what it is written for${hint(near)}`,
  at: ref,
});

describe("a shorthand prop with a value for each breakpoint", () => {
  it.each([
    ["bg", "primry", "color", "primary"],
    ["color", "dangr", "color", "danger"],
    ["gap", "tiny", "spacing", undefined],
    ["radius", "pil", "radius", "pill"],
    ["shadow", "smm", "shadow", "sm"],
    ["size", "gigantic", "font size", undefined],
    ["weight", "mediun", "font weight", "medium"],
  ])('is held to its tokens at each: %s: "%s"', (prop, word, token, near) => {
    expect(reported(`box(text("a")) {${prop}: {base: "inherit", md: "${word}"}}`)).toEqual([
      dropped(prop, word, token, near),
    ]);
  });

  const withoutUnit = (prop: string, n: string, meant = "px") => ({
    code: "W0224",
    message: `${prop}: "${n}" has no unit: CSS reads no such value there, so the browser drops it; write ${n} without quotes for ${meant}`,
    at: `"${n}"`,
  });

  it.each([
    ["pad", '"16"', withoutUnit("pad", "16")],
    ["radius", '"1.5"', withoutUnit("radius", "1.5")],
    ["size", '{base: 14, md: "20"}', withoutUnit("size", "20")],
    ["w", '"200"', withoutUnit("w", "200")],
    ["max-h", 'if lit then "90" else 80', withoutUnit("max-h", "90")],
    ["hover", '{gap: "4"}', withoutUnit("gap", "4")],
  ])("is no number in a text: %s: %s", (prop, value, report) => {
    expect(reported(`box(text("a")) {${prop}: ${value}}`)).toEqual([report]);
  });

  it("is no number in a text among the tracks of a grid", () => {
    expect(reported('grid(text("a")) {cols: "3", rows: ["1", 2]}')).toEqual([
      withoutUnit("cols", "3", "a share or a count"),
      withoutUnit("rows", "1", "a share or a count"),
    ]);
  });

  it("is no name of a token where the prop takes none", () => {
    expect(reported('box(text("a")) {w: "md", max-w: "ful"}')).toEqual([
      expect.objectContaining({ message: expect.stringMatching(/^w: "md" is no size: /) }),
      expect.objectContaining({ message: expect.stringMatching(/did you mean "full"\?$/) }),
    ]);
  });

  it.each([
    'pad: "0"',
    'weight: "600"',
    'aspect: "1"',
    'w: "fit-content"',
    'max-w: "none"',
  ])("may be a text that CSS reads: %s", (prop) => {
    expect(pointedDiagnosticsOf(program(`box(text("a")) {${prop}}`))).toEqual([]);
  });

  it.each([
    ['{cols: [1, "wide"]}', 'cols: "wide" is no size'],
    ['{rows: {base: 1, md: ["max-contents"]}}', 'rows: "max-contents" is no size'],
  ])("is held to the sizes of CSS in the tracks of a grid: %s", (props, start) => {
    expect(reported(`grid(text("a")) ${props}`)).toEqual([
      expect.objectContaining({ code: "W0224", message: expect.stringContaining(start) }),
    ]);
  });

  it.each([
    ["[1, true]", "the size of a track (Text, or a number for a share) but got Bool"],
    ["[[1]]", "the size of a track (Text, or a number for a share) but got List(Int)"],
    ["lit", "the tracks of a grid (Text, a number, or a List of sizes) but got Bool"],
    [
      "{base: 1, md: lit}",
      "the tracks of a grid (Text, a number, or a List of sizes) but got Bool",
    ],
    ["lits()", "the tracks of a grid (Text, a number, or a List of sizes) but got List(Bool)"],
  ])("refuses a track of no size: cols: %s", (cols, expected) => {
    expect(
      pointedDiagnosticsOf(
        program(`grid(text("a")) {cols: ${cols}}`, "fn lits() -> List(Bool) = [true]"),
      ),
    ).toEqual([expect.objectContaining({ code: "E0201", message: `Expected ${expected}` })]);
  });

  it.each([
    ['[1, "auto", 2.5]', "a list of more than one type"],
    ["if lit then 2 else [1, 2]", "a number in one branch and a list in the other"],
    ["{base: 1, md: sizes()}", "a list that a fn answers, at one width"],
    ["each()", "a Map that a fn answers"],
  ])("takes %s: %s", (cols) => {
    const fns = 'fn sizes() -> List(Text) = ["1fr"]\nfn each() -> Map(Text, Int) = {"base": 1}';
    expect(pointedDiagnosticsOf(program(`grid(text("a")) {cols: ${cols}}`, fns))).toEqual([]);
  });

  it("reads a name that a branch of the tracks binds as that branch has it", () => {
    const inLoop = (cols: string) =>
      pointedDiagnosticsOf(
        program(
          `box(for n in flags grid(text("a")) {cols: ${cols}})`,
          "slot wide : Option(Int) = Some(2)\nslot flags : List(Bool) = [true]",
        ),
      ).map(({ code, message }) => ({ code, message }));
    for (const taken of ["n", "[n, 1]", "{base: n, md: [n]}"]) {
      expect(inLoop(`match wide with | Some(n) -> ${taken} | None -> 1`), taken).toEqual([]);
    }
    expect(inLoop("match wide with | Some(w) -> [w == 2] | None -> 1")).toEqual([
      {
        code: "E0201",
        message: "Expected the size of a track (Text, or a number for a share) but got Bool",
      },
    ]);
  });

  it.each([
    ["bold", 'text("a") {bold: {base: true, md: lit}}'],
    ["italic", 'text("a") {italic: if lit then {md: true} else false}'],
    ["size of a text", 'text("a") {size: {base: "sm", md: "xl"}}'],
    ["hidden", "Card {hidden: {base: true, md: lit}}"],
    ["align of a row", 'row(text("a")) {align: {base: "start", md: "end"}}'],
  ])("passes: %s", (_, tile) => {
    expect(pointedDiagnosticsOf(program(tile))).toEqual([]);
  });

  it.each([
    ["an icon's size", 'icon(name="check") {size: AT}', '"size" of icon takes one value'],
    ["a spinner's size", "spinner(size=AT)", '"size" of spinner takes one value'],
    ["the size of a tile that is an icon", "Mark {size: AT}", '"size" of icon takes one value'],
    [
      "an overlay's align",
      'overlay(text("a"), text("b")) {align: if lit then "center" else AT}',
      '"align" of overlay takes one value',
    ],
  ])("is refused where the tile reads one value: %s", (_, tile, message) => {
    const map = '{base: "sm", md: "xl"}';
    expect(pointedDiagnosticsOf(program(tile.replace("AT", map)))).toEqual([
      expect.objectContaining({
        code: "E0201",
        message: `${message}, and not one for each breakpoint`,
        text: expect.stringMatching(/^\{base/),
      }),
    ]);
  });

  it.each([
    ["a record a fn answers", "fn each() -> {base: Bool, md: Bool} = {base: true, md: false}"],
    ["a Map a fn answers", 'fn each() -> Map(Text, Bool) = {"base": true}'],
  ])("takes a yes or no for each from %s", (_, def) => {
    expect(pointedDiagnosticsOf(program('text("a") {bold: each()}', def))).toEqual([]);
  });

  it.each([
    ["of texts", "fn each() -> {base: Text, md: Text}", '{base: "a", md: "b"}'],
    ["by number", "fn each() -> Map(Int, Bool)", "{1: true}"],
  ])("refuses a map %s for a yes or no", (_, head, body) => {
    expect(checkSource(program('text("a") {bold: each()}', `${head} = ${body}`))).toEqual([
      expect.objectContaining({ code: "E0201" }),
    ]);
  });

  it.each([
    ["a record a fn answers", 'fn each() -> {base: Text, md: Text} = {base: "sm", md: "xl"}'],
    ["a Map a fn answers", 'fn each() -> Map(Text, Text) = {"base": "sm"}'],
  ])("is refused where the tile reads one value, as %s too", (_, def) => {
    expect(pointedDiagnosticsOf(program('icon(name="check") {size: each()}', def))).toEqual([
      expect.objectContaining({
        code: "E0201",
        message: '"size" of icon takes one value, and not one for each breakpoint',
        text: expect.stringMatching(/^each\(\)/),
      }),
    ]);
  });

  it.each([
    ["bold", 'text("a") {bold: {base: true, md: "yes"}}'],
    ["hidden", 'row(text("a")) {hidden: {base: true, md: "yes"}}'],
    ["hidden where it calls a tile", 'Card {hidden: "yes"}'],
  ])("is refused where an entry of a yes or no is neither: %s", (_, tile) => {
    expect(pointedDiagnosticsOf(program(tile))).toEqual([
      expect.objectContaining({ code: "E0201", text: expect.stringMatching(/^"yes"/) }),
    ]);
  });
});

describe("a shorthand prop naming no token", () => {
  it.each([
    ["bg", "primry", "color", "primary"],
    ["color", "dangr", "color", "danger"],
    ["color", "accentText", "color", undefined],
    ["pad", "mdd", "spacing", "md"],
    ["pad-x", "xxxl", "spacing", "xxl"],
    ["pad_y", "mdd", "spacing", "md"],
    ["gap", "tiny", "spacing", undefined],
    ["radius", "pil", "radius", "pill"],
    ["shadow", "smm", "shadow", "sm"],
    ["size", "gigantic", "font size", undefined],
    ["weight", "heavy", "font weight", undefined],
    ["weight", "mediun", "font weight", "medium"],
  ])('is reported: %s: "%s"', (prop, word, token, near) => {
    expect(reported(`box(text("a")) {${prop}: "${word}"}`)).toEqual([
      dropped(prop, word, token, near),
    ]);
  });

  it.each([
    ["a named argument", 'text("a", color="primry")'],
    ["a user tile's call site", 'Card {color: "primry"}'],
    ["a state's block", 'box(text("a")) {hover: {color: "primry"}}'],
    ["a branch", 'text("a") {color: if lit then "primry" else "danger"}'],
    ["a state's block in a branch", 'text("a") {active: if lit then {color: "primry"} else {}}'],
  ])("is reported in %s", (_, tile) => {
    expect(reported(tile)).toEqual([dropped("color", "primry", "color", "primary")]);
  });

  it("is reported at each breakpoint of a prop that takes one", () => {
    expect(reported('box(text("a")) {pad: {base: "smm", md: "lg", lg: "lgg"}}')).toEqual([
      dropped("pad", "smm", "spacing", "sm"),
      dropped("pad", "lgg", "spacing", "lg"),
    ]);
  });

  it("is a warning", () => {
    expect(checkSource(program('text("a") {color: "primry"}'))).toEqual([
      expect.objectContaining({ kind: "unknown-style-token", severity: "warning" }),
    ]);
  });
});

describe("what a shorthand prop resolves or passes on as CSS", () => {
  it.each([
    ["a built-in token", 'box(text("a")) {bg: "surface", pad: "md", radius: "pill", shadow: "lg"}'],
    ["a named color", 'text("a") {color: "Teal", bg: "transparent"}'],
    ["a keyword of the property", 'box(text("a")) {gap: "normal", shadow: "none", bg: "none"}'],
    ["a font size keyword", 'text("a") {size: "larger"}'],
    ["the smallest font size", 'text("a") {size: "xs"}'],
    ["a font weight token", 'text("a") {weight: "medium"}'],
    ["a font weight keyword", 'text("a") {weight: "bolder"}'],
    ["a font weight in figures", 'column(text("a") {weight: "650"}, text("b") {weight: 650})'],
    ["a keyword every property reads", 'text("a") {color: "inherit", size: "unset"}'],
    ["CSS that is no word", 'text("a") {color: "#fff", bg: "rgb(1 2 3)", pad: "4px 8px"}'],
    ["a custom property", 'text("a") {color: "var(--ink)"}'],
    ["a computed value", 'text("a") {color: picked}'],
    ["a number", 'box(text("a")) {pad: 4}'],
    ["a prop that names no token", 'box(text("a")) {w: "auto", transition-duration: "middle"}'],
    ["an icon's own size", 'column(icon(name="check") {size: "huge"}, Mark {size: "huge"})'],
    ["a style block, which is CSS", 'text("a") {style: {color: "primry"}}'],
  ])("is not reported: %s", (_, tile) => {
    expect(reported(tile)).toEqual([]);
  });
});

describe("the themes a name is looked up in", () => {
  const brand = 'text("a") {color: "brand"}';
  const night = 'text("a") {color: "night"}';

  it("are none in a program that declares none", () => {
    expect(reported(brand)).toEqual([dropped("color", "brand", "color")]);
  });

  it.each([
    ["the one the app names", BOTH, "theme=Dark"],
    ["any the app's slot may pick", BOTH, "theme=picked"],
    ["the first declared, where the app names none", `${DARK}\n${LIGHT}`, ""],
  ])("are %s", (_, themes, clause) => {
    expect(reported(night, themes, clause)).toEqual([]);
  });

  it.each([
    ["one the app does not name", BOTH, "theme=Light"],
    ["a later one, where the app names none", BOTH, ""],
  ])("leave out %s", (_, themes, clause) => {
    expect(reported(night, themes, clause)).toEqual([dropped("color", "night", "color")]);
  });

  it("take a number for a length and not for a color", () => {
    expect(reported('box(text("a")) {pad: "tight", color: "ink"}', LIGHT)).toEqual([
      dropped("color", "ink", "color"),
    ]);
  });

  it("are all of a program's own where it has no app", () => {
    const fragment = `tile T = ${night}\n${BOTH}`;
    expect(checkSource(fragment, { requireApp: false })).toEqual([]);
  });
});

describe("an @ reference", () => {
  const styled = (ref: string) => `box(text("a")) {style: {margin: ${ref}}}`;

  it.each([
    ["@colors.primry", "primary"],
    ["@colors.teal", undefined],
    ["@spacing.mdd", "md"],
    ["@typography.size.lgg", "lg"],
    ["@typography.weight.thik", "thick"],
  ])("is reported where no theme and no built-in token has it: %s", (ref, near) => {
    expect(reported(styled(ref), LIGHT)).toEqual([unresolved(ref, near)]);
  });

  it.each([
    "@colors.brand",
    "@colors.primary",
    "@typography.size.lg",
    "@typography.weight.thick",
  ])("is not reported where one does: %s", (ref) => {
    expect(reported(styled(ref), LIGHT)).toEqual([]);
  });

  it("is E0110 alone where its group is none", () => {
    expect(reported(styled("@colour.brand"), LIGHT).map((d) => d.code)).toEqual(["E0110"]);
  });
});

describe("the color-scheme of a theme", () => {
  const themed = (entry: string): string => `theme Only = {${entry}, colors: {bg: "#000"}}`;
  const refused = (is: string) => ({
    code: "W0224",
    message: `theme "Only": color-scheme is ${is}, so the browser draws its own parts as if it were not there — write "dark" or "light"`,
  });

  it.each(["dark", "light", "light dark", "only light", "normal"])("may be %j", (scheme) => {
    expect(reported('text("a")', themed(`color-scheme: "${scheme}"`))).toEqual([]);
  });

  it.each([
    ['color-scheme: "drak"', '"drak"'],
    ['color-scheme: ""', '""'],
    ["color-scheme: 1", "1"],
    ['color-scheme: {page: "dark"}', "a record"],
  ])("is reported where CSS reads nothing in it: %s", (entry, is) => {
    expect(reported('text("a")', themed(entry))).toMatchObject([refused(is)]);
  });
});
