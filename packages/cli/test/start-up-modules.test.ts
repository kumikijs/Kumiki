import { readFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";

/** Appends the URL of each module the process loads to the file `KUMIKI_TEST_LOADED` names. */
const RECORD_LOADED = `data:text/javascript,${encodeURIComponent(`
  import { appendFileSync } from "node:fs";
  import { registerHooks } from "node:module";
  registerHooks({
    load(url, context, nextLoad) {
      appendFileSync(process.env.KUMIKI_TEST_LOADED, url + "\\n");
      return nextLoad(url, context);
    },
  });
`)}`;

const SLOW_TO_LOAD = {
  Vite: /\/node_modules\/vite\/|\/packages\/vite\//,
  "happy-dom": /\/node_modules\/(@happy-dom|happy-dom)\//,
};

/** Which of the modules that are slow to load the CLI loaded for `args`. */
function slowModulesLoaded(...args: string[]): string[] {
  const loaded = join(tempDir(), "loaded.txt");
  const { code, out } = runCli(args, {
    env: { NODE_OPTIONS: `--import=${RECORD_LOADED}`, KUMIKI_TEST_LOADED: loaded },
  });
  expect(code, out).toBe(0);
  const urls = readFileSync(loaded, "utf8");
  return Object.entries(SLOW_TO_LOAD).flatMap(([name, url]) => (url.test(urls) ? [name] : []));
}

describe("the modules a CLI run loads", () => {
  it.each([
    { run: "check", args: ["check", app("01-counter")] },
    // Help lists every verb, so it loads the module of each.
    { run: "--help", args: ["--help"] },
  ])("$run starts without Vite and without happy-dom", SPAWN, ({ args }) => {
    expect(slowModulesLoaded(...args)).toEqual([]);
  });

  it("smoke loads happy-dom, which it mounts the app in, and not Vite", SPAWN, () => {
    expect(slowModulesLoaded("smoke", app("01-counter"))).toEqual(["happy-dom"]);
  });
});
