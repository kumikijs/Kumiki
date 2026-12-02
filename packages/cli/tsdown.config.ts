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
    // types of every verb's modules. Built, the CLI's own modules, the program among them, share one
    // chunk, and each module the program imports is a file of one line that re-exports from it:
    // --help, which loads every verb, opens those small files rather than a chunk of code apiece.
    // The package's index imports the same chunk, so a module in this group must do nothing as it
    // loads; the `kumiki` bin is what calls `main`.
    codeSplitting: {
      groups: [
        {
          name: "cli",
          test: /[\\/]cli[\\/]src[\\/](?!kumiki\.ts$|index\.ts$)(?!.*\.d\.ts$).*\.ts$/,
        },
      ],
    },
  },
});
