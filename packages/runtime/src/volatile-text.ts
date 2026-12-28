import { isPlainDataBag } from "./core/tile-equality.ts";
import { typedVolatile } from "./core/volatile-control.ts";
import type { Episode, EpisodeStep, VolatileValues } from "./episode.ts";

/** What the log writes in place of a text a `volatile` slot holds, or one typed into a password field. */
export const VOLATILE_TEXT = "[volatile]";

/**
 * Every text in `values` but the empty one, and not a variant's name, which is no text of the
 * program. With `keys`, that is also each name a value is held under, as a Set holds its members
 * and a Map its keys.
 */
export function textsIn(values: Iterable<unknown>, keys = false): Set<string> {
  const texts = new Set<string>();
  const seen = new Set<object>();
  const todo = [...values];
  while (todo.length > 0) {
    const x = todo.pop();
    if (typeof x === "string" && x !== "") texts.add(x);
    if (typeof x !== "object" || x === null || seen.has(x)) continue;
    seen.add(x);
    if (Array.isArray(x)) for (const part of x) todo.push(part);
    else if (isPlainDataBag(x)) {
      for (const [key, part] of Object.entries(x)) {
        if (key === "_tag") continue;
        if (keys && key !== "") texts.add(key);
        todo.push(part);
      }
    }
  }
  return texts;
}

/** `value` with `put` in place of each text, and `value` itself when that changes nothing. */
function replaceTexts(
  value: unknown,
  put: (text: string) => string,
  done: Map<object, unknown> = new Map(),
): unknown {
  if (typeof value === "string") return put(value);
  if (typeof value !== "object" || value === null) return value;
  if (done.has(value)) return done.get(value);
  // A value that holds itself comes back to here before it is done.
  done.set(value, value);
  const replaced = replaceParts(value, (part) => replaceTexts(part, put, done));
  done.set(value, replaced);
  return replaced;
}

function replaceParts(value: object, replace: (part: unknown) => unknown): unknown {
  if (Array.isArray(value)) {
    const parts = value.map(replace);
    return parts.some((part, i) => part !== value[i]) ? parts : value;
  }
  if (!isPlainDataBag(value)) return value;
  let changed = false;
  const parts = Object.entries(value).map(([key, part]) => {
    const next = key === "_tag" ? part : replace(part);
    changed ||= next !== part;
    return [key, next];
  });
  return changed ? Object.fromEntries(parts) : value;
}

/** `value` with {@link VOLATILE_TEXT} for each text in it that is one of `texts`. */
export function hide(value: unknown, texts: ReadonlySet<string>): unknown {
  return texts.size === 0
    ? value
    : replaceTexts(value, (text) => (texts.has(text) ? VOLATILE_TEXT : text));
}

/** `shown` with {@link VOLATILE_TEXT} where one of `texts` stands in it, not as part of a word. */
export function hideWithin(shown: string, texts: ReadonlySet<string>): string {
  // The page's white space is collapsed, so theirs is too. The longest goes first: it may hold another.
  const spelled = [...texts].map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (spelled.length === 0) return shown;
  const any = spelled
    .sort((a, b) => b.length - a.length)
    .map((text) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"))
    .join("|");
  const inWord = "[\\p{L}\\p{N}]";
  return shown.replace(new RegExp(`(?<!${inWord})(?:${any})(?!${inWord})`, "gu"), VOLATILE_TEXT);
}

/** The key a browser names for one whose character it does not say: an IME's, or an accent's. */
const UNSAID_KEYS = new Set(["Dead", "Process", "Unidentified"]);

/**
 * What a UI event's payload says was typed where the log does not follow: the text of a password
 * field or of a volatile tile, and a key that types into one, and the text of a field that shows
 * one of `held`.
 */
function typedText(payload: unknown, held: ReadonlySet<string>): unknown[] {
  const el = (payload as { $el?: Record<string, unknown> } | null | undefined)?.$el;
  if (!el) return [];
  const { type, value, key, code } = el;
  if (type !== "password" && !typedVolatile(el)) {
    return typeof value === "string" && held.has(value) ? [value] : [];
  }
  const types = typeof key === "string" && ([...key].length === 1 || UNSAID_KEYS.has(key));
  return types ? [value, key, code] : [value];
}

/**
 * `ep` as the log keeps it, `volatile` being what its reducers' runs found in the app's `volatile`
 * slots and wrote to them. Every text equal to one of those, or typed as {@link typedText} says, is
 * {@link VOLATILE_TEXT} in what an effect was given. In what a reducer ran on, which a replay runs
 * it on again, only one written there or typed is, and not where the reducers also put it in a slot
 * the log records: the log holds it already, and the replay has to arrive at it.
 */
export function withoutVolatileText(ep: Episode, volatile: readonly VolatileValues[]): Episode {
  const held = textsIn(volatile.map((v) => v.held));
  const written = textsIn([typedText(ep.trigger.payload, held), ...volatile.map((v) => v.written)]);
  const given = new Set([...held, ...written]);
  if (given.size === 0) return ep;
  const recorded = recordedTexts(ep.steps);
  const ranOn = new Set([...written].filter((text) => !recorded.has(text)));
  const steps = ep.steps.map((step): EpisodeStep => {
    if (step.kind === "effect-start") return { ...step, args: hide(step.args, given) };
    if (step.kind === "effect-end") return { ...step, value: hide(step.value, ranOn) };
    return step;
  });
  const { trigger, deferred } = ep;
  return {
    ...ep,
    steps,
    ...("payload" in trigger
      ? { trigger: { ...trigger, payload: hide(trigger.payload, ranOn) } }
      : {}),
    ...(deferred
      ? { deferred: deferred.map((d) => ({ ...d, args: hide(d.args, given) as unknown[] })) }
      : {}),
  };
}

function recordedTexts(steps: readonly EpisodeStep[]): Set<string> {
  return textsIn(
    steps.flatMap((s) => (s.kind === "reducer" ? s["slot-diffs"].map((d) => d.after) : [])),
    true,
  );
}

/** Each text of `args` that `logged`, the same as the log keeps it, has {@link VOLATILE_TEXT} for. */
export function volatileTextsOf(args: readonly unknown[], logged: readonly unknown[]): string[] {
  const kept = textsIn(logged);
  return kept.has(VOLATILE_TEXT) ? [...textsIn(args)].filter((text) => !kept.has(text)) : [];
}

/** Whether some text in `value` is, or was made from, one the log has {@link VOLATILE_TEXT} for. */
export function holdsVolatileText(value: unknown): boolean {
  return [...textsIn([value], true)].some((text) => text.includes(VOLATILE_TEXT));
}

/** `value` with {@link VOLATILE_TEXT} for each text that stands where `logged` has it. */
export function hiddenAsIn(value: unknown, logged: unknown): unknown {
  if (logged === VOLATILE_TEXT && typeof value === "string") return VOLATILE_TEXT;
  if (Array.isArray(value) && Array.isArray(logged)) {
    return value.map((part, i) => hiddenAsIn(part, logged[i]));
  }
  if (!isBag(value) || !isBag(logged)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, part]) => [
      key,
      hiddenAsIn(part, Object.hasOwn(logged, key) ? logged[key] : undefined),
    ]),
  );
}

function isBag(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && isPlainDataBag(value);
}
