import type { KumikiError, Pos } from "@kumikijs/compiler";
import { type SourceChange, sourceChanges } from "../source-changes.ts";
import type { Store } from "../store.ts";

export type PatchAnchor =
  | { kind: "span"; pos: Pos }
  // Composed after every span, in the plan's order, which no patch may rely on: its `apply`
  // finds where to write in the text it is handed. A test-repair splice keeps its plan-time
  // offsets because it is applied alone, to the source it was planned on.
  | { kind: "region" };

export type AutoPatch = {
  code: string;
  message: string;
  description: string;
  apply: (text: string) => string;
  anchor: PatchAnchor;
};

/** A patch with the lines it changes, applied alone. */
export type PlacedPatch = AutoPatch & { changes: SourceChange[] };

/** A patch for a compile diagnostic, with the diagnostic, so a report can print it whole. */
export type CompilePatch = PlacedPatch & { diagnostic: KumikiError };

/** `patch`, planned on the program in `store`, with what it changes there. */
export const placed = <P extends AutoPatch>(store: Store, patch: P): P & PlacedPatch => ({
  ...patch,
  changes: sourceChanges(store, patch.apply(store.source)),
});

export type SkipReason = {
  code: string;
  reason: string;
  message: string;
  /** The diagnostic there is no patch for, so a report can print it whole. */
  diagnostic: KumikiError;
  /** The tied names of a `close-names-tied` skip, sorted. */
  candidates?: string[];
};

export type PatchOrReason = { patch: AutoPatch } | { patch: null; reason: string };

function debugFixEnabled(): boolean {
  const v = process.env.KUMIKI_DEBUG;
  if (!v) return false;
  return v
    .split(",")
    .map((s) => s.trim())
    .includes("fix");
}

/** Under `KUMIKI_DEBUG=fix`, says on stderr why a planner produced no patch. */
export function debugSkip(where: string, reason: string, detail?: string): void {
  if (!debugFixEnabled()) return;
  console.warn(`[kumiki fix] skip ${where}: ${reason}${detail ? ` — ${detail}` : ""}`);
}
