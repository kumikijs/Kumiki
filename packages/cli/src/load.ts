import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { compile, type KumikiError, type RegisteredCapabilities } from "@kumikijs/compiler";
import { nodeEpisodeLogReader, nodeRuntimeBundlePath } from "@kumikijs/compiler/node";
import type { AppShape, TestResult } from "@kumikijs/runtime";
import { formatDiagnostic } from "./diagnostic.ts";
import { installTestDoubles, PAGE_URL } from "./harness.ts";
import { builtinIconSubset } from "./icons.ts";
import { loadSource } from "./store.ts";
import { messageOf } from "./text.ts";

let domReady: Promise<void> | null = null;
export function ensureDom(): Promise<void> {
  domReady ??= registerDom().catch((err: unknown) => {
    // A failed import must not poison every later call.
    domReady = null;
    throw err;
  });
  return domReady;
}

async function registerDom(): Promise<void> {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  GlobalRegistrator.register({ url: PAGE_URL });
  installTestDoubles();
}

let lastTurn: Promise<unknown> = Promise.resolve();

/**
 * Runs `run` once every run asked for before it has settled. The headless page is one per process,
 * and a run uses all of it: its storage, its location, its HTTP fixture. A `run` that asks for a
 * turn itself waits for its own end. One whose `signal` is aborted by the time its turn comes is
 * skipped.
 */
export function inTurn<T>(run: () => Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  const turn = lastTurn.then(() => {
    signal?.throwIfAborted();
    return run();
  });
  lastTurn = turn.catch(() => undefined);
  return turn;
}

export type LoadedApp = AppShape & { live: Record<string, unknown> };

export type TestRunner = { name: string; kind: string; run: () => TestResult };

type CoverageCat = { total: string[]; used: string[] };
export type Coverage = { reducers: CoverageCat; tiles: CoverageCat; effects: CoverageCat };

/** What codegen hangs on the app of a module compiled with its tests. */
type Tested = { _tests?: TestRunner[]; _coverage?: Coverage };

/**
 * The count of loads this process has made. It is kept on `globalThis` so that a copy of this
 * module evaluated again, as a test runner that resets its modules does, counts on instead of
 * handing out a number a load already has.
 */
const LOADS = Symbol.for("@kumikijs/cli/loads");

function nextLoad(): number {
  const counts = globalThis as { [LOADS]?: number };
  counts[LOADS] = (counts[LOADS] ?? 0) + 1;
  return counts[LOADS];
}

type LoadOptions = { includeTests?: boolean; sourcePath?: string; moduleDir?: string };

export async function loadApp(
  source: string,
  capabilities: RegisteredCapabilities = [],
  opts: LoadOptions = {},
): Promise<LoadedApp> {
  return (await compileForLoad(source, capabilities, opts)).app;
}

export async function compileForLoad(
  source: string,
  capabilities: RegisteredCapabilities,
  opts: LoadOptions,
): Promise<{ app: LoadedApp & Tested; warnings: KumikiError[] }> {
  // The module imports the runtime bundle instead of carrying a copy of it, so it is small to write
  // and to read back. The query gives each load in a process a runtime of its own, and is the same
  // from one run to the next, so Node's compile cache reads the runtime back rather than growing.
  const load = `?load=${nextLoad()}`;
  const baseOpts = {
    runtimeSpecifier: `${pathToFileURL(nodeRuntimeBundlePath()).href}${load}`,
    capabilities,
    includeTests: opts.includeTests === true,
    exportApp: true,
    ...(opts.sourcePath ? { readEpisodeLog: nodeEpisodeLogReader(opts.sourcePath) } : {}),
  } as const;
  const first = compile(source, baseOpts);
  if (first.kind !== "ok") {
    throw new Error(compileFailure(source, [...first.warnings, ...first.errors], opts.sourcePath));
  }

  let result = first;
  const icons = opts.sourcePath ? await builtinIconSubset(opts.sourcePath, first.usedIcons) : null;
  if (icons) {
    const second = compile(source, { ...baseOpts, icons });
    if (second.kind === "ok") result = second;
  }

  const dir = fs.mkdtempSync(join(opts.moduleDir ?? tmpdir(), "kumiki-smoke-"));
  const file = join(dir, "app.mjs");
  fs.writeFileSync(file, result.js);
  let app: LoadedApp & Tested;
  try {
    // Read off the module, not `globalThis`: a load that overlaps this one writes the same globals.
    ({ default: app } = await import(`${pathToFileURL(file).href}${load}`));
  } catch (e) {
    // The module stays, and the error names it, so the code that threw can be read.
    throw new Error(`${file} threw as it loaded: ${messageOf(e)}`, { cause: e });
  }
  // Loaded, the module is not read again. The retries absorb a lock another process holds for a
  // moment; one held longer leaves the directory behind rather than failing a load that succeeded.
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // The load's result does not depend on the cleanup.
  }
  return { app, warnings: result.warnings };
}

function compileFailure(source: string, diagnostics: KumikiError[], sourcePath?: string): string {
  const lines = diagnosticLines(source, diagnostics);
  return `compile failed${sourcePath ? ` (${sourcePath})` : ""}:\n${lines.join("\n")}`;
}

/** Each diagnostic of a `compile` of `source`, with the `test` it sits in when there is one. */
function diagnosticLines(source: string, diagnostics: KumikiError[]): string[] {
  if (diagnostics.length === 0) return [];
  // `compile` returned diagnostics rather than throwing, so the source parsed.
  const tests = loadSource(source).defs.filter((e) => e.layer === "test");
  return diagnostics.map((d) => {
    const test = tests.find(
      ({ range }) => d.pos.line >= range.startLine && d.pos.line <= range.endLine,
    );
    return `${formatDiagnostic(d)}${test ? ` (in test "${test.name}")` : ""}`;
  });
}

export function printWarnings(source: string, warnings: KumikiError[]): void {
  for (const line of diagnosticLines(source, warnings)) console.error(line);
}
