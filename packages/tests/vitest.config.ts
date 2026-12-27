import { defineConfig } from "vitest/config";
import { sharedTestOptions } from "../../vitest.shared.ts";

export default defineConfig({
  server: {
    fs: { strict: false },
  },
  test: {
    // One worker runs many files, each with a window of its own that vitest.window.ts sets up.
    environment: "node",
    isolate: false,
    ...sharedTestOptions,
    include: ["src/**/*.test.ts"],
    setupFiles: ["../../vitest.window.ts", "./src/helpers/setup.ts"],
    server: {
      deps: {
        external: [/\/\.smoke-tmp\/[^/]+\/app\.mjs(?:\?|$)/, /\/\.smoke-tmp\/built-[^/]+\//],
      },
    },
    // Non-zero and west of UTC, so a date-only string misread as UTC midnight shows up as the
    // previous local day.
    env: { TZ: "America/Los_Angeles" },
  },
});
