import {
  atPageRoot,
  readHttpFixture,
  smokeFile,
  smokeLines,
  testFile,
  useHttpFixture,
} from "@kumikijs/cli";
import { A11Y_CODES, compile, type KumikiError, lex, parse, placeOf } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader, readProgram, resolveCapabilities } from "@kumikijs/compiler/node";
import { exampleLabel } from "@kumikijs/examples";
import { _stdlib, mount, type TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { withRoot } from "./dom.ts";
import { loadApp } from "./load.ts";

const fmtErrors = (errors: KumikiError[]): string =>
  errors.map((e) => `${e.code} ${e.kind} @ ${placeOf(e.pos)}: ${e.message}`).join("\n");

const stdlibHelpers = new Set(Object.keys(_stdlib));

function expectCompiles(file: string): void {
  const source = readProgram(file);
  const capabilities = resolveCapabilities(file);
  const bundled = compile(source, {
    runtimeSpecifier: "./runtime.js",
    bundle: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
    capabilities,
  });
  if (bundled.kind === "fail") throw new Error(`failed to compile:\n${fmtErrors(bundled.errors)}`);

  const strict = compile(source, {
    runtimeSpecifier: "./runtime.js",
    capabilities,
    strictA11y: true,
  });
  const a11y = strict.kind === "fail" ? strict.errors.filter((e) => A11Y_CODES.has(e.code)) : [];
  expect(fmtErrors(a11y)).toBe("");

  if (strict.kind === "ok") {
    // A dropped value argument renders as "", which the DOM check below cannot tell apart.
    expect(strict.js).not.toContain("_s.show(undefined)");
    const helpers = [...strict.js.matchAll(/_s\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1] as string);
    expect(helpers.filter((h) => !stdlibHelpers.has(h))).toEqual([]);
  }
}

function textNodesEqual(root: HTMLElement, token: string): string[] {
  const hits: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if ((node.textContent ?? "").trim() === token) hits.push(node.textContent ?? "");
  }
  return hits;
}

/** The paths at which an example breaks on purpose, to show what is left standing. */
const BREAKS_AT: Readonly<Record<string, readonly string[]>> = {
  "features/92-panic-boundary.kumiki": ["/boom"],
  "regressions/a-toast-goes-with-its-app.kumiki": ["/boom"],
  "regressions/index-read-receivers.kumiki": ["/read-field", "/read-stray"],
  "regressions/list-index-write.kumiki": ["/outside", "/negative", "/read-outside"],
  "regressions/map-index-absent-key.kumiki": ["/read-missing"],
  "regressions/replay-runs-app-error.kumiki": ["/past-the-end"],
  "regressions/route-and-panic-typed.kumiki": ["/boom", "/broken"],
  "regressions/route-target-list.kumiki": ["/list"],
  "regressions/test-event-omitted-fields.kumiki": ["/boom", "/broken"],
  "regressions/tile-mount-loop-several-reducers.kumiki": ["/flicker"],
  "regressions/tile-mount-loop-stopped.kumiki": ["/flicker"],
};

async function expectSurvivesSmoke(file: string): Promise<void> {
  const run = await smokeFile(file, resolveCapabilities(file));
  const broke = new Set(run.issues.map(({ opened }) => opened));
  const detail = smokeLines(run, { pathOption: "--path" }).join("\n");
  expect([...broke], detail).toEqual(BREAKS_AT[exampleLabel(file)] ?? []);
  expect(run.rendered, detail).toBe(true);

  useHttpFixture(readHttpFixture(file));
  const app = await loadApp(file);
  atPageRoot();
  await withRoot(async (root) => {
    const handle = mount(app, root);
    try {
      expect(textNodesEqual(root, "undefined")).toEqual([]);
    } finally {
      handle.dispose();
    }
  });
}

/**
 * What is wrong with `results` as the run of the test blocks `names`: each block that failed, with
 * what its result says, and each block the run gave no result.
 */
export function testBlockFailures(
  names: readonly string[],
  results: readonly TestResult[],
): string[] {
  const said = ({ expected, actual, diffAt, error }: TestResult): string =>
    JSON.stringify({ expected, actual, diffAt, error });
  const ran = new Set(results.map((r) => r.name));
  return [
    ...results.filter((r) => !r.pass).map((r) => `${r.name} failed: ${said(r)}`),
    ...names.filter((name) => !ran.has(name)).map((name) => `${name} has no result`),
  ];
}

/** Every test block in the file at `file` passes, as `kumiki test` runs them. */
async function expectTestBlocksPass(file: string): Promise<void> {
  const { defs } = parse(lex(readProgram(file)));
  const names = defs.flatMap((d) => (d.kind === "TestDef" ? [d.name] : []));
  // `testFile` compiles and imports the program again, with its tests included; skip that when it
  // has none.
  if (names.length === 0) return;
  const results = await testFile(file, resolveCapabilities(file));
  const failures = testBlockFailures(names, results);
  expect(failures, failures.join("\n")).toEqual([]);
}

/** One thing the corpus guard asks of every example: `run` throws when the example at a path fails it. */
export type ExampleCheck = { name: string; run: (file: string) => void | Promise<void> };

export const exampleChecks: readonly ExampleCheck[] = [
  {
    name: "compiles, passes strict a11y, and calls only helpers the runtime has",
    run: expectCompiles,
  },
  { name: "mounts, survives smoke, and renders no literal undefined", run: expectSurvivesSmoke },
  { name: "passes its own test blocks", run: expectTestBlocksPass },
];

/** The corpus guard for each of `files`: every one of `exampleChecks`. */
export function describeExamples(files: readonly string[]): void {
  describe.each(files.map((file) => ({ file, name: exampleLabel(file) })))("$name", ({ file }) => {
    it.each(exampleChecks)("$name", ({ run }) => run(file));
  });
}
