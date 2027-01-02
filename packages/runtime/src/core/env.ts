import type { EnvRead, EnvReadKind } from "../episode.ts";

type EnvFrame =
  | { mode: "record"; reads: EnvRead[] }
  | { mode: "replay"; remaining: EnvRead[]; live: number; malformed: number };

type EnvJournal = EnvFrame[] & {
  /** What a test answers a read with in place of the live source. */
  given?: Partial<Record<EnvReadKind, (() => unknown) | undefined>> | undefined;
};

type EnvJournalHost = { __kumikiEnvJournal__?: EnvJournal };

export const envStack: EnvJournal = ((): EnvJournal => {
  const host = globalThis as EnvJournalHost;
  const existing = host.__kumikiEnvJournal__;
  if (existing) return existing;
  const created: EnvJournal = [];
  host.__kumikiEnvJournal__ = created;
  return created;
})();

export type EnvScopeReport = {
  /** What a record scope journalled, in the order the body asked. Empty for a replay scope. */
  reads: EnvRead[];
  /** Reads a replay scope had no recorded answer for, and took from the live source. */
  live: number;
  /** Recorded answers the replayed body never asked for. */
  unused: number;
  /** Entries rejected as malformed when the scope opened. */
  malformed: number;
};

export type EnvScopeOutcome<T> =
  | { ok: true; value: T; env: EnvScopeReport }
  | { ok: false; error: unknown; env: EnvScopeReport };

/** Open a scope that records every environment read until `endEnvScope`. */
export function beginEnvRecord(): void {
  envStack.push({ mode: "record", reads: [] });
}

export function endEnvScope(): EnvScopeReport {
  const frame = envStack.pop();
  if (!frame) return { reads: [], live: 0, unused: 0, malformed: 0 };
  if (frame.mode === "record") return { reads: frame.reads, live: 0, unused: 0, malformed: 0 };
  return {
    reads: [],
    live: frame.live,
    unused: frame.remaining.length,
    malformed: frame.malformed,
  };
}

/** Run `body` in the scope just opened, and close it on both exits. */
export function withEnvScope<T>(body: () => T): EnvScopeOutcome<T> {
  let value: T;
  try {
    value = body();
  } catch (error) {
    return { ok: false, error, env: endEnvScope() };
  }
  return { ok: true, value, env: endEnvScope() };
}

/** Run `body` inside a recording scope. The scope closes on both exits. */
export function withEnvRecord<T>(body: () => T): EnvScopeOutcome<T> {
  beginEnvRecord();
  return withEnvScope(body);
}

export function readEnv<T>(kind: EnvReadKind, source: () => T): T {
  const live = (envStack.given?.[kind] as (() => T) | undefined) ?? source;
  const frame = envStack[envStack.length - 1];
  if (!frame) return live();
  if (frame.mode === "record") {
    const value = live();
    frame.reads.push({ kind, value });
    return value;
  }
  for (let i = 0; i < frame.remaining.length; i++) {
    if (frame.remaining[i]?.kind !== kind) continue;
    const [read] = frame.remaining.splice(i, 1);
    return (read as EnvRead).value as T;
  }
  frame.live++;
  return live();
}

type PlatformCrypto = { getRandomValues?: (bytes: Uint8Array) => Uint8Array };

// The millisecond and counter of the last id `newId` minted: the floor the next id sorts above.
let lastMs = 0;
let counter = 0;

/**
 * What a `fresh-id` or an `effect-id` read answers live: a UUIDv7 (RFC 9562), so each id sorts,
 * as text, after the one before it. A new millisecond seeds the 12-bit counter from 11 random
 * bits, leaving its top bit clear so a millisecond holds at least 2,049 ids. `crypto.randomUUID`
 * is not asked, since it mints a v4. Within one runtime the millisecond and the counter keep ids
 * distinct, so the random bits only separate ids two runs mint in one millisecond, and
 * `Math.random` is enough for that where `getRandomValues` is missing. Nothing needs an id to be
 * unguessable.
 */
export function newId(): string {
  const c = (globalThis as { crypto?: PlatformCrypto }).crypto;
  const b = new Uint8Array(10);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 10; i++) b[i] = Math.floor(Math.random() * 256);
  const now = Date.now();
  if (now > lastMs || ++counter > 0xfff) {
    lastMs = Math.max(now, lastMs + 1);
    counter = (((b[8] as number) & 7) << 8) | (b[9] as number);
  }
  b[0] = ((b[0] as number) & 0x3f) | 0x80;
  const ms = lastMs.toString(16).padStart(12, "0");
  const rand = Array.from(b.subarray(0, 8), (x) => x.toString(16).padStart(2, "0")).join("");
  return `${ms.slice(0, 8)}-${ms.slice(8)}-${(0x7000 | counter).toString(16)}-${rand.slice(0, 4)}-${rand.slice(4)}`;
}
