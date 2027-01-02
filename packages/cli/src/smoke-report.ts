import { basename } from "node:path";
import type { KumikiError } from "@kumikijs/compiler";
import type { SmokeIssue, SmokeReport } from "@kumikijs/runtime";
import { effectScriptsPath } from "./harness.ts";

/** A smoke run of every page of an app, each mounted afresh. */
export type SmokeRun = Omit<SmokeReport, "issues"> & {
  /** What went wrong, with the path that the app was opened at. */
  issues: (SmokeIssue & { opened: string })[];
  /** The patterns of the app's routes. One that takes a parameter is visited by the paths given. */
  routes: { visited: string[]; notVisited: string[] };
  warnings: KumikiError[];
};

/** What the surface that reports a run has for the person who reads it. */
export type SmokeSurface = {
  /** The file the program was read from, when there is one. */
  program?: string | undefined;
  /** How a path is given to it. */
  pathOption: string;
};

/** What a run has to say, its verdict first. */
export function smokeLines(run: SmokeRun, surface: SmokeSurface): string[] {
  const { visited, notVisited } = run.routes;
  const total = visited.length + notVisited.length;
  const verdict = run.ok
    ? [
        `ok — mounted, rendered, ${run.interactions} interaction(s) on ${visited.length} of ${total} route(s), no runtime errors`,
      ]
    : [
        `runtime smoke failed (mounted=${run.mounted}, rendered=${run.rendered}, interactions=${run.interactions}, routes=${visited.length} of ${total}):`,
        ...issueLines(run.issues),
      ];
  return [...verdict, ...notVisitedLines(notVisited, surface), ...waitingLines(run, surface)];
}

/** Each issue once: what every page shares, such as a menu, goes wrong on all of them alike. */
function issueLines(issues: SmokeRun["issues"]): string[] {
  const alike = new Map<string, { first: SmokeRun["issues"][number]; at: Set<string> }>();
  for (const issue of issues) {
    const key = JSON.stringify([issue.phase, issue.message, issue.trigger]);
    const known = alike.get(key) ?? { first: issue, at: new Set() };
    known.at.add(issue.opened);
    alike.set(key, known);
  }
  return Array.from(alike.values(), ({ first, at }) => {
    const { phase, message, trigger, opened, route = opened } = first;
    const where = route === opened ? route : `${route}, opened at ${opened}`;
    const on = trigger ? ` (on ${trigger})` : "";
    const more = at.size > 1 ? ` (and on ${at.size - 1} more route(s))` : "";
    const [said, ...stack] = message.split("\n");
    return [`  [${phase}] ${where}: ${said}${on}${more}`, ...stack].join("\n");
  });
}

function notVisitedLines(patterns: string[], { pathOption }: SmokeSurface): string[] {
  if (patterns.length === 0) return [];
  return [`  not visited: ${patterns.join(", ")} — give a path of each with ${pathOption}`];
}

/** The effects that were left without the answer of a host, and where one may be written. */
function waitingLines({ waiting }: SmokeRun, { program }: SmokeSurface): string[] {
  if (waiting.length === 0) return [];
  const names = waiting.map(({ effect, cap }) => `${effect} (${cap})`).join(", ");
  const where = program ? ` — ${basename(effectScriptsPath(program))} can answer` : "";
  return [`  left waiting for the host: ${names}${where}`];
}
