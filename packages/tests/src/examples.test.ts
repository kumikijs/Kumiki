import { basename } from "node:path";
import { appFiles, featureFiles, regressionFiles } from "@kumikijs/examples";
import { expect, it } from "vitest";

// The guard itself runs in examples-<n>.test.ts, a share of the corpus each.

// Floors at the current corpus size: an empty describe.each registers nothing and passes.
it("finds the feature, regression and app examples", () => {
  expect(featureFiles().length).toBeGreaterThanOrEqual(100);
  expect(regressionFiles().length).toBeGreaterThanOrEqual(300);
  expect(appFiles().length).toBeGreaterThanOrEqual(8);
});

// The playground lists the features by number, and a reader names one by it.
it("gives each feature example a number of its own", () => {
  const numbers = featureFiles().map((file) => Number.parseInt(basename(file), 10));
  expect(numbers.filter((n, i) => Number.isNaN(n) || numbers.indexOf(n) !== i)).toEqual([]);
});
