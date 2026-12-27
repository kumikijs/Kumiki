import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "vitepress";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const docs = join(import.meta.dirname, "..");
const fixture = join(import.meta.dirname, "test-tmp/data-loader");
const loaderUrl = "/.vitepress/test-tmp/data-loader/probe.data.js";

const write = (file: string, text: string) => writeFileSync(join(fixture, file), text);

// A watcher can miss a change made as it starts, so each case repeats its change, as a new one.
const ATTEMPTS = 10;

let server: Awaited<ReturnType<typeof createServer>>;

/** The module the dev server hands a page that imports the loader's data. */
const served = async () => (await server.transformRequest(loaderUrl))?.code ?? "";

/** What the loader's module serves once `change` reaches it, or still serves when none did. */
async function servedAfter(change: (attempt: number) => void, fresh: (code: string) => boolean) {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    change(attempt);
    for (let poll = 0; poll < 10; poll++) {
      await delay(100);
      const code = await served();
      if (fresh(code)) return code;
    }
  }
  return served();
}

beforeAll(async () => {
  rmSync(fixture, { recursive: true, force: true });
  mkdirSync(join(fixture, "inputs"), { recursive: true });
  write("inputs/edited.txt", "as written");
  write("tag.js", 'export const tag = "tagged";\n');
  write(
    "probe.data.js",
    [
      'import { readFileSync } from "node:fs";',
      'import { tag } from "./tag.js";',
      "export default {",
      '  watch: ["./inputs/*.txt"],',
      '  load: (files) => [tag, ...files.map((file) => readFileSync(file, "utf8"))],',
      "};",
      "",
    ].join("\n"),
  );
  server = await createServer(docs);
  // A loader the server has not loaded yet has no output to go stale.
  await served();
}, 120_000);

afterAll(async () => {
  await server?.close();
  rmSync(fixture, { recursive: true, force: true });
});

describe("a data loader under the docs dev server", () => {
  it.each([
    {
      change: "a file its watch matches is edited",
      make: (attempt: number) => write("inputs/edited.txt", `rewritten ${attempt}`),
      fresh: (code: string) => code.includes("rewritten"),
    },
    {
      change: "a module it imports is edited",
      make: (attempt: number) => write("tag.js", `export const tag = "retagged ${attempt}";\n`),
      fresh: (code: string) => code.includes("retagged"),
    },
  ])("serves its new output once $change", async ({ make, fresh }) => {
    expect(await servedAfter(make, fresh)).toSatisfy(fresh);
  }, 60_000);
});
