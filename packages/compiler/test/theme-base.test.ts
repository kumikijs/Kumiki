import { codegen, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { codesOf, pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";

const program = (themes: string, theme = "th"): string => `${themes}
slot th : Text = "Light"
reducer flip on=ui.click(Flip) do= th := if th == "Light" then "Dark" else "Light"
tile Flip = button(text="flip")
tile Home = page(text("Hello") {pad: "md", size: "md"}, Flip)
app A
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = ${theme}
`;

const LIGHT = `theme Light = {
    colors: {bg: "#fbf7f0", fg: "#22201c"}, spacing: {md: "20px"}, typography: {size: {md: "18px"}}}`;
const DARK = '{colors: {bg: "#191713"}, typography: {size: {lg: 24}}}';

/** The themes of a built program, by name. */
function built(source: string): Record<string, unknown> {
  const { js } = codegen(parse(lex(source)), { runtimeSpecifier: "./runtime.js" });
  const [, themes = ""] = js.match(/const _themes = (\{[\s\S]*?\n\});/) ?? [];
  return Object.fromEntries(
    Array.from(themes.matchAll(/^ {2}"(\w+)": (.*),$/gm), ([, name = "", body = ""]) => [
      name,
      JSON.parse(body),
    ]),
  );
}

describe("a theme built on another", () => {
  const dark = {
    colors: { bg: "#191713", fg: "#22201c" },
    spacing: { md: "20px" },
    typography: { size: { md: "18px", lg: 24 } },
  };

  it.each([
    ["after", `${LIGHT}\ntheme Dark = Light ${DARK}`],
    ["before", `theme Dark = Light ${DARK}\n${LIGHT}`],
  ])("has what the one written %s it has, but for its own tokens", (_, themes) => {
    expect(codesOf(program(themes, "Dark"))).toEqual([]);
    expect(built(program(themes)).Dark).toEqual(dark);
  });

  it("has what the base of its base has", () => {
    const themes = `${LIGHT}\ntheme Dark = Light ${DARK}\ntheme Dim = Dark {spacing: {sm: 2}}`;
    expect(built(program(themes)).Dim).toEqual({ ...dark, spacing: { sm: 2, md: "20px" } });
  });

  it("takes a token that is a section in the other for its own", () => {
    const themes = `theme Light = {custom: {ring: {width: 1}, gap: 2}}
theme Dark = Light {custom: {ring: "none", gap: {wide: 3}}}`;
    expect(built(program(themes)).Dark).toEqual({ custom: { ring: "none", gap: { wide: 3 } } });
  });

  it("gives its tokens to the props and the breakpoints that are checked by them", () => {
    const themes = `theme Light = {colors: {brand: "#123456"}, breakpoints: {wide: 1200}}
theme Dark = Light {colors: {bg: "#111111", fg: "#eeeeee"}}`;
    const source = program(themes, "Dark").replace(
      'pad: "md"',
      'pad: {base: "sm", wide: "md"}, color: "brand"',
    );
    expect(codesOf(source)).toEqual([]);
  });

  it("is refused where there is no such theme, a slot of the name or not", () => {
    for (const name of ["Lihgt", "th"]) {
      expect(pointedErrorsOf(program(`${LIGHT}\ntheme Dark = ${name} ${DARK}`))).toEqual([
        {
          code: "E0118",
          message: `theme "Dark" is built on undefined theme "${name}"`,
          text: expect.stringMatching(new RegExp(`^${name}`)),
        },
      ]);
    }
  });

  it.each([
    ["theme Light = Light {spacing: {md: 1}}", "Light → Light"],
    [
      "theme Light = Dark {spacing: {md: 1}}\ntheme Dark = Dim {spacing: {md: 2}}\ntheme Dim = Light {spacing: {md: 3}}",
      "Light → Dark → Dim → Light",
    ],
  ])("is refused once, where it is built on itself: %s", (themes, path) => {
    const found = pointedErrorsOf(program(themes));
    expect(found.map(({ code }) => code)).toEqual(["E0253"]);
    expect(found[0]?.message).toContain(path);
  });

  it("has a body of its own", () => {
    expect(codesOf(program(`${LIGHT}\ntheme Dark = Light`))).toContain("E0000");
  });
});

describe("the themes that an app switches between", () => {
  const differing = (themes: string, theme?: string): string[] =>
    summariesOf(program(themes, theme)).map((said) => said.replace(/, so a switch.*/, ""));

  it("are told of where one leaves out what another has", () => {
    expect(differing(`${LIGHT}\ntheme Dark = {colors: {bg: "#191713", fg: "#f3ece0"}}`)).toEqual([
      'W0243 theme "Dark" leaves out spacing.md, typography.size.md, which theme "Light" has',
    ]);
  });

  it("are compared each with the one that it has the least of", () => {
    const themes = `theme One = {spacing: {a: 1, b: 2, c: 3, d: 4, e: 5}}
theme Two = {spacing: {a: 1}}
theme Three = {spacing: {a: 1, b: 2}}`;
    expect(differing(themes)).toEqual([
      'W0243 theme "Two" leaves out spacing.b, spacing.c, spacing.d and 1 more, which theme "One" has',
      'W0243 theme "Three" leaves out spacing.c, spacing.d, spacing.e, which theme "One" has',
    ]);
  });

  const SHARED = `theme Shared = {spacing: {md: 20}}
theme Light  = Shared {colors: {bg: "#ffffff", fg: "#111111"}}
theme Dark   = Shared {colors: {bg: "#111111", fg: "#eeeeee"}}`;

  it("leave out one that only the others are built on, and that the program does not name", () => {
    expect(codesOf(program(SHARED))).toEqual([]);
    const shown = program(SHARED).replace('slot th : Text = "Light"', 'slot th : Text = "Shared"');
    expect(codesOf(shown)).toEqual(["W0243"]);
  });

  const advised = (themes: string): string[] =>
    summariesOf(program(themes)).map((said) => said.replace(/.*written — /, ""));

  it.each([
    [
      "build it on the other",
      `${LIGHT}\ntheme Dark = {colors: {bg: "#191713", fg: "#f3ece0"}}`,
      "build it on the other, `theme Dark = Light {…}`, or write them",
    ],
    [
      "write in the base what the one built on it adds",
      `theme Light = {colors: {bg: "#fff"}}\ntheme Dark = Light {colors: {glow: "#f0f"}}`,
      'write it in theme "Light"',
    ],
    [
      "write what one of two with a base of their own leaves out",
      `theme Shared = {spacing: {md: 20}}
theme Light = {colors: {bg: "#fff", fg: "#111"}, spacing: {md: 20}}
theme Dark = Shared {colors: {bg: "#111"}}`,
      'write it in theme "Dark"',
    ],
    [
      "build it on the other, which is built on the same one",
      `theme Shared = {spacing: {md: 20}}
theme Light = Shared {colors: {bg: "#fff", fg: "#111"}}
theme Dark = Shared {colors: {bg: "#111"}}`,
      "build it on the other, `theme Dark = Light {…}`, or write it",
    ],
  ])("are told to %s", (_, themes, advice) => {
    expect(advised(themes)).toEqual([advice]);
  });

  it.each([
    ["have the same ones", `${LIGHT}\ntheme Dark = Light ${DARK.replace("lg", "md")}`, "th"],
    [
      "differ in a color-scheme, which a theme can leave to its colors",
      `theme Light = {colors: {bg: "#fff"}}\ntheme Dark = {colors: {bg: "#111"}, color-scheme: "dark"}`,
      "th",
    ],
    ["are not switched", `${LIGHT}\ntheme Dark = {colors: {bg: "#191713"}}`, "Light"],
  ])("are not where they %s", (_, themes, theme) => {
    expect(differing(themes, theme)).toEqual([]);
  });
});
