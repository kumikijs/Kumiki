import { appFiles, featureFiles } from "@kumikijs/examples";
import { expect, it } from "vitest";

// The guard itself runs in examples-<n>.test.ts, a share of the corpus each.

// Floors at the current corpus size: an empty describe.each registers nothing and passes.
it("finds the feature and app examples", () => {
  expect(featureFiles().length).toBeGreaterThanOrEqual(100);
  expect(appFiles().length).toBeGreaterThanOrEqual(10);
});
