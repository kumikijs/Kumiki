import { describe, expect, it } from "vitest";
import { hostStyles, themeSheet } from "../src/core/theme-sheet.ts";

describe("what a theme paints by itself", () => {
  it("has the same lengths for numbers as for texts in px", () => {
    const numbers = {
      typography: { size: { md: 20, lg: 30, xl: 40 }, "line-height": 1.5 },
      radius: { md: 12, sm: 6 },
    };
    const texts = {
      typography: { size: { md: "20px", lg: "30px", xl: "40px" }, "line-height": "1.5" },
      radius: { md: "12px", sm: "6px" },
    };
    expect(themeSheet(numbers, "")).toBe(themeSheet(texts, ""));
    expect(hostStyles(numbers)).toEqual(hostStyles(texts));
    expect(themeSheet(numbers, "")).toMatch(/40px.*12px|12px.*40px/s);
  });

  it.each([
    [{ colors: { primary: "#0055ff" } }, []],
    [{ typography: { size: { md: "18px" } } }, []],
    [
      { typography: { size: { xl: "40px" } } },
      ["h1 40px", "h2 min(1.5em, 40px)", "h3 min(1.17em, 40px)"],
    ],
    [
      { typography: { size: { lg: "22px" } } },
      ["h1 max(2em, 22px)", "h2 22px", "h3 min(1.17em, 22px)"],
    ],
    [
      { typography: { size: { lg: "22px", xl: "40px", xxl: "60px" } } },
      ["h1 40px", "h2 22px", "h3 min(1.17em, 22px)"],
    ],
  ])("keeps the sizes of the headings in their order where the theme has %j", (theme, sizes) => {
    const rules = themeSheet(theme, "").matchAll(
      /(h\d):is\(\[data-kumiki-tile="heading"\]\) \{ font-size: (.+?) \}/g,
    );
    expect([...rules].map(([, tag, size]) => `${tag} ${size}`)).toEqual(sizes);
    expect(themeSheet(theme, "").match(/"heading"/g) ?? []).toHaveLength(sizes.length);
  });
});
