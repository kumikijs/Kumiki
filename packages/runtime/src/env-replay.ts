import { envStack, withEnvScope } from "./core/env.ts";
import type { EnvScopeOutcome } from "./core.ts";
import type { EnvRead, EnvReadKind } from "./episode.ts";

const ENV_VALUE_TYPE: Record<EnvReadKind, "number" | "string" | "boolean"> = {
  now: "number",
  random: "number",
  "fresh-id": "string",
  "effect-id": "string",
  "effect-running": "boolean",
  "prefers-dark": "boolean",
};

export function beginEnvReplay(reads: unknown): void {
  const list = Array.isArray(reads) ? (reads as unknown[]) : [];
  // A non-array that is not simply absent is itself one malformed input.
  let malformed = Array.isArray(reads) || reads == null ? 0 : 1;
  const remaining: EnvRead[] = [];
  for (const entry of list) {
    const read =
      entry && typeof entry === "object"
        ? (entry as { kind?: unknown; value?: unknown })
        : { kind: undefined, value: undefined };
    const want = ENV_VALUE_TYPE[read.kind as EnvReadKind];
    if (want !== undefined && typeof read.value === want) {
      remaining.push({ kind: read.kind as EnvReadKind, value: read.value });
    } else {
      malformed++;
    }
  }
  envStack.push({ mode: "replay", remaining, live: 0, malformed });
}

/** Run `body` inside a replay scope seeded with `reads`. Closes on both exits. */
export function withEnvReplay<T>(reads: unknown, body: () => T): EnvScopeOutcome<T> {
  beginEnvReplay(reads);
  return withEnvScope(body);
}
