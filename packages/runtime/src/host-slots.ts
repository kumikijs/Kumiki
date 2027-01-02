import { describeForConsole, type RefinementRejection } from "./core/refinement.ts";
import { own, putSlot, seedSlotDefaults } from "./core/types.ts";
import { valueEqual } from "./core/value-equal.ts";
import {
  type AppRuntime,
  type AppShape,
  type CoreHandle,
  failedRefinement,
  type MountedApp,
  type MountHandle,
  type MountOptions,
  reportPanic,
  slotWriteAccepted,
} from "./core.ts";
import { mountWith } from "./mount-with.ts";

/** What one host of an app hears of, each slot with the value it last knew it to have. */
type Watch = {
  readonly onSlots: Readonly<Record<string, (value: unknown) => void>>;
  readonly known: Map<string, unknown>;
  /** Set once the host has the handle of its mount, which what it hears may lead it to use. */
  isHeard: boolean;
};

/** Why a slot holds no such value. */
type Refusal = Omit<RefinementRejection, "slot" | "value">;

const watches = new WeakMap<AppShape, Set<Watch>>();

const isSame = (a: unknown, b: unknown): boolean => Object.is(a, b) || valueEqual(a, b);

/** A slot whose initial value threw keeps the app from starting, so it takes nothing. */
export const cannotStart = (app: AppShape): boolean =>
  Object.values(app.slots).some((meta) => "thrown" in meta);

const isRunning = (app: AppShape): boolean => ((app as MountedApp)._views?.length ?? 0) > 0;

/** Whether `app` has the slot `name`: one it declares, or where it is, which every app has. */
export const hasSlot = (app: AppShape, name: string): boolean =>
  name === "route" || Object.hasOwn(app.slots, name);

/** `value` read as one of the type of the slot `name`, or why it is none. */
function readAs(
  app: AppShape,
  name: string,
  value: unknown,
): { value: unknown } | { refused: Refusal } {
  const meta = own(app.slots, name);
  if (!meta?.read || value === meta.value) return { value };
  try {
    const read = meta.read(value);
    return read.kind === "ok" ? read : { refused: read.value };
  } catch (e) {
    // A value nested past what the stack holds, or a getter of it that throws.
    return { refused: { kind: String(e) } };
  }
}

/**
 * What the slot `name` holds once it is given `value`, or `undefined` where it takes no such value.
 * That is said on the console, as of what it is given `by`. Without one the host is answered whether
 * the value was written, which is enough where only a refinement fails.
 */
export function valueFor(
  app: AppShape,
  name: string,
  value: unknown,
  by?: string,
): { value: unknown } | undefined {
  const meta = own(app.slots, name);
  const say = (refused: Refusal): void => {
    const why = describeForConsole({ slot: name, value, ...refused }, meta);
    console.warn(`kumiki: ${by ?? "a value of the host"} was not written: ${why}.`);
  };
  const read = readAs(app, name, value);
  if ("refused" in read) {
    say(read.refused);
    return undefined;
  }
  if (slotWriteAccepted(app.slots, name, read.value)) return read;
  if (meta && by !== undefined) say(failedRefinement(read.value, meta, undefined, meta.value));
  return undefined;
}

/**
 * What the text `raw` gives the slot `name`: the text itself where the slot takes one, and otherwise
 * what it is as JSON, or `true` where it is empty.
 */
