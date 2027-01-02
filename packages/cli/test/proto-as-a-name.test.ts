import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { testFile } from "../src/smoke.ts";

const EXAMPLE = regression("proto-as-a-name");

describe("a property-test over a record field or binder named __proto__", () => {
  it("hands the reducer the generated value", { timeout: 30_000 }, async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => `${r.name}:${r.pass}`)).toEqual([
      "bump-from-a-record:true",
      "bump-from-a-binder:true",
    ]);
  });
});
