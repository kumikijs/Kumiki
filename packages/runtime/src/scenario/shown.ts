import { type ReducerBatch, volatileValues } from "../core/slot-write.ts";
import type { AppShape } from "../index.ts";
import { reportText } from "../testkit/expect.ts";
import { hide, hideWithin, textsIn } from "../volatile-text.ts";

/**
 * What a trace that leaves the process says of a step. As in the episode log, no `volatile` slot is
 * in it, and `[volatile]` stands for a text one held.
 */
export type ShownStep = {
  state: Record<string, unknown>;
  /** The slots of `state` that hold another value than they did at the step before. */
  changed: Record<string, unknown>;
  emits: { effect: string; args: unknown[] }[];
  domText: string;
};

/** Each surface of the page, the root and what is over it, by the text of each of its text nodes. */
export type PageText = readonly (readonly string[])[];

export type Shower = {
  /** Remembers the texts the `volatile` slots hold now, and what `batch` writes to them. */
  note: (batch?: ReducerBatch) => void;
  /** `emits`, as they may be shown. */
  emits: (emits: ShownStep["emits"]) => ShownStep["emits"];
  /** What to show of the next step. */
  step: (step: Pick<ShownStep, "state" | "emits"> & { page: PageText }) => ShownStep;
};

export function createShower(app: AppShape): Shower {
  const texts = new Set<string>();
  let before: Record<string, unknown> = {};
  const note = (batch?: ReducerBatch): void => {
    const { held, written } = volatileValues(app.live ?? {}, batch, app.slots);
    for (const text of textsIn([...held, ...written])) texts.add(text);
  };
  const hidden: Shower["emits"] = (emits) => {
    note();
    return emits.map(({ effect, args }) => ({ effect, args: args.map((a) => hide(a, texts)) }));
  };
  return {
    note,
    emits: hidden,
    step({ state, emits, page }) {
      note();
      const shown = Object.entries(state).filter(([name]) => !app.slots[name]?.volatile);
      const changed = shown.filter(
        ([name, value]) =>
          !Object.hasOwn(before, name) || reportText(before[name]) !== reportText(value),
      );
      before = Object.fromEntries(shown);
      return {
        state: before,
        changed: Object.fromEntries(changed),
        emits: hidden(emits),
        domText: page
          .map((nodes) => hideWithin(nodes, texts))
          .filter(Boolean)
          .join(" "),
      };
    },
  };
}
