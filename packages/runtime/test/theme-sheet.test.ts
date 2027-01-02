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
});
