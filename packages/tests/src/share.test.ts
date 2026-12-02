import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { TMP_ROOT } from "./helpers/load.ts";
import { shareOf } from "./helpers/share.ts";

const ITEMS = Array.from({ length: 10 }, (_, i) => i);

/** The URL of each file `names` names, created empty in a directory of their own. */
function suiteOf(names: readonly string[]): string[] {
  const dir = mkdtempSync(join(TMP_ROOT, "share-"));
  return names.map((name) => {
    writeFileSync(join(dir, name), "");
    return pathToFileURL(join(dir, name)).href;
  });
}

describe("shareOf", () => {
  it.each([1, 2, 3, 4])("runs every item once across %i parts", (parts) => {
    const names = Array.from({ length: parts }, (_, i) => `suite-${i + 1}.test.ts`);
    const shares = suiteOf(names).map((url) => shareOf(url, ITEMS));
    expect(shares.flat().sort((a, b) => a - b)).toEqual(ITEMS);
  });

  it.each([
    ["a part past the count", ["suite-1.test.ts", "suite-3.test.ts"], "suite-3.test.ts"],
    ["part 0", ["suite-0.test.ts", "suite-1.test.ts"], "suite-0.test.ts"],
    [
      "a part written with a leading zero, beside the same part without one",
      ["suite-1.test.ts", "suite-01.test.ts"],
      "suite-01.test.ts",
    ],
  ])("refuses %s", (_, names, refused) => {
    const urls = suiteOf(names);
    const url = urls[names.indexOf(refused)] ?? "";
    expect(() => shareOf(url, ITEMS)).toThrow(`${refused} is part`);
  });

  it("refuses a file not named <suite>-<n>.test.ts", () => {
    const [url = ""] = suiteOf(["suite.test.ts"]);
    expect(() => shareOf(url, ITEMS)).toThrow("suite.test.ts is not named <suite>-<n>.test.ts");
  });
});
