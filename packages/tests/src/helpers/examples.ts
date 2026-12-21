import { readFileSync } from "node:fs";
import { atPageRoot, readHttpFixture, testFile, useHttpFixture } from "@kumikijs/cli";
import { A11Y_CODES, compile, type KumikiError, lex, parse } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader, resolveCapabilities } from "@kumikijs/compiler/node";
import { exampleLabel } from "@kumikijs/examples";
import { _stdlib, mount, smoke, type TestResult } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { withRoot } from "./dom.ts";
import { loadApp } from "./load.ts";

const fmtErrors = (errors: KumikiError[]): string =>
  errors.map((e) => `${e.code} ${e.kind} @ ${e.pos.line}:${e.pos.col}: ${e.message}`).join("\n");

const stdlibHelpers = new Set(Object.keys(_stdlib));

function expectCompiles(file: string): void {
  const source = readFileSync(file, "utf8");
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

async function expectSurvivesSmoke(file: string): Promise<void> {
  useHttpFixture(readHttpFixture(file));
  const app = await loadApp(file);
  atPageRoot();
  await withRoot(async (root) => {
    const report = await smoke(app, root, { settleMs: 20 });
    const detail = report.issues
      .map((i) => `  [${i.phase}] ${i.message}${i.trigger ? ` (on ${i.trigger})` : ""}`)
      .join("\n");
    expect(report.ok, detail).toBe(true);
    expect(report.rendered).toBe(true);
  });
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
  const { defs } = parse(lex(readFileSync(file, "utf8")));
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
