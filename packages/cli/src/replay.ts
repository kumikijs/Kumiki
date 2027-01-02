import { readFileSync } from "node:fs";
import { BUILTIN_EFFECTS, type RegisteredCapabilities } from "@kumikijs/compiler";
import { parseEpisodeLogText, readProgram } from "@kumikijs/compiler/node";
import {
  type EnvDrift,
  type EpisodeLogEntry,
  type EpisodeMockPolicy,
  noEffectNamed,
  type ReplayEvent,
  replayEpisodes,
} from "@kumikijs/runtime";
import { compileForLoad, ensureDom, printWarnings } from "./load.ts";
import { messageOf } from "./text.ts";

export type ReplayCmdOptions = {
  fromLog: string;
  /** Optional `<episode-id>` positional — filters the log to a single episode. */
  episodeId?: string;
  mocks: Record<string, EpisodeMockPolicy>;
  /** `--until-step N` — 1-indexed step counter, counted globally across episodes. */
  untilStep?: number;
};

export function parseMockArg(arg: string): { effect: string; policy: EpisodeMockPolicy } {
  const sep = arg.indexOf(":");
  if (sep === -1) {
    throw new Error(`invalid --mock '${arg}': expected '<effect>: <spec>'`);
  }
  const name = arg.slice(0, sep).trim();
  const spec = arg.slice(sep + 1).trim();
  if (!/^[A-Za-z_][\w-]*$/.test(name)) {
    throw new Error(`invalid --mock '${arg}': '${name}' is not a valid effect name`);
  }
  if (spec === "from-log") return { effect: name, policy: { policy: "from-log" } };
  if (spec === "ignore") return { effect: name, policy: { policy: "ignore" } };
  const call = /^(ok|err)\((.*)\)$/.exec(spec);
  if (!call) {
    throw new Error(
      `invalid --mock '${arg}': expected from-log | ignore | ok(<json>) | err(<json>)`,
    );
  }
  const outcome = call[1] as "ok" | "err";
  const payload = call[2]?.trim() ?? "";
  // A test's mock refuses this too (E0213): the reducer would get a value nobody wrote.
  if (payload === "") {
    throw new Error(
      `invalid --mock '${arg}': an outcome takes exactly one JSON value; write ${outcome}(null) for null`,
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(payload);
  } catch (e) {
    throw new Error(`invalid --mock '${arg}': value is not valid JSON — ${messageOf(e)}`);
  }
  return { effect: name, policy: { policy: "fixed", outcome, value } };
}

function formatEnvDrift(env: EnvDrift): string {
  const parts: string[] = [];
  if (env.live > 0) parts.push(`${env.live} read live`);
  if (env.unused > 0) parts.push(`${env.unused} recorded unused`);
  if (env.malformed > 0) parts.push(`${env.malformed} malformed`);
  return parts.join(", ");
}

function jsonOrNull(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function formatStackForReplay(stack: string, message: string, indent: string): string[] {
  const raw = stack.split("\n");
  const trimmed =
    raw.length > 0 && raw[0] !== undefined && raw[0].includes(message) ? raw.slice(1) : raw;
  const out: string[] = [];
  for (const line of trimmed) {
    const l = line.replace(/\s+$/, "");
    if (l.length === 0) continue;
    out.push(`${indent}${l.trim()}`);
  }
  return out;
}

/** How the trace says a recorded failure no longer reaches the status handler it ran. */
function noLongerRouted({ effect, reducer }: { effect: string; reducer: string }): string {
  return `recorded result of ${effect} is no longer routed to ${reducer}`;
}

export function formatEvent(ev: ReplayEvent): string | null {
  switch (ev.kind) {
    case "episode-start": {
      const target = ev.trigger.target ? ` on ${ev.trigger.target}` : "";
      const missing = ev.entryResultMissing
        ? `  (no recorded result for ${ev.entryResultMissing})`
        : "";
      const unrouted = ev.entryResultUnrouted
        ? `  (${noLongerRouted(ev.entryResultUnrouted)})`
        : "";
      const initMissing = ev.initResultsMissing
        ? `  (no recorded result for app.init ${ev.initResultsMissing.join(", ")})`
        : "";
      // Nothing follows this line, so it says why rather than reading as an episode that did nothing.
      const skipped = ev.entryReducerMissing
        ? `  (not replayed: ${ev.entryReducerMissing.message})`
        : "";
      const taken = ev.takenAsRecorded
        ? "  (taken as recorded: a page's bootstrap holds no effect's value)"
        : "";
      return `episode ${ev.episodeId} — ${ev.trigger.kind}${target}${missing}${unrouted}${initMissing}${skipped}${taken}`;
    }
    case "reducer": {
      const diffs = ev.slotDiffs
        .map((d) => `${d.name}: ${jsonOrNull(d.before)} -> ${jsonOrNull(d.after)}`)
        .join(", ");
      const refused = ev.refused ? "  (refused)" : "";
      const env = ev.env ? `  (env: ${formatEnvDrift(ev.env)})` : "";
      return `  [reducer] ${ev.name}${diffs ? `  ${diffs}` : ""}${refused}${env}`;
    }
    case "bind": {
      const diffs = ev.slotDiffs
        .map((d) => `${d.name}: ${jsonOrNull(d.before)} -> ${jsonOrNull(d.after)}`)
        .join(", ");
      const refused = ev.refused ? `(refused ${jsonOrNull(ev.value)})` : "";
      const said = [diffs, refused].filter((part) => part !== "").join("  ");
      return `  [bind] ${ev.name}${said ? `  ${said}` : ""}`;
    }
    case "effect-start":
      return `  [effect-start] ${ev.name}(${jsonOrNull(ev.args)})`;
    case "effect-end": {
      if (ev.source === "ignored") {
        return `  [effect-end] ${ev.name} (ignored)`;
      }
      if (ev.source === "missing") {
        return `  [effect-end] ${ev.name} (no recorded result left)`;
      }
      const tag = ev.source === "from-log" ? "" : ` (mock:${ev.source})`;
      return `  [effect-end] ${ev.name} ${ev.outcome} = ${jsonOrNull(ev.value)}${tag}`;
    }
    case "effect-cancel":
      return `  [effect-cancel] ${ev.name}`;
    case "effect-skip":
      return `  [effect-skip] ${ev.name}(${jsonOrNull(ev.args)})  (${ev.reason})`;
    case "signal-update":
      return `  [signal-update] dirty=[${ev.dirty.join(",")}]`;
    case "panic": {
      const cat = ev.category ? `:${ev.category}` : "";
      const loc = ev.location ? `  ${ev.location}` : "";
      const lines: string[] = [`  [panic${cat}] ${ev.message}${loc}`];
      if (ev.stack !== undefined) {
        for (const line of formatStackForReplay(ev.stack, ev.message, "    ")) lines.push(line);
      }
      if (ev.cause !== undefined) {
        for (const link of ev.cause) {
          lines.push(`    Caused by: ${link.message}`);
          if (link.stack !== undefined) {
            for (const line of formatStackForReplay(link.stack, link.message, "      ")) {
              lines.push(line);
            }
          }
        }
      }
      return lines.join("\n");
    }
    case "episode-end": {
      // A cut chain's slots are not where it would have ended, so the trace says where it stopped.
      const cut = ev.chainCut ? [`  (${ev.chainCut.message})`] : [];
      const notReplayed = ev.initResultsNotReplayed
        ? [`  (app.init results not replayed: ${ev.initResultsNotReplayed.join(", ")})`]
        : [];
      const unrendered = (ev.renderPanics ?? []).map(
        (p) =>
          `  (recorded render panic at ${p.at}${p.handled ? ", caught by an error-boundary" : ""}, not replayed: ${p.message})`,
      );
      const unrouted = (ev.resultsUnrouted ?? []).map((u) => `  (${noLongerRouted(u)})`);
      const lines = [...cut, ...unrendered, ...notReplayed, ...unrouted];
      return lines.length > 0 ? lines.join("\n") : null;
    }
  }
}

export async function replayCmd(
  kumikiPath: string,
  capabilities: RegisteredCapabilities,
  opts: ReplayCmdOptions,
): Promise<void> {
  await ensureDom();
  const source = readProgram(kumikiPath);
  const { app, warnings } = await compileForLoad(source, capabilities, { sourcePath: kumikiPath });
  printWarnings(source, warnings);

  const mocked = Object.keys(opts.mocks);
  const effects = new Set([...Object.keys(app.effects), ...BUILTIN_EFFECTS.keys()]);
  const unknown = mocked.filter((name) => !effects.has(name));
  if (unknown.length > 0) {
    for (const name of unknown) {
      console.error(`invalid --mock '${name}': the program has ${noEffectNamed(name, effects)}`);
    }
    process.exit(2);
  }

  const raw = readFileSync(opts.fromLog, "utf8");
  let parsed: EpisodeLogEntry[];
  try {
    parsed = parseEpisodeLogText(raw) as EpisodeLogEntry[];
  } catch (e) {
    console.error(`invalid episode log '${opts.fromLog}': ${messageOf(e)}`);
    process.exit(1);
  }

  let episodes = parsed;
  if (opts.episodeId !== undefined) {
    episodes = parsed.filter((ep) => ep.id === opts.episodeId);
    if (episodes.length === 0) {
      console.error(`episode ${opts.episodeId} not found in ${opts.fromLog}`);
      process.exit(1);
    }
  }

  const started = new Set<string>();
  const report = replayEpisodes({
    app: {
      live: app.live,
      slots: app.slots,
      reducers: app.reducers,
      effects: app.effects,
      caps: app.caps,
      http: app.http,
    },
    episodes,
    mocks: opts.mocks,
    ...(opts.untilStep !== undefined ? { untilStep: opts.untilStep } : {}),
    observer: (ev) => {
      if (ev.kind === "effect-start" || ev.kind === "effect-skip") started.add(ev.name);
      const formatted = formatEvent(ev);
      if (formatted !== null) console.log(formatted);
      return "continue";
    },
  });

  console.log(`final slots: ${jsonOrNull(report.finalSlots)}`);
  const drift = report.envDrift;
  if (drift.live > 0 || drift.unused > 0 || drift.malformed > 0) {
    console.log(`environment reads: ${formatEnvDrift(drift)}`);
  }
  if (report.entryResultsMissing.length > 0) {
    const formatted = report.entryResultsMissing
      .map((m) => `${m.episodeId}: ${m.reducer}`)
      .join(", ");
    console.log(`entry results missing: ${formatted}`);
  }
  if (report.initResultsMissing.length > 0) {
    const formatted = report.initResultsMissing
      .map((m) => `${m.episodeId}: ${m.effect}`)
      .join(", ");
    console.log(`app.init results missing: ${formatted}`);
  }
  if (report.initResultsNotReplayed.length > 0) {
    const formatted = report.initResultsNotReplayed
      .map((m) => `${m.episodeId}: ${m.result}`)
      .join(", ");
    console.log(`app.init results not replayed: ${formatted}`);
  }
  if (report.resultsUnrouted.length > 0) {
    const formatted = report.resultsUnrouted
      .map((u) => `${u.episodeId}: ${u.effect} to ${u.reducer}`)
      .join(", ");
    console.log(`results no longer routed: ${formatted}`);
  }
  if (report.fromLogResultsMissing.length > 0) {
    const formatted = report.fromLogResultsMissing
      .map((m) => `${m.episodeId}: ${m.effect}`)
      .join(", ");
    console.log(`from-log results missing: ${formatted}`);
  }
  const unused = mocked.filter((name) => !started.has(name));
  if (unused.length > 0) {
    console.log(`--mock of an effect that no replayed step started: ${unused.join(", ")}`);
  }
  if (report.takenAsRecorded.length > 0) {
    console.log(`taken as recorded: ${report.takenAsRecorded.join(", ")}`);
  }
  if (report.stoppedAt !== null) {
    console.log(`(stopped at step ${report.stoppedAt})`);
  }
  const notReplayed = report.entryReducersMissing;
  console.log(`\n${report.replayed} episode(s) replayed`);
  if (notReplayed.length > 0) {
    const formatted = notReplayed.map((m) => `${m.episodeId}: ${m.message}`).join("; ");
    console.error(`not replayed: ${formatted}`);
  }
  if (report.panics.length > 0) {
    console.error(`panics: ${report.panics.map((p) => `${p.episodeId}: ${p.message}`).join("; ")}`);
  }
  if (report.unhandledErrors.length > 0) {
    const formatted = report.unhandledErrors.map((u) => `${u.episodeId}: ${u.effect}`).join(", ");
    console.error(`unhandled effect errors: ${formatted}`);
  }
  if (report.chainsCut.length > 0) {
    const formatted = report.chainsCut.map((c) => `${c.episodeId}: ${c.message}`).join("; ");
    console.error(`chains cut: ${formatted}`);
  }
  if (
    report.panics.length > 0 ||
    report.unhandledErrors.length > 0 ||
    notReplayed.length > 0 ||
    report.chainsCut.length > 0
  ) {
    // Not `process.exit`: that drops what a pipe has not yet taken of a long trace, its last
    // lines and the final slots among it.
    process.exitCode = 1;
  }
}
