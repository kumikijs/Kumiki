import { testFile } from "@kumikijs/cli";
import { feature } from "@kumikijs/examples";
import { expect, it } from "vitest";

it("runs the example's tests on the fields each given.event leaves out, read as their types'", async () => {
  const results = await testFile(feature("376-test-event-omitted-fields"));
  expect(results.map((r) => [r.name, r.pass])).toEqual([
    ["panic-with-no-event", true],
    ["panic-with-a-message", true],
    ["route-error-reads-its-pattern", true],
    ["each-reducer-reads-its-own-type", true],
  ]);
});
