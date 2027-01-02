import { appendFileSync, readFileSync } from "node:fs";
import {
  type KumikiError,
  onlyHostAnswers,
  type Program,
  type RegisteredCapabilities,
  registeredNames,
} from "@kumikijs/compiler";
import { readProgram } from "@kumikijs/compiler/node";
import {
  appPages,
  createEpisodeLogger,
  type EffectScripts,
  type EpisodeLogger,
  effectScriptProblems,
  isPanic,
  patternAt,
  reportText,
  runScenario,
  type Scenario,
  type ScenarioReport,
  smoke,
  type TestResult,
} from "@kumikijs/runtime";
import {
  clearStorage,
  effectScriptsPath,
  type HttpFixture,
  httpFixturePath,
  openPage,
  readEffectScripts,
  readHttpFixture,
  useHttpFixture,
} from "./harness.ts";
import {
  type Coverage,
  compileForLoad,
  ensureDom,
  inTurn,
  type LoadedApp,
  type LoadOptions,
  printWarnings,
  type TestRunner,
} from "./load.ts";
import { loadProviders, providerProblems } from "./providers.ts";
import { stepLines, verdictOf } from "./scenario-trace.ts";
import { type SmokeRun, smokeLines } from "./smoke-report.ts";
import { messageOf } from "./text.ts";

/** What every run on the page takes. */
type RunOptions = {
  /**
   * Gives the run up. One whose turn has not come is skipped, and a smoke or a scenario under way
   * ends at its current wait.
   */
  signal?: AbortSignal | undefined;
};

/** The results a smoke run answers effects with, and the file they are read from. */
type ScriptsFile = { doc: unknown; file: string };

function scriptsBeside(sourcePath: string | undefined): ScriptsFile | null {
  const read = sourcePath ? readEffectScripts(sourcePath) : null;
  return sourcePath && read ? { ...read, file: effectScriptsPath(sourcePath) } : null;
}

/** The results of `scripts`, once they are found to be ones `app` can be given. */
function scriptsFor(app: LoadedApp, scripts: ScriptsFile | null): EffectScripts {
  if (scripts === null) return {};
  const problems = effectScriptProblems(scripts.doc, app);
  if (problems.length > 0) {
    throw new Error(
      [`${scripts.file} does not answer the effects of the program:`, ...problems].join("\n  "),
    );
  }
  return scripts.doc as EffectScripts;
}

/** A path given to a run at which the app has no page of its own. */
export class NoPageError extends Error {}

/**
 * Where to open an app to see the pages `program` writes: each at its own path, and then the `given`
 * ones, which a page whose pattern has a parameter needs.
 */
function visitsOf({ routes }: LoadedApp, program: Program, given: readonly string[]) {
  const writes = (pattern: string): boolean =>
    program.defs.some((d) => d.kind === "AppDef" && d.routes.some((r) => r.path === pattern));
  const patterns = appPages(routes).filter((p) => p.pattern !== "/404" || writes("/404"));
  const own = patterns.flatMap(({ pattern, path }) =>
    path === undefined ? [] : [{ pattern, path }],
  );
  const asked = given.map((path) => {
    const pattern = patternAt(routes, path);
    if (path.startsWith("/") && patterns.some((p) => p.pattern === pattern && p.path !== "/404")) {
      return { pattern, path };
    }
    const known = patterns.map((p) => p.pattern).join(", ");
    throw new NoPageError(`no route of the app is at ${JSON.stringify(path)} (${known})`);
  });
  const visits = [...own, ...asked.filter(({ path }) => !own.some((o) => o.path === path))];
  const visited = new Set(visits.map(({ pattern }) => pattern));
  const paths = visits.map(({ path }) => path);
  return {
    // An app whose every route takes a parameter still has to start.
    paths: paths.length > 0 ? paths : ["/"],
    routes: {
      visited: [...visited],
      notVisited: patterns.flatMap(({ pattern }) => (visited.has(pattern) ? [] : [pattern])),
    },
  };
}

