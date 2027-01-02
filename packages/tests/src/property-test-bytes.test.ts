import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

describe("a property-test over Bytes", () => {
  it("generates bytes, so a property every Bytes keeps holds on every case", async () => {
    const results = await testFile(regression("property-test-bytes"));
    expect(results.map((r) => ({ name: r.name, pass: r.pass, cases: r.cases }))).toEqual([
      { name: "base64-reads-back", pass: true, cases: 100 },
      { name: "recode-keeps-the-bytes", pass: true, cases: 100 },
    ]);
  });
});
