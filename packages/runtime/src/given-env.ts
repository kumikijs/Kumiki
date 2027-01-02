import { envStack } from "./core/env.ts";
import { initEmit, slotInitial } from "./core/initial.ts";
import { type AppShape, putSlot } from "./core/types.ts";

/** What a test or a scenario says of the environment, each read live where it is left out. */
export type GivenEnv = {
  /** The time, in milliseconds since 1970. It stands still. */
  time?: number | undefined;
  /** What `random()` answers, one after another. */
  random?: readonly number[] | undefined;
  /** The ids `fresh()` mints, one after another. */
  fresh?: readonly string[] | undefined;
};

export const isRandomNumber = (n: unknown): n is number => typeof n === "number" && n >= 0 && n < 1;

/** A program that asks for one more than was written would get an answer no run repeats. */
function oneByOne<T>(values: readonly T[] | undefined, asked: string): (() => T) | undefined {
  if (values === undefined) return undefined;
  let next = 0;
  return () => {
    if (next === values.length) {
      throw new Error(`${asked} has no value left: ${values.length} given, and one more asked for`);
    }
    return values[next++] as T;
  };
}

/** Has every read of the environment answered from `given`, until the function it returns is called. */
export function giveEnv({ time, random, fresh }: GivenEnv): () => void {
  const stray = random?.find((n) => !isRandomNumber(n));
  if (stray !== undefined) {
    throw new Error(`random() answers a number from 0 up to but not 1, not ${stray}`);
  }
  const before = envStack.given;
  envStack.given = {
    now: time === undefined ? undefined : () => time,
    random: oneByOne(random, "random()"),
    "fresh-id": oneByOne(fresh, "fresh()"),
  };
  return () => {
    envStack.given = before;
  };
}

/** `slots` with each initial value computed again, now that the environment is given. */
const slotsAnew = (slots: AppShape["slots"]): AppShape["slots"] =>
  Object.fromEntries(
    Object.entries(slots).map(([name, { thrown: _, ...meta }]) => [
      name,
      meta.compute ? { ...meta, ...slotInitial(name, meta.compute) } : slots[name],
    ]),
  ) as AppShape["slots"];

/** What the slots start as in each environment given. */
const STARTS = new WeakMap<object, AppShape["slots"]>();

/**
 * `slots` as they start in the environment given, if one is. They are computed from it once, so that
 * a test that puts them back again takes nothing more from its lists.
 */
export function slotsAsGiven(slots: AppShape["slots"]): AppShape["slots"] {
  const { given } = envStack;
  if (given === undefined) return slots;
  const start = STARTS.get(given) ?? slotsAnew(slots);
  STARTS.set(given, start);
  return start;
}

/**
 * Has `app`, which is not mounted yet, start from what its initial values and its `init` come to in
 * the environment given, until the function it returns is called.
 */
export function startAnew(app: AppShape): () => void {
  const { slots, init } = app;
  app.slots = slotsAnew(slots);
  for (const [name, meta] of Object.entries(app.slots)) {
    if (app.live && meta.compute) putSlot(app.live, name, meta.value);
  }
  app.init = init.map((entry) =>
    "compute" in entry && entry.compute ? initEmit(entry.effect, entry.compute) : entry,
  );
  return () => {
    app.slots = slots;
    app.init = init;
  };
}