/** Compile + mount + exercise each page of a Kumiki source string; return the smoke report. */
export async function smokeSource(
  source: string,
  capabilities: RegisteredCapabilities = [],
  opts: RunOptions & {
    sourcePath?: string;
    diagnosticsAsIssues?: boolean;
    /** Paths to open beside those of the routes that take no parameter. */
    paths?: readonly string[];
    /** Overrides the fixture read from `sourcePath`; for a source with no file. */
    httpFixture?: HttpFixture | null;
    /**
     * The program whose files of responses and of results answer the run, for a caller that gives
     * no `sourcePath` because those are all it wants read from beside the program.
     */
    fixturesOf?: string;
    /** Milliseconds to settle after each step. Default 20, as the CLI drives it. */
    settleMs?: number;
  } = {},
): Promise<SmokeRun> {
  const program = opts.fixturesOf ?? opts.sourcePath;
  const fixture =
    opts.httpFixture !== undefined ? { responses: opts.httpFixture } : fixtureBeside(program);
  const scripts = scriptsBeside(program);
  return inTurn(async () => {
    await ensureDom();
    const providers = opts.sourcePath ? await loadProviders(opts.sourcePath) : undefined;
    const {
      app,
      createApp,
      program: written,
      warnings,
    } = await compileForLoad(source, capabilities, {
      ...opts,
      scriptedResults: scripts !== null,
    });
    const effects = scriptsFor(app, scripts);
    const hostCapabilities = new Set([...registeredNames(capabilities)].filter(onlyHostAnswers));
    const { paths, routes } = visitsOf(app, written, opts.paths ?? []);
    const run: SmokeRun = {
      ok: true,
      mounted: true,
      rendered: true,
      interactions: 0,
      issues: [],
      diagnostics: [],
      waiting: [],
      routes,
      warnings: opts.sourcePath
        ? [...warnings, ...(await providerProblems(written, opts.sourcePath, capabilities))]
        : warnings,
    };
    for (const [i, path] of paths.entries()) {
      const report = await freshPage(fixture, path, (root) =>
        smoke(i === 0 ? app : createApp(), root, {
          settleMs: opts.settleMs ?? 20,
          diagnosticsAsIssues: opts.diagnosticsAsIssues ?? false,
          effects,
          hostCapabilities,
          ...(providers && { providers }),
          signal: opts.signal,
        }),
      );
      run.ok &&= report.ok;
      run.mounted &&= report.mounted;
      run.rendered &&= report.rendered;
      run.interactions += report.interactions;
      run.issues.push(...report.issues.map((issue) => ({ ...issue, opened: path })));
      run.diagnostics.push(...report.diagnostics);
      for (const left of report.waiting) {
        if (!run.waiting.some(({ effect }) => effect === left.effect)) run.waiting.push(left);
      }
    }
    return run;
  }, opts.signal);
}

/** The responses a run answers requests from, and the file they are read from when there is one. */
type PageFixture = { responses: HttpFixture | null; file?: string };

const NO_FIXTURE: PageFixture = { responses: null };

const fixtureBeside = (sourcePath: string | undefined): PageFixture =>
  sourcePath
    ? { responses: readHttpFixture(sourcePath), file: httpFixturePath(sourcePath) }
    : NO_FIXTURE;

function onFreshPage<T>(
  fixture: PageFixture,
  signal: AbortSignal | undefined,
  run: (root: HTMLElement) => Promise<T>,
): Promise<T> {
  return inTurn(() => freshPage(fixture, "/", run), signal);
}

/**
 * Runs `run` on the page as a first visit to `path` finds it, with an empty root to mount into. For
 * a caller whose turn on the page it already is.
 */
async function freshPage<T>(
  fixture: PageFixture,
  path: string,
  run: (root: HTMLElement) => Promise<T>,
): Promise<T> {
  await ensureDom();
  clearStorage();
  openPage(path);
  useHttpFixture(fixture.responses, fixture.file);
  const root = document.createElement("div");
  document.body.appendChild(root);
  try {
    return await run(root);
  } finally {
    root.remove();
  }
}

type SmokeFileOptions = { diagnosticsAsIssues?: boolean; paths?: readonly string[] };

export async function smokeFile(
  path: string,
  capabilities: RegisteredCapabilities = [],
  opts: SmokeFileOptions = {},
): Promise<SmokeRun> {
  return smokeSource(readProgram(path), capabilities, { ...opts, sourcePath: path });
}

