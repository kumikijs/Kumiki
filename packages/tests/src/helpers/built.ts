import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  atPageRoot,
  type BuildOptions,
  buildFile,
  clearStorage,
  readHttpFixture,
  useHttpFixture,
} from "@kumikijs/cli";
import { exampleLabel } from "@kumikijs/examples";
import { kumiki } from "@kumikijs/vite";
import { normalizePath, build as viteBuild } from "vite";
import { describe, expect, it, vi } from "vitest";
import { asOnlyView } from "./dom.ts";
import { TMP_ROOT } from "./load.ts";

/** A way to build the page of a program, whose `app.js` mounts it. */
export type Layout = { name: string; build: (file: string, outDir: string) => Promise<void> };

const kumikiBuild = (name: string, options: BuildOptions): Layout => ({
  name,
  build: async (file, outDir) => {
    const report = await buildFile(file, outDir, options);
    if (report.kind === "fail") {
      throw new Error(`${file}: ${report.errors.map((e) => `${e.code} ${e.message}`).join(", ")}`);
    }
  },
});

const DEFAULT_LAYOUT = kumikiBuild("kumiki build", {});

/** The page of a project that imports the program through the Vite plugin and mounts it itself. */
const VITE_LAYOUT: Layout = {
  name: "vite build",
  build: async (file, outDir) => {
    const main = join(outDir, "main.ts");
    writeFileSync(
      main,
      `import App from ${JSON.stringify(normalizePath(file))};
import { mount } from "@kumikijs/runtime";
const { __kumikiProviders: providers, __kumikiMount } = globalThis;
mount(App, document.getElementById("root"), { providers, ...__kumikiMount });`,
    );
    await viteBuild({
      root: outDir,
      configFile: false,
      logLevel: "silent",
      plugins: [kumiki()],
      build: {
        outDir,
        emptyOutDir: false,
        rolldownOptions: { input: main, output: { entryFileNames: "app.js" } },
      },
    });
  },
};

/** The layouts that link the runtime: one file a runtime module, all of it one file, and Vite's. */
export const LINKED_LAYOUTS: readonly Layout[] = [
  kumikiBuild("kumiki build --minify", { minify: true, hash: false }),
  kumikiBuild("kumiki build --bundle", { bundle: true, hash: false }),
  VITE_LAYOUT,
];

/** Build the program at `file` to `layout`, in a directory of its own. */
export async function buildOf(file: string, layout: Layout): Promise<string> {
  const outDir = mkdtempSync(join(TMP_ROOT, "built-"));
  await layout.build(file, outDir);
  return outDir;
}

/** Build the program `source` to `layout`, in a directory of its own. */
export async function buildOfSource(source: string, layout: Layout): Promise<string> {
  const outDir = mkdtempSync(join(TMP_ROOT, "built-"));
  const file = join(outDir, "app.kumiki");
  writeFileSync(file, source);
  await layout.build(file, outDir);
  return outDir;
}

/**
 * Open the page a build wrote: its `app.js` mounts itself into `#root`. The page has read all of
 * the build by then, so the directory goes.
 */
export async function openBuilt(outDir: string): Promise<HTMLElement> {
  const root = document.createElement("div");
  root.id = "root";
  document.body.replaceChildren(root);
  await import(/* @vite-ignore */ pathToFileURL(join(outDir, "app.js")).href);
  // A lock that outlasts the retries leaves the directory behind rather than failing the test.
  try {
    rmSync(outDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // The page does not depend on the cleanup.
  }
  return root;
}

/** The instant each page opens at, and how long after it the page is read. */
const OPENED_AT = new Date("2026-01-01T12:00:00Z");
const SETTLE_MS = 30;

/** What the page built from `file` to `layout` shows once it has settled, on a page of its own. */
async function pageOf(file: string, layout: Layout): Promise<string> {
  const outDir = await buildOf(file, layout);
  useHttpFixture(readHttpFixture(file));
  clearStorage();
  atPageRoot();
  document.head.replaceChildren();
  // The page's clock is the test's: each build opens at the same instant and is read the same
  // time later however loaded the machine is, and no timer of a page outlives the reading.
  vi.useFakeTimers({ now: OPENED_AT });
  try {
    const root = await openBuilt(outDir);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    return asOnlyView(root.innerHTML);
  } finally {
    vi.useRealTimers();
  }
}

/** Each of `files` shows the page its default build shows, whichever layout it is built to. */
export function describeBuiltExamples(files: readonly string[]): void {
  describe("every example shows the same page from each layout it is built to", () => {
    it.each(files.map((file) => ({ file, name: exampleLabel(file) })))("$name", async ({
      file,
    }) => {
      const page = await pageOf(file, DEFAULT_LAYOUT);
      expect(page).not.toBe("");
      for (const layout of LINKED_LAYOUTS) {
        expect(await pageOf(file, layout), layout.name).toBe(page);
      }
    });
  });
}
