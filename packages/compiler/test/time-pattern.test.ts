import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const reported = (shown: string) =>
  pointedDiagnosticsOf(
    withApp(`slot at      : Time = now
slot long    : Bool = false
slot pattern : Text = "MMM d"
tile App = text(${shown})`),
  ).map(({ code, message, text }) => ({ code, message, at: text.match(/^"[^"]*"/)?.[0] }));

const unread = (pattern: string, letters: string, fixes = "") => ({
  code: "W0237",
  message: `"${pattern}" has letters that format has no token for: ${letters}. The tokens are yyyy / MM / dd / HH / mm / ss${fixes} (see docs/spec/stdlib.md)`,
  at: `"${pattern}"`,
});

describe("a pattern `format` is written with", () => {
  it.each([
    ["YYYY-MM-DD", '"YYYY", "DD"', '; write "yyyy" for "YYYY", "dd" for "DD"'],
    ["YYYYMMDD", '"YYYYMMDD"', '; write "yyyyMMdd" for "YYYYMMDD"'],
    ["d/M/yy", '"d", "M", "yy"', '; write "dd" for "d", "MM" for "M", "yyyy" for "yy"'],
    ["MMM d, yyyy h:mm a", '"MMM", "d", "h", "a"', '; write "dd" for "d", "HH" for "h"'],
    ["yyyy-MM-dd'T'HH:mm", '"T"', ""],
    ["yyyy-MM-ddTHH:mm:ssZ", '"ssZ"', ""],
    ["EEEE", '"EEEE"', ""],
    ["summer dd", '"summer"', ""],
    ["a dd a", '"a"', ""],
  ])("is warned of for letters no token reads: %s", (pattern, letters, fixes) => {
    expect(reported(`at.format("${pattern}")`)).toEqual([unread(pattern, letters, fixes)]);
  });

  it("is warned of in a branch", () => {
    expect(reported('at.format(if long then "yyyy-MM-dd" else "DD")')).toEqual([
      unread("DD", '"DD"', '; write "dd" for "DD"'),
    ]);
  });

  it.each([
    'at.format("yyyy-MM-dd HH:mm:ss")',
    'at.format("yyyyMMdd_HHmmss")',
    'at.format("yyyy-MM-ddTHH:mm")',
    'at.format("yyyy年MM月dd日")',
    'at.format("")',
    "at.format(pattern)",
    'at.format("MM" + pattern)',
  ])("is not warned of for tokens, separators and what is computed: %s", (shown) => {
    expect(reported(shown)).toEqual([]);
  });
});
