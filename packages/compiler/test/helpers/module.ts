import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { codegen, compile, type ExtendedCodegenOptions, lex, parse } from "@kumikijs/compiler";
import type { AppShape, TestResult } from "@kumikijs/runtime";
import { expect } from "vitest";
import { removeScratch } from "./scratch.ts";

// Under the package: what `importModule` writes imports `@kumikijs/runtime` by name.
const TMP_ROOT = resolve(import.meta.dirname, "..", "test-tmp");

/** Options under which a generated module can be imported and its app instantiated. */
export const LOADABLE = { runtimeSpecifier: "@kumikijs/runtime", exportApp: true } as const;

export type ReducerShape = {
  name: string;
  apply: (
    live: Record<string, unknown>,
    payload: Record<string, unknown>,
  ) => { slots: Record<string, unknown> };
};

/** What `node --check` reports about `file` on a stack of `stackKb` KB: "" when it parses, its error line otherwise. */
export function parseErrorOn(stackKb: number, file: string): string {
  const run = spawnSync(process.execPath, [`--stack-size=${stackKb}`, "--check", file], {
    encoding: "utf8",
  });
  if (run.status === 0) return "";
  return run.stderr.split("\n").find((l) => /Error/.test(l)) ?? `exit ${run.status}`;
}

/** Writes `content` to `name` in a fresh directory under `root` and returns its path. */
export function writeTmpFile(root: string, prefix: string, name: string, content: string): string {
  mkdirSync(root, { recursive: true });
  const file = join(mkdtempSync(join(root, `${prefix}-`)), name);
  writeFileSync(file, content);
  return file;
}

/**
 * Imports generated ESM as a fresh module instance, then removes its file. A module that fails
 * to load stays under `test/test-tmp`, where its stack trace points, and nothing removes it.
 */
export async function importModule<T>(js: string, prefix = "module"): Promise<T> {
  const file = writeTmpFile(TMP_ROOT, prefix, "app.mjs", js);
  const mod = (await import(`${pathToFileURL(file).href}?t=${Date.now()}`)) as T;
  removeScratch(dirname(file));
  return mod;
}

/** The generated module for `src`, failing the test with every diagnostic when it does not compile. */
export function compileOrFail(
  src: string,
  opts: ExtendedCodegenOptions = { runtimeSpecifier: "./runtime.js" },
): string {
  const result = compile(src, opts);
  if (result.kind !== "ok") {
    expect.fail(result.errors.map((e) => `${e.code} ${e.message}`).join("\n"));
  }
  return result.js;
}

/** What running each `test` definition of `src`'s generated module reports, in order. */
export async function testResultsOf(src: string, prefix = "tests"): Promise<TestResult[]> {
  const mod = await importModule<{ default: { _tests: { run: () => TestResult }[] } }>(
    compileOrFail(src, { ...LOADABLE, includeTests: true }),
    prefix,
  );
  return mod.default._tests.map((t) => t.run());
}

/** A fresh app instance from `src`'s generated module. */
export async function loadApp<T>(src: string, prefix?: string): Promise<T> {
  const mod = await importModule<{ createApp: () => T }>(compileOrFail(src, LOADABLE), prefix);
  return mod.createApp();
}

/**
 * What a fresh app instance from `src` renders at its first route. `live` is written over its
 * slots' values first, the way a value a provider hands back can hold what no literal spells, such
 * as the nullish field an HTTP JSON body omits.
 */
export async function renderedRoot<N>(
  src: string,
  opts: { prefix?: string; live?: Record<string, unknown> } = {},
): Promise<N> {
  const app = await loadApp<{ routes: { tile: () => N | undefined }[]; live: object }>(
    src,
    opts.prefix,
  );
  Object.assign(app.live, opts.live);
  const tree = app.routes[0]?.tile();
  if (tree === undefined) expect.fail("the app routes nothing to its first route");
  return tree;
}

/** Where a `Decoder.Json(T)` check stops: the predicate or shape refused, and the path to it. */
export type DecodeFailure = { kind: string; args: unknown[]; path: unknown[] };

/** A `Decoder.Json(T)` check: the `T` it read from the value, or where that value is no `T`. */
export type DecodeCheck = (
  v: unknown,
) => { kind: "ok"; value: unknown } | { kind: "err"; value: DecodeFailure };

/** The `decode` the compiled effect `effect` of `src` hands its capability's provider. */
export async function decodeHandedBy(src: string, effect = "load"): Promise<unknown> {
  const mod = await importModule<{ default: AppShape }>(compileOrFail(src, LOADABLE), "decoder");
  const eff = mod.default.effects[effect];
  if (!eff) expect.fail(`the program no longer declares \`${effect}\``);
  let seen: { decode?: unknown } | undefined;
  const caps = {
    provider: () => async (req: { decode?: unknown }) => {
      seen = req;
      return { kind: "ok", value: null };
    },
  } as unknown as Parameters<typeof eff.invoke>[1];
  await eff.invoke(undefined, caps, new AbortController().signal);
  if (!seen) expect.fail(`\`${effect}\` did not reach its provider`);
  return seen.decode;
}

/** The reducer `name` of a fresh app instance from `src`. */
export async function loadReducer(src: string, name: string): Promise<ReducerShape> {
  const app = await loadApp<{ reducers: ReducerShape[] }>(src, "reducer");
  const reducer = app.reducers.find((r) => r.name === name);
  if (!reducer) expect.fail(`the compiled module has no reducer named ${name}`);
  return reducer;
}

/** The generated line declaring `function <name>`, which is where a fn body's lowering lands. */
export function fnLowering(src: string, name = "probe"): string {
  const line = compileOrFail(src)
    .split("\n")
    .find((l) => l.includes(`function ${name}`));
  if (line === undefined) expect.fail(`no \`function ${name}\` in the generated module`);
  return line;
}

/**
 * The loops of a generated module that compute implicit keys, by name. Which loops compute them
 * shows only in the module, not in what it renders.
 */
export const keyedLoopsIn = (js: string): string[] => [
  ...new Set(Array.from(js.matchAll(/_loop\(("[^"]*"), /g), (m) => JSON.parse(m[1] as string))),
];

/** The generated module for `src` without running `check` first. */
export const loweredOf = (src: string): string =>
  codegen(parse(lex(src)), { runtimeSpecifier: "./runtime.js" }).js;

/** A test the generated module carries; running it gives its report. */
export type GeneratedTest = { name: string; run: () => TestResult };

/**
 * The app a module generated with `includeTests` exports, as `A` plus its tests in the order
 * written. Its tests share one slot table, so what one leaves shows in the next.
 */
export async function loadTestedApp<A = object>(
  js: string,
  prefix?: string,
): Promise<A & { _tests: GeneratedTest[] }> {
  return (await importModule<{ default: A & { _tests: GeneratedTest[] } }>(js, prefix)).default;
}

/** The tests `src` generates, in the order written, on one fresh app instance. */
export async function loadTests(src: string, prefix?: string): Promise<GeneratedTest[]> {
  return (await loadTestedApp(compileOrFail(src, { ...LOADABLE, includeTests: true }), prefix))
    ._tests;
}

/** Runs the test of `tests` called `name`; a name it lacks fails the test rather than skipping. */
export function runTest(tests: GeneratedTest[], name: string): TestResult {
  const test = tests.find((t) => t.name === name);
  if (!test) expect.fail(`no generated test named ${name}`);
  return test.run();
}
