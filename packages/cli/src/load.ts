import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  compile,
  type KumikiError,
  type Program,
  type RegisteredCapabilities,
} from "@kumikijs/compiler";
import {
  nodeEpisodeLogReader,
  nodeRuntimeBundlePath,
  resolveBuiltinIcons,
} from "@kumikijs/compiler/node";
import type { AppShape, TestResult } from "@kumikijs/runtime";
import { explainHint, formatDiagnostic } from "./diagnostic.ts";
import { installTestDoubles, PAGE_URL } from "./harness.ts";
import { definitionOf, loadSource } from "./store.ts";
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

export type LoadOptions = {
  includeTests?: boolean;
  /** Has each effect read what a scenario scripts for it by the types of its `out=`. */
  scriptedResults?: boolean;
  sourcePath?: string;
  /** Draws the built-in icons from this CLI's own set, so no module of the program's project runs. */
  toolchainIcons?: boolean;
  moduleDir?: string;
};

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
): Promise<{
  app: LoadedApp & Tested;
  createApp: () => LoadedApp;
  program: Program;
  warnings: KumikiError[];
}> {
  // The module imports the runtime bundle instead of carrying a copy of it, so it is small to write
  // and to read back. The query gives each load in a process a runtime of its own, and is the same
  // from one run to the next, so Node's compile cache reads the runtime back rather than growing.
  const load = `?load=${nextLoad()}`;
  const result = compile(source, {
    runtimeSpecifier: `${pathToFileURL(nodeRuntimeBundlePath()).href}${load}`,
    capabilities,
    includeTests: opts.includeTests === true,
    scriptedResults: opts.scriptedResults === true,
    exportApp: true,
    ...(opts.sourcePath ? { readEpisodeLog: nodeEpisodeLogReader(opts.sourcePath) } : {}),
    ...(await resolveBuiltinIcons(source, opts.toolchainIcons ? undefined : opts.sourcePath)),
  });
  if (result.kind !== "ok") {
    throw new Error(
      compileFailure(source, [...result.warnings, ...result.errors], opts.sourcePath),
    );
  }

  const dir = fs.mkdtempSync(join(opts.moduleDir ?? tmpdir(), "kumiki-smoke-"));
  const file = join(dir, "app.mjs");
  fs.writeFileSync(file, result.js);
  let app: LoadedApp & Tested;
  let createApp: () => LoadedApp;
  try {
    // Read off the module, not `globalThis`: a load that overlaps this one writes the same globals.
    ({ default: app, createApp } = await import(`${pathToFileURL(file).href}${load}`));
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
  return { app, createApp, program: result.program, warnings: result.warnings };
}

function compileFailure(source: string, diagnostics: KumikiError[], sourcePath?: string): string {
  const lines = [...diagnosticLines(source, diagnostics), ...explainHint(diagnostics)];
  return `compile failed${sourcePath ? ` (${sourcePath})` : ""}:\n${lines.join("\n")}`;
}

/** Each diagnostic of a `compile` of `source`, with the `test` it sits in when there is one. */
function diagnosticLines(source: string, diagnostics: KumikiError[]): string[] {
  if (diagnostics.length === 0) return [];
  const store = loadSource(source);
  return diagnostics.map((d) => {
    const { layer, name } = definitionOf(store, d) ?? {};
    return `${formatDiagnostic(d)}${layer === "test" && name ? ` (in test "${name}")` : ""}`;
  });
}

export function printWarnings(source: string, warnings: KumikiError[]): void {
  for (const line of diagnosticLines(source, warnings)) console.error(line);
}
