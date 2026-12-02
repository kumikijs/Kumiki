import { defineConfig } from "vitest/config";
import { sharedTestOptions } from "../../vitest.shared.ts";

export default defineConfig({
  test: {
    ...sharedTestOptions,
    // One worker runs many files instead of starting a process for each. What the compiler keeps
    // at module level is caches (keyed by a parse's own nodes, or by a directory's icon registry)
    // that answer every file alike, so files run in any order; a module-level value a file changed
    // would carry into the files after it.
    isolate: false,
  },
});
