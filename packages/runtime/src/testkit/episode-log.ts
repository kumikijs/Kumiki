import type { BindSegment, EnvRead, PanicCategory, PanicCauseLink } from "../core.ts";

export type EpisodeReducerStep = {
  kind: "reducer";
  name: string;
  "slot-diffs"?: { name: string; before?: unknown; after: unknown }[];
  emits?: string[];
  /** What the body read from the environment. Absent in older logs. */
  "env-reads"?: EnvRead[];
  ts?: number;
};

/** A write a bound control made: `value` at `path` in `slot`, which replay makes again. */
export type EpisodeBindStep = {
  kind: "bind";
  slot: string;
  path?: BindSegment[];
  value: unknown;
  "slot-diffs"?: { name: string; before?: unknown; after: unknown }[];
  ts?: number;
};

type EpisodeEffectEndStep = {
  kind: "effect-end";
  name: string;
  result: "ok" | "err";
  value: unknown;
  ts?: number;
};

/**
 * Something released: an emit's `effect-start` with no `effect-end` to come, when `targetId` is
 * the effect's name, or what an `http.cancel` emit's `EffectId` named.
 */
type EpisodeEffectCancelStep = { kind: "effect-cancel"; targetId: string; ts?: number };

export type EpisodeStepLite =
  | EpisodeReducerStep
  | EpisodeBindStep
  | { kind: "effect-start"; name: string; args?: unknown; ts?: number }
  | EpisodeEffectEndStep
  | EpisodeEffectCancelStep
  | { kind: "signal-update"; "dirty-slots"?: string[]; "binds-updated"?: string[]; ts?: number }
  | {
      kind: "panic";
      message: string;
      location?: string;
      /** The reducer that threw, when the throw came from a reducer body. */
      name?: string;
      /** What that body read from the environment before it threw. */
      "env-reads"?: EnvRead[];
      /** Root-cause devtools trail — optional so older logs still parse. */
      stack?: string;
      cause?: PanicCauseLink[];
      category?: PanicCategory;
      ts?: number;
    };

export type EpisodeLogEntry = {
  id: string;
  trigger: { kind: string; target?: string; payload?: unknown; ts?: number };
  steps: EpisodeStepLite[];
  status: "completed" | "panic" | "cancelled" | "ongoing";
};

export type EpisodeMockPolicy =
  | { policy: "from-log" }
  | { policy: "ignore" }
  | { policy: "fixed"; outcome: "ok" | "err"; value: unknown };
