import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { settled } from "./dom.ts";
import { TMP_ROOT } from "./load.ts";

/** A layout `kumiki build` writes, as its flags name it. */
export type Layout = { flags: string; options: BuildOptions };

export const DEFAULT_LAYOUT: Layout = { flags: "no flags", options: {} };

/** The layouts a build links: one file a runtime module, and all of it one file. */
export const LINKED_LAYOUTS: readonly Layout[] = [
  { flags: "--minify", options: { minify: true } },
  { flags: "--bundle", options: { bundle: true } },
];

/** `kumiki build` of the program at `file`, in a directory of its own. */
export async function buildOf(file: string, options: BuildOptions): Promise<string> {
  return buildInto(mkdtempSync(join(TMP_ROOT, "built-")), file, options);
}

async function buildInto(outDir: string, file: string, options: BuildOptions): Promise<string> {
  const report = await buildFile(file, outDir, options);
  if (report.kind === "fail") {
    throw new Error(`${file}: ${report.errors.map((e) => `${e.code} ${e.message}`).join(", ")}`);
  }
  return outDir;
}

/** `kumiki build` of the program `source`, in a directory of its own. */
export async function buildOfSource(source: string, options: BuildOptions): Promise<string> {
  const file = join(mkdtempSync(join(TMP_ROOT, "built-")), "app.kumiki");
  writeFileSync(file, source);
  return buildInto(dirname(file), file, options);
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

/** What the page built from `file` with `options` shows once it has settled, on a page of its own. */
async function pageOf(file: string, options: BuildOptions): Promise<string> {
  const outDir = await buildOf(file, options);
  useHttpFixture(readHttpFixture(file));
  clearStorage();
  atPageRoot();
  document.head.replaceChildren();
  const root = await openBuilt(outDir);
  await settled();
  return root.innerHTML;
}

/** Each of `files` shows the page its default build shows, whichever layout it is built to. */
export function describeBuiltExamples(files: readonly string[]): void {
  describe("every example shows the same page from each layout kumiki build writes", () => {
    it.each(files.map((file) => ({ file, name: exampleLabel(file) })))("$name", async ({
      file,
    }) => {
      // A page that shows the time shows the same one from each build.
      vi.useFakeTimers({ toFake: ["Date"] });
      onTestFinished(() => void vi.useRealTimers());
      const page = await pageOf(file, DEFAULT_LAYOUT.options);
      expect(page).not.toBe("");
      for (const { flags, options } of LINKED_LAYOUTS) {
        expect(await pageOf(file, options), flags).toBe(page);
      }
    });
  });
}
