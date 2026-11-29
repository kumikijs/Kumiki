import { defineConfig } from "vitest/config";
import { sharedTestOptions } from "../../vitest.shared.ts";

export default defineConfig({
  test: {
    ...sharedTestOptions,
    // One worker runs many files instead of starting a process for each, which took about a
    // third of the suite's time. Nothing a file sets outlives it, so files run in any order.
    isolate: false,
  },
});
