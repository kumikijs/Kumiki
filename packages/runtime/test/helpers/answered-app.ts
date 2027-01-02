import type {
  AppShape,
  EffectResult,
  EffectSpec,
  EmitSpec,
  EpisodeLogger,
} from "@kumikijs/runtime";
import { createEpisodeLogger } from "@kumikijs/runtime";
import { onTestFinished, vi } from "vitest";
import { bareApp } from "./app.ts";
import { mountLogged } from "./episode-apps.ts";

export type Request = {
  input: unknown;
  signal: AbortSignal;
  /** Hands over an item of a stream. */
  item: (value: unknown) => void;
  answer: (result: EffectResult) => void;
};

export type Answered = {
  /** Emits `work` with `input`. */
  work: (input: string) => void;
  /** Emits `work.refetch` with `input`. */
  refetch: (input: string) => void;
  /** Emits a cancel of the request that the emit of `input` names. */
  cancel: (input: string) => void;
  /** Lets `ms` pass. */
  pass: (ms: number) => Promise<unknown>;
  /** The requests launched, in order. */
  requests: Request[];
  /** What the result reducers of `work` were handed, in order. */
  results: string[];
  logger: EpisodeLogger;
};

/** What a test handed the reducer it dispatched. */
const inputOf = ({ $el }: Record<string, unknown>): string => ($el as { input: string }).input;

const workWith = (input: string): EmitSpec => ({
  effect: "work",
  args: [input],
  id: `work#${input}`,
});

/**
 * An app whose `work`, of `cap`, runs under `policy`, and answers when the test says so, whether or
 * not its signal has aborted. Fake timers are needed.
 */
export function mountAnswered(
  cap: string,
  effect: Partial<EffectSpec> = {},
  logger: EpisodeLogger = createEpisodeLogger(),
  slots: AppShape["slots"] = {},
): Answered {
  const requests: Request[] = [];
  const results: string[] = [];
  const invoke: EffectSpec["invoke"] = (input, _caps, signal, item) =>
    new Promise((answer) => requests.push({ input, signal, item, answer }));
  const app: AppShape = bareApp({
    slots,
    caps: [cap, "http.cancel"],
    effects: {
      work: { name: "work", cap, invoke, ...effect },
      cancel: {
        name: "cancel",
        cap: "http.cancel",
        invoke: async () => ({ kind: "ok", value: null }),
      },
    },
    reducers: [
      {
        name: "go",
        event: { kind: "ui", ev: "click" },
        apply: (_live, payload) => ({
          slots: {},
          emits: [workWith(inputOf(payload))],
        }),
      },
      {
        name: "again",
        event: { kind: "ui", ev: "click" },
        apply: (_live, payload) => ({
          slots: {},
          emits: [{ ...workWith(inputOf(payload)), refetch: true }],
        }),
      },
      {
        name: "stop",
        event: { kind: "ui", ev: "click" },
        apply: (_live, payload) => ({
          slots: {},
          emits: [{ effect: "cancel", args: [`work#${inputOf(payload)}`] }],
        }),
      },
      ...(["item", "ok", "err"] as const).map((outcome) => ({
        name: `on-${outcome}`,
        event: { kind: "effect" as const, effect: "work", outcome },
        apply: (_live: unknown, { $1, $2 }: Record<string, unknown>) => {
          const told = ($1 as { message?: string } | null)?.message ?? $1;
          results.push(`${String($2)} ${outcome} ${String(told)}`);
          return { slots: {}, emits: [] };
        },
      })),
    ],
    root: () => ({ kind: "column", children: [] }),
  });
  const { dispatch, dispose } = mountLogged(app, logger);
  onTestFinished(dispose);
  return {
    work: (input) => dispatch("go", { input }),
    refetch: (input) => dispatch("again", { input }),
    cancel: (input) => dispatch("stop", { input }),
    pass: (ms) => vi.advanceTimersByTimeAsync(ms),
    requests,
    results,
    logger,
  };
}

export const ok = (value: string): EffectResult => ({ kind: "ok", value });

/** The kinds of the steps the episode that emitted `input` holds past its reducer, and its status. */
export function told(logger: EpisodeLogger, input: string): unknown {
  const episode = logger
    .list()
    .find((ep) => ep.steps.some((s) => s.kind === "effect-start" && s.args === input));
  const steps = episode?.steps.map((s) => s.kind).filter((kind) => kind.startsWith("effect-"));
  return { steps, status: episode?.status };
}
