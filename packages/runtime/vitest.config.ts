import { defineConfig } from "vitest/config";
import { sharedTestOptions } from "../../vitest.shared.ts";

export default defineConfig({
  test: {
    environment: "happy-dom",
    ...sharedTestOptions,
    // Non-zero and west of UTC, so a date-only string misread as UTC midnight shows up as the
    // previous local day.
    env: { TZ: "America/Los_Angeles" },
    // A test that checks what the episode logger lets go has to run a full collection.
    execArgv: ["--expose-gc"],
    // One worker runs many files, so happy-dom is set up once per worker instead of once per file,
    // which took most of the suite's time. Nothing a file sets outlives it, so files run in any order.
    isolate: false,
  },
});
