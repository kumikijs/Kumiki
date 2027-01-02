import { defineConfig } from "vitest/config";
import { loadedProgram, sharedTestOptions } from "../../vitest.shared.ts";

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
    execArgv: ["--import", new URL("./src/helpers/one-runtime-source.ts", import.meta.url).href],
    setupFiles: ["../../vitest.window.ts", "./src/helpers/setup.ts"],
    server: {
      deps: {
        external: [
          loadedProgram,
          /\/\.smoke-tmp\/[^/]+\/app\.mjs(?:\?|$)/,
          /\/\.smoke-tmp\/built-[^/]+\//,
        ],
      },
    },
    // Non-zero and west of UTC, so a date-only string misread as UTC midnight shows up as the
    // previous local day.
    env: { TZ: "America/Los_Angeles" },
  },
});
