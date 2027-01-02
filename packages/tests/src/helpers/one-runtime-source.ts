import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

/** The copy of the runtime that a program is loaded with. */
const LOADED_RUNTIME = /\/runtime\/dist\/bundle\.js\?load=/;

let source: string | undefined;

// Node keeps every module until its process ends, and one worker here loads thousands of programs.
// Their runtimes share one source, which for each to keep its own would fill the worker's heap.
registerHooks({
  load(url, context, nextLoad) {
    if (!LOADED_RUNTIME.test(url)) return nextLoad(url, context);
    source ??= readFileSync(fileURLToPath(url), "utf8");
    return { format: "module", source, shortCircuit: true };
  },
});
