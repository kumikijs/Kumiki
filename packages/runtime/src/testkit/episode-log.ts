import type { BindSegment, EnvRead, PanicCategory, PanicCauseLink } from "../core.ts";
import type { SkipReason } from "../episode.ts";
import type { JoinedWrite } from "../joined-writes.ts";

export type EpisodeReducerStep = {
  kind: "reducer";
  name: string;
  "slot-diffs"?: { name: string; before?: unknown; after: unknown }[];
  emits?: string[];
  /** A slot's refinement refused a write, so none of the run's was made. Absent in older logs. */
  refused?: boolean;
  /** What the body read from the environment. Absent in older logs. */
  "env-reads"?: EnvRead[];
  ts?: number;
};

/**
 * What a bound control wrote: `value` at `path` in `slot`, or each of `writes` there in turn, the
 * last of them `value`. Replay makes them again.
 */
export type EpisodeBindStep = {
  kind: "bind";
  slot: string;
  path?: BindSegment[];
  value: unknown;
  writes?: JoinedWrite[];
  "slot-diffs"?: { name: string; before?: unknown; after: unknown }[];
  ts?: number;
};

type EpisodeEffectEndStep = {
  kind: "effect-end";
  name: string;
  result: "ok" | "err";
  value?: unknown;
  /**
   * Which of the episode's `effect-start` steps of the effect this answers, counting from 0; absent
   * when it answers the earliest of them still waiting, and in a log written before it existed.
   */
  answers?: number;
  ts?: number;
};

/**
 * An emit's `effect-start` released with no `effect-end` to come, when `targetId` is the effect's
 * name, or an `http.cancel` emit, when it is an `EffectId`. `answers` is as on
 * {@link EpisodeEffectEndStep}, for the former; `released` is `false` for a cancel of the latter
 * kind that found nothing to release.
 */
type EpisodeEffectCancelStep = {
  kind: "effect-cancel";
  targetId: string;
  released?: boolean;
  answers?: number;
  ts?: number;
};

export type EpisodeStepLite =
  | EpisodeReducerStep
  | EpisodeBindStep
  | { kind: "effect-start"; name: string; args?: unknown; ts?: number }
  | EpisodeEffectEndStep
  | EpisodeEffectCancelStep
  | { kind: "effect-skip"; name: string; args?: unknown; reason: SkipReason; ts?: number }
  | { kind: "signal-update"; "dirty-slots"?: string[]; "binds-updated"?: string[]; ts?: number }
  | {
      kind: "panic";
      message: string;
      location?: string;
      /** The tile a render panic is attributed to. */
      tile?: string;
      /** The reducer that threw, when the throw came from a reducer body. */
      name?: string;
      /** What that body read from the environment before it threw. */
      "env-reads"?: EnvRead[];
      /** Root-cause devtools trail — optional so older logs still parse. */
      stack?: string;
      cause?: PanicCauseLink[];
      category?: PanicCategory;
      /** An `error-boundary` caught it. */
      handled?: boolean;
      ts?: number;
    };

export type EpisodeLogEntry = {
  id: string;
  trigger: { kind: string; target?: string; payload?: unknown; ts?: number };
  steps: EpisodeStepLite[];
  status: "completed" | "panic" | "cancelled" | "ongoing";
  /** The effects a server pass left to the page. */
  deferred?: readonly { effect: string; args?: readonly unknown[] }[];
  /** The copy of a bootstrap a page was served, which holds no effect's value. */
  withheld?: true;
};

export type EpisodeMockPolicy =
  | { policy: "from-log" }
  | { policy: "ignore" }
  | { policy: "fixed"; outcome: "ok" | "err"; value: unknown };
