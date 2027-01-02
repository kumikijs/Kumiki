import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

const EXAMPLE = regression("reducer-test-status-handler");

describe("a reducer-test whose mocked failure carries a status `app.http` routes", () => {
  it("runs the reducer `on-401` names, and expects the effects it emits", async () => {
    const results = await testFile(EXAMPLE);
    expect(results.map((r) => [r.name, r.pass, r.pass ? "" : r.diffAt])).toEqual([
      ["a-401-signs-out", true, ""],
      ["an-ok-result-takes-the-name", true, ""],
    ]);
  });
});
