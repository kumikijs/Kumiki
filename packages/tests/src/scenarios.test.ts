import { appFiles, exampleLabel, scenarioCases } from "@kumikijs/examples";
import { expect, it } from "vitest";

// The scenarios themselves run in scenarios-<n>.test.ts, a share of them each.

// A floor at the current count: an empty describe.each registers nothing and passes.
it("finds the scenarios", () => {
  expect(scenarioCases().length).toBeGreaterThanOrEqual(80);
});

it("every app example ships a scenario", () => {
  const scenarioed = new Set(scenarioCases().map((s) => s.kumiki));
  expect(
    appFiles()
      .filter((f) => !scenarioed.has(f))
      .map(exampleLabel),
  ).toEqual([]);
});
