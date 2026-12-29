import { type Owned, setEntry, writable } from "./owned.ts";
import { KumikiPanic } from "./panic.ts";

/** `put` marks an entry a reducer writes, whose key its Map's refinements then check too. */
export type PathSegment = string | number | { get: true } | { at: unknown; put?: true };

/** The segments a `bind=` path can hold — what `TileNode.bindPath` carries. */
export type BindSegment = Extract<PathSegment, string | { get: true } | { at: unknown }>;

function isUnwrapSegment(seg: PathSegment): seg is { get: true } {
  return typeof seg === "object" && seg !== null && (seg as { get?: unknown }).get === true;
}

function isIndexSegment(seg: PathSegment): seg is { at: unknown } {
  return typeof seg === "object" && seg !== null && Object.hasOwn(seg, "at");
}

export function bindPathStartsWith(
  path: readonly PathSegment[],
  prefix: readonly PathSegment[],
): boolean {
  return prefix.length <= path.length && prefix.every((step, i) => sameSegment(path[i], step));
}

function sameSegment(own: PathSegment | undefined, step: PathSegment): boolean {
  if (typeof step !== "object" || step === null) return own === step;
  if (typeof own !== "object" || own === null) return false;
  if (isUnwrapSegment(step)) return isUnwrapSegment(own);
  return isIndexSegment(step) && isIndexSegment(own) && entryKey(own.at) === entryKey(step.at);
}

export function entryKey(x: unknown): string {
  return x !== null && typeof x === "object" ? sortedJson(x) : String(x);
}

function sortedJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(sortedJson).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const fields = Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${sortedJson(o[k])}`);
    return `{${fields.join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

export function listPosition(list: readonly unknown[], index: unknown): number {
  if (typeof index === "number" && Number.isInteger(index) && index >= 0 && index < list.length) {
    return index;
  }
  const shown = typeof index === "string" ? JSON.stringify(index) : String(index);
  throw new KumikiPanic(`Index ${shown} is out of range for a List of length ${list.length}`);
}

/**
 * What a write through a path finds nothing to write through, where it leaves the value as it is:
 * the `None` or `Err` it would unwrap, or a Map key it lacks with more path after it.
 */
export type PathGap = { tag: string } | { key: unknown };

export function _setPathHelper(
  obj: unknown,
  path: readonly PathSegment[],
  value: unknown,
  atGap?: (gap: PathGap) => void,
  own?: Owned,
): unknown {
  if (path.length === 0) return value;
  const step = path[0] as PathSegment;
  const rest = path.slice(1);
  const indexed = isIndexSegment(step);
  const head = (indexed ? step.at : step) as PathSegment;
  if (!indexed && isUnwrapSegment(head)) {
    if (obj && typeof obj === "object" && "_tag" in obj) {
      const o = obj as { _tag: string; _0?: unknown };
      if (o._tag === "None" || o._tag === "Err") {
        atGap?.({ tag: o._tag });
        return obj;
      }
      if (o._tag === "Some" || o._tag === "Ok") {
        const inner = _setPathHelper(o._0, rest, value, atGap, own);
        const out = writable(o, step, own);
        out._0 = inner;
        return out;
      }
    }
    return _setPathHelper(obj, rest, value, atGap, own);
  }
  if (Array.isArray(obj)) {
    const at = listPosition(obj, head);
    const element = obj[at];
    if (rest.length > 0 && (element === undefined || element === null)) {
      throw new KumikiPanic(`Index ${at} of a List holds no value to write through`);
    }
    const inner = _setPathHelper(element, rest, value, atGap, own);
    const out = writable(obj, step, own);
    out[at] = inner;
    return out;
  }
  if (typeof head === "number" && (obj === null || typeof obj !== "object")) {
    throw new KumikiPanic(`Index ${head} reaches no List or Map, but ${String(obj)}`);
  }
  if (indexed && rest.length > 0 && !isEntryOf(obj, head)) {
    atGap?.({ key: head });
    return obj;
  }
  const cur = (obj && typeof obj === "object" ? obj : {}) as Record<string, unknown>;
  const key = entryKey(head);
  const inner = _setPathHelper(cur[key], rest, value, atGap, own);
  const out = writable(cur, step, own);
  setEntry(out, key, inner);
  return out;
}

/** What `container`, which has it, holds at `step`. */
export function entryAt(container: object, step: PathSegment): unknown {
  const key = isIndexSegment(step) ? entryKey(step.at) : isUnwrapSegment(step) ? "_0" : step;
  return (container as Record<string, unknown>)[key];
}

export function isEntryOf(m: unknown, key: unknown): boolean {
  return m !== null && typeof m === "object" && Object.hasOwn(m, entryKey(key));
}

export function bindLabel(bind: string, path: readonly BindSegment[] = []): string {
  let label = bind;
  for (const seg of path) {
    label +=
      typeof seg === "string"
        ? `.${seg}`
        : isIndexSegment(seg)
          ? `[${JSON.stringify(seg.at)}]`
          : ".get";
  }
  return label;
}
