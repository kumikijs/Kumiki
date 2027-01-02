import { defineConfig } from "vitest/config";
import { loadedProgram, sharedTestOptions } from "../../vitest.shared.ts";

export default defineConfig({
  server: {
    fs: {
      strict: false,
    },
  },
  test: {
    environment: "happy-dom",
    ...sharedTestOptions,
    unstubEnvs: true,
    server: {
      deps: {
        external: [/\/test-tmp\/[^/]+\/app\.mjs(?:\?|$)/, loadedProgram],
      },
    },
  },
});