export function fromText(app: AppShape, name: string, raw: string): unknown {
  const takes = (value: unknown): boolean => "value" in readAs(app, name, value);
  if (takes(raw)) return raw;
  if (raw === "") return takes(true) ? true : raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

const IN_SLOTS = "a value in `slots`";

/** Starts `app` from each of `slots` that its slot takes, in place of the declared default. */
export function startFrom(app: AppShape, slots: Readonly<Record<string, unknown>>): void {
  if (cannotStart(app)) return;
  if (!app.live) {
    app.live = {};
    seedSlotDefaults(app.live, app.slots);
  }
  for (const [name, value] of Object.entries(slots)) {
    if (name === "route") {
      console.warn("kumiki: `slots` cannot say where the app starts, which `initialPath` does.");
      continue;
    }
    const taken = valueFor(app, name, value, IN_SLOTS);
    if (taken) putSlot(app.live, name, taken.value);
  }
}

/**
 * Writes each of `slots` that its slot takes to the running `app`, which draws the page once, and
 * says whether all were. One that is what the slot holds is not written again: a host that gives
 * back what it heard would undo what the user is typing.
 */
export function writeSlots(
  app: AppShape,
  slots: Readonly<Record<string, unknown>>,
  { watch, by }: { watch?: Watch; by?: string } = {},
): boolean {
  const { _setSlot, live } = app as Partial<MountedApp>;
  if (!_setSlot || !live) return false;
  const given = Object.entries(slots);
  const taken = given.flatMap(([name, value]) => {
    const read = valueFor(app, name, value, by);
    return read ? [[name, read.value] as const] : [];
  });
  const changed = taken.filter(([name, value]) => !isSame(live[name], value));
  for (const [i, [name, value]] of changed.entries()) {
    watch?.known.set(name, value);
    _setSlot(name, value, undefined, undefined, i < changed.length - 1);
  }
  return taken.length === given.length;
}

/** Tells the host of `watch` what each slot it asked about has come to hold. */
function tell(app: AppShape, watch: Watch): void {
  if (!watch.isHeard) return;
  for (const [name, hear] of Object.entries(watch.onSlots)) {
    const value = app.live?.[name];
    if (isSame(watch.known.get(name), value)) continue;
    watch.known.set(name, value);
    try {
      hear(value);
    } catch (e) {
      reportPanic(`onSlots of "${name}"`, e);
    }
    if (!watches.get(app)?.has(watch)) return;
  }
}

function startWatch(app: AppShape, onSlots: Watch["onSlots"], known: Map<string, unknown>): Watch {
  const unknown = Object.keys(onSlots).filter((name) => !hasSlot(app, name));
  if (unknown.length > 0) {
    console.warn(
      `kumiki: the app declares no slot named ${unknown.map((name) => `"${name}"`).join(", ")}, so \`onSlots\` hears nothing of it.`,
    );
  }
  const watch: Watch = { onSlots, known, isHeard: false };
  const all = watches.get(app) ?? new Set();
  watches.set(app, all.add(watch));
  return watch;
}

/** Mounts `app` for a host, which gives its slots values and hears of theirs. */
export function mountForHost(
  runtime: AppRuntime,
  app: AppShape,
  target: HTMLElement,
  { slots = {}, onSlots = {}, ...options }: MountOptions,
): MountHandle {
  const joins = isRunning(app);
  if (!joins) startFrom(app, slots);
  const known = new Map(Object.entries({ ...app.live, ...options.ssrSnapshot }));
  const watch = startWatch(app, onSlots, known);
  const stopWatch = (): void => void watches.get(app)?.delete(watch);
  const rendered = (): void => {
    for (const each of watches.get(app) ?? []) tell(app, each);
  };
  let mounted: CoreHandle;
  try {
    mounted = mountWith(runtime, app, target, { ...options, rendered });
  } catch (e) {
    stopWatch();
    throw e;
  }
  // Where the app starts is no change, and only the mount works it out.
  if (!joins) known.set("route", app.live?.route);
  if (joins) writeSlots(app, slots, { watch, by: IN_SLOTS });
  queueMicrotask(() => {
    watch.isHeard = true;
    if (watches.get(app)?.has(watch)) tell(app, watch);
  });
  let disposed = false;
  const setSlots = (values: Readonly<Record<string, unknown>>): boolean =>
    !disposed && writeSlots(app, values, { watch });
  return {
    episodes: mounted.episodes,
    dispose: () => {
      disposed = true;
      try {
        mounted.dispose();
      } finally {
        stopWatch();
      }
    },
    setSlots,
    setSlot: (name, value) => setSlots(Object.fromEntries([[name, value]])),
    getSlot: (name) => own(app.live ?? {}, name),
    get slots() {
      return { ...app.live };
    },
  };
}
