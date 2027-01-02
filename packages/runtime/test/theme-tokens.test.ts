import { describe, expect, it } from "vitest";
import { tokenNames, tokenRefValue, tokenValue } from "../src/theme-tokens.ts";

const THEME = {
  colors: { brand: "#06c", ink: 7, primary: "#111" },
  spacing: { tight: 2, nested: { md: "1px" } },
  typography: { size: { fine: 11 }, weight: { thick: "900", solid: 650 }, "line-height": 1.5 },
};

describe("tokenValue", () => {
  it.each([
    ["the theme's own", "colors", "brand", "#06c"],
    ["the theme's, over a built-in one", "colors", "primary", "#111"],
    ["a built-in one the theme leaves out", "colors", "danger", "#c4222a"],
    ["a number as pixels", "spacing", "tight", "2px"],
    ["a font size", "typography.size", "fine", "11px"],
    ["a font weight in figures as it is", "typography.weight", "solid", "650"],
    ["a built-in font weight", "typography.weight", "medium", "500"],
    ["no number as a color", "colors", "ink", undefined],
    ["no section of entries", "spacing", "nested", undefined],
    ["no name an object inherits", "colors", "constructor", undefined],
    ["nothing for a name no token has", "radius", "huge", undefined],
  ] as const)("reads %s", (_, section, name, value) => {
    expect(tokenValue(THEME, section, name)).toBe(value);
  });

  it("reads the built-in tokens without a theme", () => {
    expect(tokenValue(null, "spacing", "md")).toBe("16px");
    expect(tokenValue(null, "colors", "brand")).toBeUndefined();
  });
});

describe("tokenRefValue", () => {
  it.each([
    ["typography", ["weight", "thick"], "900"],
    ["typography", ["size", "lg"], "20px"],
    ["colors", ["danger"], "#c4222a"],
    ["spacing", ["nested", "md"], "1px"],
    ["typography", ["weight", "bold"], "700"],
    ["typography", ["weight", "solid"], "650"],
    ["typography", ["weight", "heavy"], undefined],
    ["typography", ["family", "bold"], undefined],
    ["typography", ["line-height"], "1.5"],
    ["colors", ["ink"], undefined],
  ])("@%s.%j is %s", (group, path, value) => {
    expect(tokenRefValue(THEME, group, path)).toBe(value);
  });
});

describe("tokenNames", () => {
  it("lists the theme's names and then the built-in ones, each once, without what is no token", () => {
    expect(tokenNames(THEME, "colors")).toEqual([
      "brand",
      "primary",
      "muted",
      "danger",
      "fg",
      "surface",
    ]);
    expect(tokenNames(THEME, "spacing")).toEqual(["tight", "xs", "sm", "md", "lg", "xl", "xxl"]);
  });
});