/** CLI entry: print a human-readable report and exit non-zero on failure. */
export async function smokeCmd(
  path: string,
  capabilities: RegisteredCapabilities = [],
  opts: SmokeFileOptions = {},
): Promise<void> {
  const source = readProgram(path);
  let run: SmokeRun;
  try {
    run = await smokeSource(source, capabilities, { ...opts, sourcePath: path });
  } catch (e) {
    if (!(e instanceof NoPageError)) throw e;
    console.error(`invalid --path: ${e.message}`);
    process.exitCode = 2;
    return;
  }
  printWarnings(source, run.warnings);
  const write = run.ok ? console.log : console.error;
  for (const line of smokeLines(run, { program: path, pathOption: "--path" })) write(line);
  printDiagnostics(run, write);
  if (!run.ok) process.exitCode = 1;
}

function printDiagnostics(report: SmokeRun, write: (line: string) => void): void {
  if (report.diagnostics.length === 0) return;
  const byReason = new Map<string, number>();
  for (const { diagnostic } of report.diagnostics) {
    const label = diagnostic.kind === "reconcile-fallback" ? diagnostic.reason : diagnostic.kind;
    byReason.set(label, (byReason.get(label) ?? 0) + 1);
  }
  const summary = [...byReason]
    .sort((a, b) => b[1] - a[1])
    .map(([reason, n]) => `${reason} ×${n}`)
    .join(", ");
  write(`  runtime diagnostics: ${summary}`);
}

/** Compile + mount + drive a scenario; return the structured trace. */
export async function runScenarioSource(
  source: string,
  scenario: Scenario,
  capabilities: RegisteredCapabilities = [],
  opts: RunOptions & { episodeLogger?: EpisodeLogger | null; sourcePath?: string } = {},
): Promise<ScenarioReport & { warnings: KumikiError[] }> {
  const { episodeLogger = null, sourcePath, signal } = opts;
  return onFreshPage(fixtureBeside(sourcePath), signal, async (root) => {
    const { app, warnings } = await compileForLoad(source, capabilities, {
      scriptedResults: true,
      ...(sourcePath ? { sourcePath } : {}),
    });
    const report = await runScenario(app, root, scenario, { settleMs: 20, episodeLogger, signal });
    return { ...report, warnings };
  });
}

function loadScenario(path: string): Scenario {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (e) {
    throw new Error(`could not read scenario ${path}: ${messageOf(e)}`);
  }
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch (e) {
    throw new Error(`${path} is not valid JSON: ${messageOf(e)}`);
  }
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) {
    throw new Error(`${path} is not a scenario: it must be an object with a "steps" array`);
  }
  return doc as Scenario;
}

function episodeLogError(path: string, error: unknown): Error {
  return new Error(`could not write episode log ${path}: ${messageOf(error)}`, { cause: error });
}

/**
 * The in-memory store keeps only the most recent N, so the file is appended from `onEpisode`,
 * which hands each episode over in the order its trigger began, once every episode begun before
 * it has committed. A failed write is held, not thrown: the hook runs inside the
 * runtime's commit, where a throw would read as an error of the app. Nothing is appended after
 * it, so the file has no gap. The app's dispose cancels every effect it launched, so their
 * episodes have committed by the time the run returns. `close` stops the writing all
 * the same, so nothing that commits once the run is over is written, and gives back the held
 * failure.
 */
export function fileEpisodeLogger(path: string): {
  logger: EpisodeLogger;
  close: () => Error | null;
} {
  let failure: { error: unknown } | null = null;
  let closed = false;
  const logger = createEpisodeLogger({
    onEpisode: (ep) => {
      if (closed || failure) return;
      try {
        appendFileSync(path, `${JSON.stringify(ep)}\n`);
      } catch (error) {
        failure = { error };
      }
    },
  });
  return {
    logger,
    close: () => {
      closed = true;
      return failure ? episodeLogError(path, failure.error) : null;
    },
  };
}

