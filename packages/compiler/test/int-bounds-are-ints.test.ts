import { readFileSync } from "node:fs";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { intBoundWithPointMessage, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { respelled } from "./helpers/programs.ts";

const EXAMPLE = readFileSync(regression("int-bounds-are-ints"), "utf8");

describe("the example's bounds over an Int", () => {
  it("are clean as written, the Float bound written with a point included", () => {
    expect(pointedDiagnosticsOf(EXAMPLE)).toEqual([]);
  });

  it.each([
    ["between(1, 5)", "between(1, 5.0)", 2, "between", "5.0", "5.0)"],
    ["one-of(1, 2, 3)", "one-of(1, 2.5, 3)", 2, "one-of", "2.5", "2.5, 3)"],
    [
      "between(1, 5)",
      "between(1, 9007199254740993.5)",
      2,
      "between",
      "9007199254740993.5",
      "9007199254740993.5)",
    ],
  ])("respelled from %s to %s, are E0201 at the literal alone", (written, wrong, i, pred, raw, text) => {
    expect(pointedDiagnosticsOf(respelled(EXAMPLE, written, wrong))).toEqual([
      { code: "E0201", message: intBoundWithPointMessage(i, pred, raw), text },
    ]);
  });
});
