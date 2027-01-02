import { VOLATILE_TEXT } from "./core/shown-value.ts";
import { isPlainDataBag } from "./core/tile-equality.ts";
import { typedVolatile } from "./core/volatile-control.ts";
import type { Episode, EpisodeStep, VolatileValues } from "./episode.ts";

export { VOLATILE_TEXT };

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

/** How long a text may be and still be hidden only where it stands apart, as a typed `a` does. */
const SHORT = 3;

/** What the letter of a word is next to; a script written without spaces says nothing by it. */
const IN_WORD =
  /(?![\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}])[\p{L}\p{N}]/u;

const collapsed = (text: string): string => text.replace(/\s+/g, " ");

/**
 * The text `nodes` make one after the other, its white space collapsed, with {@link VOLATILE_TEXT}
 * where one of `texts` stands in it: anywhere, but for a short one inside a word. A node ends a
 * word, though nothing stands between it and the next.
 */
export function hideWithin(nodes: readonly string[], texts: ReadonlySet<string>): string {
  // The longest goes first: it may hold another.
  const spelled = [...new Set([...texts].map((text) => collapsed(text).trim()))]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const around = (shown: string): string[] =>
    spelled.reduce((parts, text) => parts.flatMap((part) => splitAt(part, text)), [shown]);
  let parts = [""];
  for (const node of nodes) {
    const [first = "", ...rest] = around(collapsed(node));
    parts = [...parts.slice(0, -1), `${parts.at(-1)}${first}`, ...rest];
  }
  return collapsed(parts.flatMap(around).join(VOLATILE_TEXT)).trim();
}

/** What of `part` is around each place `text` stands in it. */
function splitAt(part: string, text: string): string[] {
  const around: string[] = [];
  let from = 0;
  for (let at = part.indexOf(text); at !== -1; at = part.indexOf(text, at + 1)) {
    const end = at + text.length;
    if (at < from) continue;
    if (text.length <= SHORT && inWord(part, at, end)) continue;
    around.push(part.slice(from, at));
    from = end;
  }
  return [...around, part.slice(from)];
}

const inWord = (part: string, at: number, end: number): boolean =>
  IN_WORD.test(part.slice(0, at).at(-1) ?? "") || IN_WORD.test(part.slice(end).at(0) ?? "");

/** The key a browser names for one whose character it does not say: an IME's, or an accent's. */
const UNSAID_KEYS = new Set(["Dead", "Process", "Unidentified"]);

/**
 * What a UI event's payload says was typed where the log does not follow: the text of a password
 * field or of a volatile tile, and a key that types into one, and the text of a field that shows
 * one of `held`.
 */
function typedText(payload: unknown, held: ReadonlySet<string>): unknown[] {
  const el = elementOf(payload);
  if (!el) return [];
  const { value, key, code } = el;
  if (!isTypedOutOfLog(el)) return typeof value === "string" && held.has(value) ? [value] : [];
  return typesCharacter(el) ? [value, key, code] : [value];
}

type UiFields = Record<string, unknown>;

const elementOf = (payload: unknown): UiFields | undefined =>
  (payload as { $el?: UiFields } | null | undefined)?.$el;

const isTypedOutOfLog = (el: UiFields): boolean => el.type === "password" || typedVolatile(el);

const typesCharacter = ({ key }: UiFields): boolean =>
  typeof key === "string" && ([...key].length === 1 || UNSAID_KEYS.has(key));

/** `payload` without what was held to type a character the log hides, which tells of its kind. */
function withoutShift(payload: unknown): unknown {
  const el = elementOf(payload);
  if (!el || !("shift" in el) || !isTypedOutOfLog(el) || !typesCharacter(el)) return payload;
  const hidden = { shift: VOLATILE_TEXT, alt: VOLATILE_TEXT };
  const { $event, ...rest } = payload as { $event?: UiFields };
  return { ...rest, $el: { ...el, ...hidden }, $event: { ...$event, ...hidden } };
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
    if (step.kind === "effect-start" || step.kind === "effect-skip") {
      return { ...step, args: hide(step.args, given) };
    }
    if (step.kind === "effect-end") return { ...step, value: hide(step.value, ranOn) };
    return step;
  });
  const unrecorded = new Set([...given].filter((text) => !recorded.has(text)));
  const loggedPayload = ({ kind, payload }: Episode["trigger"]): unknown => {
    const logged = hide(withoutShift(payload), ranOn);
    // The `$2` of an effect's result is what the effect was given.
    return /^effect\./.test(kind) && isBag(logged) && "$2" in logged
      ? { ...logged, $2: hide(logged.$2, unrecorded) }
      : logged;
  };
  const { trigger, deferred } = ep;
  return {
    ...ep,
    steps,
    ...("payload" in trigger ? { trigger: { ...trigger, payload: loggedPayload(trigger) } } : {}),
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