/** CLI entry: run a scenario JSON file against a .kumiki file; print the trace. */
export async function runCmd(
  kumikiPath: string,
  scenarioPath: string,
  capabilities: RegisteredCapabilities = [],
  opts: { episodeLog?: string } = {},
): Promise<void> {
  const scenario = loadScenario(scenarioPath);
  const logFile = opts.episodeLog ?? process.env.KUMIKI_EPISODE_LOG;
  if (logFile) {
    // Tried before the scenario runs, or a run that commits no episode never touches the
    // path. Appending nothing keeps what the file already holds.
    try {
      appendFileSync(logFile, "");
    } catch (e) {
      throw episodeLogError(logFile, e);
    }
  }
  const log = logFile ? fileEpisodeLogger(logFile) : null;
  const source = readProgram(kumikiPath);
  const report = await runScenarioSource(source, scenario, capabilities, {
    episodeLogger: log?.logger ?? null,
    sourcePath: kumikiPath,
  });
  const logFailure = log?.close() ?? null;
  printWarnings(source, report.warnings);
  for (const [i, step] of report.steps.entries()) console.log(stepLines(step, i).join("\n"));
  console.log(`\n${verdictOf(report)}`);
  if (logFailure) throw logFailure;
  if (!report.ok) process.exitCode = 1;
}

/** Compile a source with tests included, import it, and run every `test` definition. */
export async function runTestsSource(
  source: string,
  capabilities: RegisteredCapabilities = [],
  opts: { sourcePath?: string } = {},
): Promise<TestResult[]> {
  const run = await inTurn(() => compileAndRunTests(source, capabilities, opts), undefined);
  return run.results;
}

/** `runTestsSource` for a caller whose turn on the page it already is. */
export async function runTestsThisTurn(
  source: string,
  capabilities: RegisteredCapabilities,
  opts: TestsOf,
): Promise<TestResult[]> {
  return (await compileAndRunTests(source, capabilities, opts)).results;
}

/** What a run of tests reads beside their source. */
type TestsOf = Pick<LoadOptions, "sourcePath" | "toolchainIcons">;

function compileAndRunTests(
  source: string,
  capabilities: RegisteredCapabilities,
  opts: TestsOf,
): Promise<{ results: TestResult[]; coverage: Coverage | undefined; warnings: KumikiError[] }> {
  // A test runs no effect, so there is no request for a fixture to answer.
  return freshPage(NO_FIXTURE, "/", async () => {
    const { app, warnings } = await compileForLoad(source, capabilities, {
      includeTests: true,
      ...opts,
    });
    const results = (app._tests ?? []).map((t) => {
      const t0 = performance.now();
      const r = runOne(t);
      return { ...r, ms: Math.round(performance.now() - t0) };
    });
    return { results, coverage: app._coverage, warnings };
  });
}

export function runOne(t: TestRunner): TestResult {
  try {
    return t.run();
  } catch (e) {
    return { name: t.name, pass: false, error: thrownText(e) };
  }
}

/** A panic is the program failing; anything else points at the harness, so it keeps its kind. */
function thrownText(e: unknown): string {
  if (!(e instanceof Error)) return reportText(e);
  return isPanic(e) && e.message !== "" ? e.message : String(e);
}

export async function testFile(
  path: string,
  capabilities: RegisteredCapabilities = [],
): Promise<TestResult[]> {
  return runTestsSource(readProgram(path), capabilities, { sourcePath: path });
}

/** Shared with `kumiki fix`, so a failing test reads the same in both. */
export function failureLines(r: TestResult): string[] {
  const lines: string[] = [];
  if (r.expected !== undefined) lines.push(`  expected: ${r.expected}`);
  if (r.actual !== undefined) lines.push(`  actual:   ${r.actual}`);
  if (r.diffAt !== undefined) {
    const arrow = r.leaf ? `  ${reportText(r.leaf.expected)} -> ${reportText(r.leaf.actual)}` : "";
    lines.push(`  diff at:  ${r.diffAt}${arrow}`);
  }
  if (r.error !== undefined) lines.push(`  error:    ${r.error}`);
  return lines;
}

/** Match a test name against a filter: exact, or a `prefix-*` / `prefix*` wildcard. */
function matchesFilter(name: string, filter: string | undefined): boolean {
  if (!filter) return true;
  if (filter.endsWith("*")) return name.startsWith(filter.slice(0, -1));
  return name === filter;
}

/** Prints coverage per reducer / effect / tile, listing the uncovered. */
function printCoverage(cov: Coverage): void {
  console.log("\ncoverage");
  for (const [label, cat] of [
    ["reducers", cov.reducers],
    ["effects", cov.effects],
    ["tiles", cov.tiles],
  ] as const) {
    const uncovered = cat.total.filter((n) => !cat.used.includes(n));
    const tail = uncovered.length > 0 ? `  (uncovered: ${uncovered.join(", ")})` : "";
    console.log(`  ${label.padEnd(9)} ${cat.used.length}/${cat.total.length}${tail}`);
  }
}

