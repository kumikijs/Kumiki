import { defineConfig } from "tsdown";

import { publishedOutputOptions } from "../../tsdown.shared.ts";

export default defineConfig({
  entry: { index: "src/index.ts", kumiki: "src/kumiki.ts" },
  format: "esm",
  dts: true,
  fixedExtension: false,
  // A directory copy lands inside `to`: dist/dev/*.ts, where src/dev.ts reads them, and
  // dist/skills/*.md and dist/spec/*.md, where src/skills.ts reads them in an installed copy.
  copy: [
    { from: "src/dev/", to: "dist/" },
    { from: "src/skills/", to: "dist/" },
    { from: "../../docs/spec/", to: "dist/" },
  ],
  outputOptions: {
    ...publishedOutputOptions,
    // The program imports each verb when a run names it, which spares the source run stripping the
    // types of every verb's modules. Built, a chunk per verb would only be more files to open, and
    // --help opens them all, so the CLI's own modules share one chunk. The program stays out of it:
    // it runs the CLI as it loads, and the package's index imports the shared chunk.
    codeSplitting: {
      groups: [
        {
          name: "cli",
          test: /[\\/]cli[\\/]src[\\/](?!kumiki\.ts$|index\.ts$|program\.ts$)(?!.*\.d\.ts$).*\.ts$/,
        },
      ],
    },
  },
});
