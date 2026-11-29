import { defineConfig } from "vitest/config";
import { sharedTestOptions } from "../../vitest.shared.ts";

export default defineConfig({
  test: {
    // One worker runs many files, each with a window of its own that vitest.window.ts sets up:
    // a happy-dom environment per file was most of the suite's time.
    environment: "node",
    isolate: false,
    setupFiles: ["../../vitest.window.ts"],
    ...sharedTestOptions,
    // Non-zero and west of UTC, so a date-only string misread as UTC midnight shows up as the
    // previous local day.
    env: { TZ: "America/Los_Angeles" },
    // A test that checks what the episode logger lets go has to run a full collection.
    execArgv: ["--expose-gc"],
  },
});
