import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import type {
  AppShape,
  EpisodeLogEntry,
  EpisodeLogger,
  EpisodeLoggerOptions,
  EpisodeMockPolicy,
  EpisodeStep,
  RenderToStringOptions,
  RenderToStringResult,
  Scenario,
  ScenarioStep,
} from "@kumikijs/runtime";
import {
  createEpisodeLogger,
  renderToString,
  replayEpisodes,
  runScenario,
} from "@kumikijs/runtime";
import { expect } from "vitest";
import { withRoot } from "./dom.ts";
import { loadApp, writeSource } from "./load.ts";
import { failureDetail } from "./scenario.ts";

export type ReducerStep = Extract<EpisodeStep, { kind: "reducer" }>;

/** An app as a load hands it back, with its `live` map, which replay reads and writes. */
export type LiveApp = AppShape & { live: Record<string, unknown> };

/** The first reducer step of `ep`. */
export function reducerStep(ep: EpisodeLogEntry): ReducerStep {
  const step = ep.steps.find((s) => s.kind === "reducer");
  if (!step) throw new Error("episode has no reducer step");
  return step as ReducerStep;
}

/** An episode as the log keeps it, less its id and the times each line was written. */
export function untimed(ep: EpisodeLogEntry): unknown {
  const { ts: _ts, ...trigger } = ep.trigger;
  return {
    trigger,
    status: ep.status,
    steps: ep.steps.map(({ ts: _stepTs, ...step }) => step),
  };
}

/** What the server answers for `app`, and the bootstrap episode it keeps, as a log holds it. */
export async function recordedRender(
  app: AppShape,
  options: RenderToStringOptions = {},
): Promise<{ rendered: RenderToStringResult; recorded: EpisodeLogEntry }> {
  const lines: string[] = [];
  const rendered = await renderToString(app, {
    ...options,
    onEpisode: (ep) => lines.push(JSON.stringify(ep)),
  });
  expect(lines).toHaveLength(1);
  return { rendered, recorded: JSON.parse(lines[0] as string) };
}

/** The slot values the recorded reducer produced — what a replay must land on. */
export function afterValues(ep: EpisodeLogEntry): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const d of reducerStep(ep)["slot-diffs"] ?? []) out[d.name] = d.after;
  return out;
}

/** Drive one scenario step through the live runtime and return the one episode it wrote. */
export async function recordOne(
  load: () => Promise<AppShape>,
  step: ScenarioStep,
): Promise<EpisodeLogEntry> {
  const app = await load();
  const logger = createEpisodeLogger({ memoryMax: 10 });
  const report = await withRoot((root) =>
    runScenario(app, root, { steps: [step] }, { episodeLogger: logger }),
  );
  expect(report.ok, failureDetail(report)).toBe(true);
  const eps = logger.list();
  expect(eps).toHaveLength(1);
  // Through JSON, because that is how an episode reaches `kumiki replay`.
  return JSON.parse(JSON.stringify(eps[0])) as EpisodeLogEntry;
}

/** Replay `ep` against a fresh load of the app, answering its effects as `mocks` says. */
export async function replayEpisode(
  load: () => Promise<AppShape>,
  ep: EpisodeLogEntry,
  mocks: Record<string, EpisodeMockPolicy> = {},
): Promise<ReturnType<typeof replayEpisodes>> {
  const app = (await load()) as LiveApp;
  return replayEpisodes({
    app: {
      live: app.live,
      slots: app.slots,
      reducers: app.reducers,
      effects: app.effects,
      caps: app.caps,
      http: app.http,
    },
    episodes: [ep],
    mocks,
    observer: () => "continue",
  });
}

/**
 * Run the `.scenario.json` beside `example` through the live runtime, check it passed, and return
 * the log it recorded, through JSON.
 */
export async function recordScenario(example: string): Promise<EpisodeLogEntry[]> {
  const scenario = JSON.parse(
    readFileSync(example.replace(/\.kumiki$/, ".scenario.json"), "utf8"),
  ) as Scenario;
  const app = await loadApp(example);
  const logger = createEpisodeLogger();
  const report = await withRoot((root) =>
    runScenario(app, root, scenario, { episodeLogger: logger }),
  );
  expect(report.ok, failureDetail(report)).toBe(true);
  return JSON.parse(JSON.stringify(logger.list())) as EpisodeLogEntry[];
}

/** A copy of `example` whose fixture is `log`, for the `episode-test`s that read one. */
export function withFixture(example: string, log: EpisodeLogEntry[]): string {
  const name = basename(example, ".kumiki");
  const path = writeSource(`${name}/${name}`, readFileSync(example, "utf8"));
  const lines = log.map((ep) => `${JSON.stringify(ep)}\n`).join("");
  writeFileSync(path.replace(/\.kumiki$/, ".fixture.jsonl"), lines);
  return path;
}

/** What {@link throwingLogger} throws, as a host's episode sink that went offline would. */
export const SINK_DOWN = "episode sink offline";

/** `when`, holding for the first call it would hold for and for none after it. */
export function firstTime<Args extends unknown[]>(
  when: (...args: Args) => boolean = () => true,
): (...args: Args) => boolean {
  let held = false;
  return (...args) => {
    if (held || !when(...args)) return false;
    held = true;
    return true;
  };
}

/**
 * The built-in logger, made with `options`, whose `method` does its work and then throws
 * {@link SINK_DOWN}, each time `when` holds for what it was handed. With `before`, it throws in
 * place of the work, as a host's logger that fails before it hands the call on.
 */
export function throwingLogger<M extends keyof EpisodeLogger>(
  method: M,
  when: (...args: Parameters<EpisodeLogger[M]>) => boolean,
  { before = false, ...options }: EpisodeLoggerOptions & { before?: boolean } = {},
): EpisodeLogger {
  const logger = createEpisodeLogger(options);
  const work = logger[method] as (...args: Parameters<EpisodeLogger[M]>) => unknown;
  const throwing = (...args: Parameters<EpisodeLogger[M]>): unknown => {
    if (before && when(...args)) throw new Error(SINK_DOWN);
    const out = work(...args);
    if (!before && when(...args)) throw new Error(SINK_DOWN);
    return out;
  };
  return { ...logger, [method]: throwing };
}