export type TestReport = {
  /** Test results after applying `filter`. */
  results: TestResult[];
  filter: string | undefined;
  total: number;
  passed: number;
  failed: number;
  /** Populated only when `opts.coverage === true`. */
  coverage?: Coverage;
  warnings: KumikiError[];
};

type TestRunOptions = RunOptions & Pick<LoadOptions, "toolchainIcons"> & { coverage?: boolean };

export async function runTests(
  path: string,
  filter: string | undefined,
  capabilities: RegisteredCapabilities = [],
  opts: TestRunOptions = {},
): Promise<TestReport> {
  return testReportOf(readProgram(path), path, filter, capabilities, opts);
}

async function testReportOf(
  source: string,
  path: string,
  filter: string | undefined,
  capabilities: RegisteredCapabilities,
  opts: TestRunOptions,
): Promise<TestReport> {
  const { signal, toolchainIcons = false } = opts;
  const {
    results: all,
    coverage,
    warnings,
  } = await inTurn(
    () => compileAndRunTests(source, capabilities, { sourcePath: path, toolchainIcons }),
    signal,
  );
  const results = all.filter((r) => matchesFilter(r.name, filter));
  const passed = results.filter((r) => r.pass).length;
  return {
    results,
    filter,
    total: results.length,
    passed,
    failed: results.length - passed,
    ...(opts.coverage === true && coverage ? { coverage } : {}),
    warnings,
  };
}

function printTestReport(report: TestReport): number {
  if (report.results.length === 0) {
    if (report.filter) {
      console.error(`no tests match "${report.filter}"`);
      return 1;
    }
    console.log("no tests found");
    return 0;
  }
  for (const r of report.results) {
    // `(1ms)`, or `(100 cases, 23ms)` for a property-test.
    const bits: string[] = [];
    if (r.cases !== undefined) bits.push(`${r.cases} cases`);
    if (r.ms !== undefined) bits.push(`${r.ms}ms`);
    const tag = bits.length > 0 ? ` (${bits.join(", ")})` : "";
    if (r.pass) {
      console.log(`PASS  ${r.name}${tag}`);
      continue;
    }
    console.log(`FAIL  ${r.name}${tag}`);
    for (const line of failureLines(r)) console.log(line);
  }
  console.log(`\n${report.passed}/${report.total} passed`);
  if (report.coverage) printCoverage(report.coverage);
  return report.failed;
}

/** CLI entry: run `test` definitions, print the report, exit non-zero on any failure. */
/** `capabilities` may be a function, asked again for each run a `watch` makes. */
export async function testCmd(
  path: string,
  filter: string | undefined,
  capabilities: RegisteredCapabilities | (() => RegisteredCapabilities) = [],
  opts: { coverage?: boolean; watch?: boolean } = {},
): Promise<void> {
  const runOnce = async (): Promise<number> => {
    // Read once, so the lines the warnings are placed by are the lines that were compiled.
    const source = readProgram(path);
    const registered = typeof capabilities === "function" ? capabilities() : capabilities;
    const report = await testReportOf(source, path, filter, registered, {
      coverage: opts.coverage ?? false,
    });
    printWarnings(source, report.warnings);
    return printTestReport(report);
  };
  if (opts.watch) {
    const runSafe = async (): Promise<void> => {
      try {
        await runOnce();
      } catch (e) {
        console.error(`test run failed: ${messageOf(e)}`);
      }
    };
    const { watchProgram } = await import("./watch-program.ts");
    let runs = Promise.resolve();
    const stop = watchProgram(path, () => {
      runs = runs.then(() => {
        console.log("\n— change detected —");
        return runSafe();
      });
    });
    runs = runs.then(runSafe);
    await runs;
    console.log("\nwatching for changes… (Ctrl-C to stop)");
    process.on("SIGINT", () => {
      stop();
      console.log("\nwatch stopped");
      process.exit(0);
    });
    await new Promise<never>(() => {});
    return;
  }
  const failed = await runOnce();
  if (failed > 0) process.exitCode = 1;
}
