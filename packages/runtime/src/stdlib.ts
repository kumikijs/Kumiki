import { lent, type Owned, owned, setEntry, writable } from "./core/owned.ts";
import { writesAccepted } from "./core/slot-write.ts";
import {
  _setPathHelper,
  entryKey,
  isEntryOf,
  isPanic,
  isPlainDataBag,
  KumikiPanic,
  listPosition,
  type MountedApp,
  newId,
  type PathSegment,
  type RefusedWrite,
  readEnv,
  recordInRenderPass,
  type SlotGate,
  showReportedValue,
  slotAccepts,
  type TileNode,
  tokenRef,
  userPanicInfo,
  valueEqual,
} from "./core.ts";

export { initEmit, slotInitial } from "./core/initial.ts";
export { emitId, entryKey, isEntryOf as setHas, percentEncoded } from "./core.ts";
export { lent, owned };

/**
 * How a Map's keys or a Set's members read back from the object keys they are stored under.
 * A Map's or Set's keys / entries / filter / map / to-list is handed one wherever the checker
 * decides the receiver's type, so the members an Option or a Result shares read it by its
 * entries even when one of its keys is "_tag". An Option, a Result, or a receiver of undecided
 * type is handed none.
 */
export type KeyKind = "text" | "number" | "bool" | "value";

// What the type says and the value does not: a record and a Map are both plain objects, a Set
// is an object of its keys, and a Tuple is an array like a List.
export type ShowShape = 0 | RecordShape | Descriptor;

/** What a loop hands the node it renders for an element: see `TileNode`. */
type LoopMark = Required<Pick<TileNode, "key" | "row">> & Pick<TileNode, "alike">;

type RecordShape = { readonly [field: string]: ShowShape };

type Descriptor =
  | readonly ["l", ShowShape]
  | readonly ["t", ...ShowShape[]]
  | readonly ["m", KeyKind | 0, ShowShape, ShowShape]
  | readonly ["s", KeyKind | 0, ShowShape];

// A List's, Tuple's, Map's or Set's shape is an array; a record's is an object of its fields.
const isDescriptor = (s: ShowShape | undefined): s is Descriptor => Array.isArray(s);

/** The shape of the value at `key` in a Map or a record shown by `shape`. */
function entryShape(shape: ShowShape | undefined, key: string): ShowShape {
  if (isDescriptor(shape)) return shape[0] === "m" ? shape[3] : 0;
  return shape && Object.hasOwn(shape, key) ? (shape[key] ?? 0) : 0;
}

/** A stored object key, restored to the kind of value it was written from. */
function restoreKey(key: string, kind: KeyKind | undefined): unknown {
  switch (kind) {
    case undefined:
    case "text":
      return key;
    case "number":
      return Number(key);
    case "bool":
      return key === "true";
    case "value":
      return restoreValueKey(key);
    default:
      return assertNeverKind(kind);
  }
}

function restoreValueKey(key: string): unknown {
  try {
    return JSON.parse(key);
  } catch {
    throw new KumikiPanic(
      `The key ${JSON.stringify(key)} was not stored by a Set or Map member, so it reads back as no value of its structured key type`,
    );
  }
}

/** Unreachable while `restoreKey` handles every `KeyKind`; a type error otherwise. */
function assertNeverKind(kind: never): never {
  throw new Error(`unknown key kind ${String(kind)}`);
}

// Object.fromEntries defines each key as an own entry; assigning "__proto__" into a fresh object
// goes to the inherited __proto__ setter and makes no entry.
function setKeep(
  a: Record<string, true> | undefined | null,
  b: Record<string, true> | undefined | null,
  inB: boolean,
): Record<string, true> {
  return Object.fromEntries(
    Object.keys(a ?? {})
      .filter((k) => isEntryOf(b, k) === inB)
      .map((k) => [k, true]),
  );
}

// Asks `<` rather than subtracting: two `Text`s subtract to a number or to `NaN`, neither of
// which is their code-unit order. An absent or `NaN` value sorts last; "equal" to every value,
// a single one would stop the rest from sorting.
function ascending(a: unknown, b: unknown): number {
  const na = a == null || Number.isNaN(a);
  const nb = b == null || Number.isNaN(b);
  if (na || nb) return na === nb ? 0 : na ? 1 : -1;
  const x = a as number | string;
  const y = b as number | string;
  return x < y ? -1 : x > y ? 1 : 0;
}

function instantOf(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return Number.NaN;
  // Trimmed here, not in `Time.parse`: the reading refuses padded text, but a
  // `Time` that arrived as padded text still renders as the instant it names.
  const parsed = parseTime(value.trim());
  return parsed._tag === "Some" ? (parsed._0 as number) : Number.NaN;
}

/**
 * Every field of a value that names no instant is `NaN`, and nothing else on the page marks it, so
 * `format` reports it on the channel the verification tiers read. A field bound to a `Time` reads
 * its value through `format` too, though the program never calls it, so its report names the field.
 */
function reportNoInstant(value: unknown, pattern: string, field: string | undefined): void {
  const shown = showReportedValue(value);
  console.error(
    field === undefined
      ? `[kumiki] Time.format(${JSON.stringify(pattern)}) was given ${shown}, which names no instant, so each field renders as NaN`
      : `[kumiki] ${field} was given ${shown}, which names no instant, so the field shows nothing`,
  );
}

const ISO_TIME =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d+))?)?)?([Zz]|([+-])([01]\d|2[0-3]):([0-5]\d))?$/;

/** Whether month `m` (1–12) of year `y` has a day `d` — the proleptic Gregorian calendar. */
function isCalendarDate(y: number, m: number, d: number): boolean {
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = m === 2 ? (leap ? 29 : 28) : m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
  return m >= 1 && m <= 12 && d >= 1 && d <= days;
}

const INT_TEXT = /^[+-]?[0-9]+$/;
const FLOAT_TEXT = /^[+-]?[0-9]+([.][0-9]+)?([eE][+-]?[0-9]+)?$/;

/**
 * `Number` also reads blank text as 0, `0x` / `0o` / `0b`, `.5` and `1.`, so the form decides
 * which text reads and `Number` only its value.
 */
function readNumber(
  text: unknown,
  form: RegExp,
  holds: (n: number) => boolean,
): { _tag: "Some"; _0: unknown } | { _tag: "None" } {
  if (typeof text !== "string" || !form.test(text)) return None;
  const n = Number(text);
  return holds(n) ? Some(n) : None;
}

/**
 * `value` as slot `name`'s, noting in `refused` that its refinement does not take it when so. `own`
 * is what the run writes into in place.
 */
export function slotWrite(
  metas: Record<string, SlotGate & { volatile?: boolean }>,
  refused: RefusedWrite[],
  name: string,
  value: unknown,
  own?: Owned,
): unknown {
  const meta = metas[name];
  // One refusal discards the batch, so the slot's later writes are kept only to be hidden in the log.
  const noted = refused.some((write) => write.slot === name)
    ? meta?.volatile
    : !(own ? writesAccepted(meta, value, own) : slotAccepts(meta, value));
  if (noted) refused.push({ slot: name, value: own ? lent(own, value) : value });
  return value;
}

export function token(group: string, path: string[]): string {
  return tokenRef(group, path);
}

export function parseTime(text: unknown): { _tag: "Some"; _0: unknown } | { _tag: "None" } {
  const m = ISO_TIME.exec(String(text ?? ""));
  if (!m) return None;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!isCalendarDate(y, mo, d)) return None;
  // Milliseconds from the fraction's first three digits; the rest is finer
  // than a `Time` holds.
  const [h, mi, s] = [Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0)];
  const ms = Number((m[7] ?? "").padEnd(3, "0").slice(0, 3));
  // `setFullYear` / `setUTCFullYear` so a year below 100 is not read as 19xx.
  const at = new Date(2000, 0, 1);
  if (m[8] === undefined) {
    at.setFullYear(y, mo - 1, d);
    at.setHours(h, mi, s, ms);
    return Some(at.getTime());
  }
  at.setUTCFullYear(y, mo - 1, d);
  at.setUTCHours(h, mi, s, ms);
  // `+09:00` is nine hours ahead of UTC, so the instant is nine hours earlier.
  const sign = m[9] === "-" ? 1 : -1;
  const offset = m[9] ? sign * (Number(m[10]) * 60 + Number(m[11])) * 60_000 : 0;
  return Some(at.getTime() + offset);
}

/** `field` is the bound `input` that shows `ms`, as the program writes it, when one does. */
export function formatTime(ms: unknown, pattern: unknown, field?: string): string {
  const d = new Date(instantOf(ms));
  const p = typeof pattern === "string" ? pattern : String(pattern ?? "");
  if (Number.isNaN(d.getTime())) reportNoInstant(ms, p, field);
  const pad = (n: number, width = 2): string => String(n).padStart(width, "0");
  const fields: Record<string, string> = {
    yyyy: pad(d.getFullYear(), 4),
    MM: pad(d.getMonth() + 1),
    dd: pad(d.getDate()),
    HH: pad(d.getHours()),
    mm: pad(d.getMinutes()),
    ss: pad(d.getSeconds()),
  };
  return p.replace(/yyyy|MM|dd|HH|mm|ss/g, (tok) => fields[tok] ?? tok);
}

export function mapSize(m: unknown): number {
  if (m instanceof Map) return m.size;
  // `.size` on a receiver the checker could not type, such as a File read off `$event`.
  if (isFileValue(m)) return m.size;
  if (m && typeof m === "object") return Object.keys(m as object).length;
  return 0;
}

export function isEmpty(v: unknown): boolean {
  if (typeof v === "string" || Array.isArray(v)) return v.length === 0;
  if (v && typeof v === "object") return Object.keys(v).length === 0;
  return v === undefined || v === null;
}

export function mapKeys(m: Record<string, unknown> | undefined | null, kind?: KeyKind): unknown[] {
  return m ? Object.keys(m).map((k) => restoreKey(k, kind)) : [];
}

export function mapValues(m: Record<string, unknown> | undefined | null): unknown[] {
  return m ? Object.values(m) : [];
}

export function mapEntries(
  m: Record<string, unknown> | undefined | null,
  kind?: KeyKind,
): unknown[] {
  return m ? Object.entries(m).map(([k, v]) => [restoreKey(k, kind), v]) : [];
}

export function mapGet(m: Record<string, unknown> | undefined | null, k: unknown): unknown {
  return isEntryOf(m, k) ? (m as Record<string, unknown>)[entryKey(k)] : undefined;
}

/** Polymorphic `.get-or(default)` for Option-like values. */
export function getOr(v: unknown, fallback: unknown): unknown {
  if (v && typeof v === "object" && "_tag" in (v as Record<string, unknown>)) {
    const tagged = v as { _tag: string; _0?: unknown };
    if (tagged._tag === "Some" || tagged._tag === "Ok") {
      return tagged._0;
    }
    if (tagged._tag === "None" || tagged._tag === "Err") {
      return fallback;
    }
  }
  return v ?? fallback;
}

export function mapGetOr(
  m: Record<string, unknown> | undefined | null,
  k: unknown,
  def: unknown,
): unknown {
  return isEntryOf(m, k) ? (m as Record<string, unknown>)[entryKey(k)] : def;
}

/** `m`, a Map or a Set, to update its entry `k` in. A `[]` nothing says is a Set is an empty one. */
function entriesOf<V>(
  m: Record<string, V> | undefined | null,
  k: unknown,
  own: Owned | undefined,
): Record<string, V> {
  return writable(Array.isArray(m) ? { ...m } : (m ?? {}), { at: k, put: true }, own);
}

export function mapInsert(
  m: Record<string, unknown> | undefined | null,
  k: unknown,
  v: unknown,
  own?: Owned,
): Record<string, unknown> {
  const out = entriesOf(m, k, own);
  setEntry(out, entryKey(k), v);
  return out;
}

/** `Map.remove(k)` and `Set.remove(x)`. */
export function mapRemove<V>(
  m: Record<string, V> | undefined | null,
  k: unknown,
  own?: Owned,
): Record<string, V> {
  const out = entriesOf(m, k, own);
  delete out[entryKey(k)];
  return out;
}

export function listPush(xs: unknown[] | undefined | null, x: unknown, own?: Owned): unknown[] {
  const list = xs ?? [];
  const out = writable(list, { at: list.length }, own);
  out.push(x);
  return out;
}

export function filter(coll: unknown, pred: (x: unknown) => boolean, kind?: KeyKind): unknown {
  if (Array.isArray(coll)) return coll.filter((x) => pred(x));
  if (kind === undefined && variantIs(coll, "Some")) {
    const value = (coll as { _0: unknown })._0;
    return pred(value) ? coll : None;
  }
  if (kind === undefined && variantIs(coll, "None")) return coll;
  if (coll && typeof coll === "object") {
    return Object.fromEntries(
      Object.entries(coll).filter(([k, v]) => pred([restoreKey(k, kind), v])),
    );
  }
  return [];
}

export function listSize(xs: unknown[]): number {
  return xs?.length ?? 0;
}

export function listFilter<T>(xs: T[], pred: (x: T) => boolean): T[] {
  return (xs ?? []).filter(pred);
}

export function listFind<T>(xs: T[], pred: (x: T) => boolean): unknown {
  const hit = (xs ?? []).find(pred);
  return hit === undefined ? None : Some(hit);
}

export function contains(recv: unknown, x: unknown): boolean {
  if (typeof recv === "string") return recv.includes(x as string);
  return ((recv as unknown[] | null | undefined) ?? []).some((y) => valueEqual(y, x));
}

export function listUnique<T>(xs: T[] | undefined | null): T[] {
  const out: T[] = [];
  const seenPrimitives = new Set<unknown>();
  const keptObjects: unknown[] = [];
  for (const x of xs ?? []) {
    if (x !== null && typeof x === "object") {
      if (keptObjects.some((y) => valueEqual(y, x))) continue;
      keptObjects.push(x);
    } else if (!(typeof x === "number" && Number.isNaN(x))) {
      if (seenPrimitives.has(x)) continue;
      seenPrimitives.add(x);
    }
    out.push(x);
  }
  return out;
}

export function listMap<T, U>(xs: T[], fn: (x: T) => U): U[] {
  return (xs ?? []).map(fn);
}

export function mapOver(coll: unknown, fn: (x: unknown) => unknown, kind?: KeyKind): unknown {
  if (Array.isArray(coll)) return coll.map(fn);
  // A Map is handed its key kind; without one (an Option, a Result, or a receiver of undecided
  // type) the `_tag` decides.
  if (kind === undefined) {
    for (const tag of ["Some", "Ok"]) {
      if (variantIs(coll, tag)) {
        return { _tag: tag, _0: fn((coll as { _0: unknown })._0) };
      }
    }
    if (variantIs(coll, "None") || variantIs(coll, "Err")) return coll;
  }
  if (coll && typeof coll === "object") {
    return Object.fromEntries(
      Object.entries(coll).map(([k, v]) => [k, fn([restoreKey(k, kind), v])]),
    );
  }
  return coll == null ? [] : fn(coll);
}

/** Option(T).flat-map(f): Some(v) -> f(v), None -> None. f returns an Option. */
export function flatMapOption(opt: unknown, fn: (x: unknown) => unknown): unknown {
  if (opt && typeof opt === "object" && "_tag" in (opt as Record<string, unknown>)) {
    const tagged = opt as { _tag: string; _0?: unknown };
    if (tagged._tag === "Some" || tagged._tag === "Ok") return fn(tagged._0);
    return opt; // None / Err pass through
  }
  return None;
}

export function listSortBy<T>(xs: T[], keyOf: (x: T) => unknown): T[] {
  // Sorts each element boxed with its key: `Array.prototype.sort` moves an `undefined`
  // element to the end without asking the comparator, past a later `null` or `NaN`, where an
  // absent value keeps the order it had among them.
  return (xs ?? [])
    .map((x) => ({ x, key: keyOf(x) }))
    .sort((a, b) => ascending(a.key, b.key))
    .map((e) => e.x);
}

export function listSort(xs: unknown[] | undefined | null): unknown[] {
  const arr = xs ?? [];
  // Judged by each present element's runtime type: all numbers or all `Text`, the elements are
  // ordered as `sort-by` orders the same values as keys. A list mixing the two is ordered by
  // each element's text instead, since `<` between a number and a `Text` is no order: `10`
  // and `"a"` compare equal while `10` and `"9"` compare as numbers.
  const only = (type: "number" | "string") => arr.every((x) => x == null || typeof x === type);
  if (only("number") || only("string")) return listSortBy(arr, (x) => x);
  return listSortBy(arr, (x) => (x == null ? x : String(x)));
}

/** List(T).fold(init, expr): left fold with $1=acc, $2=elem. */
export function listFold<T, A>(xs: T[], init: A, fn: (acc: A, x: T, own: Owned) => A): A {
  const own = owned();
  let acc = init;
  for (const x of xs ?? []) acc = fn(acc, x, own);
  return acc;
}

/** List(T).to-map(expr): each element under the key `expr` gives, the last where two give one. */
export function listToMap<T>(
  xs: readonly T[] | undefined | null,
  keyOf: (x: T, i: number) => unknown,
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [i, x] of (xs ?? []).entries()) setEntry(out, entryKey(keyOf(x, i)), x);
  return out;
}

/** List(T).group-by(expr): the elements of each key `expr` gives, in the order of the list. */
export function listGroupBy<T>(
  xs: readonly T[] | undefined | null,
  keyOf: (x: T, i: number) => unknown,
): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const [i, x] of (xs ?? []).entries()) {
    const key = entryKey(keyOf(x, i));
    const group = Object.hasOwn(out, key) ? out[key] : undefined;
    if (group) group.push(x);
    else setEntry(out, key, [x]);
  }
  return out;
}

export function setToggle(
  s: Record<string, true> | undefined,
  x: unknown,
  own?: Owned,
): Record<string, true> {
  return isEntryOf(s, x) ? mapRemove(s, x, own) : setAdd(s, x, own);
}

export function add(a: unknown, b: unknown): unknown {
  if (typeof a === "string" || typeof b === "string") {
    return show(a) + show(b);
  }
  return (a as number) + (b as number);
}

// A record, Map or Set adds no shown value, at any depth, and a variant's payload none, so among
// elements that differ only there the key is positional: a row edited in place keeps its key, and
// its element. Only an element that shows all of itself has `alike`, the key without its
// occurrence: another that has the same is its equal, and may take its element.
export function loopMarks(xs: readonly unknown[], loop: string): LoopMark[] {
  const seen = new Map<string, number>();
  return xs.map((x, i) => {
    const element = { partial: false };
    const shown = show(x, 0, element);
    const n = (seen.get(shown) ?? 0) + 1;
    seen.set(shown, n);
    const key = `${loop}|${n}|${shown}`;
    const row = { at: `${loop}|${i}`, shown: `${loop}||${shown}` };
    return element.partial ? { key, row } : { key, alike: row.shown, row };
  });
}

// What an older compiler's output calls, which writes no `alike`.
export function loopKeys(xs: readonly unknown[], loop: string): string[] {
  return loopMarks(xs, loop).map((mark) => mark.key);
}

// `element`, given for a loop's key, asks for what the key shows, and is told when that leaves a
// part of the value out.
export function show(v: unknown, shape?: ShowShape, element?: { partial: boolean }): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Uint8Array) {
    let bin = "";
    for (const byte of v) bin += String.fromCharCode(byte);
    return btoa(bin);
  }
  if (typeof v !== "object") return String(v);
  // A descriptor's tag, then its slots; what a slot holds depends on the tag.
  const d = isDescriptor(shape) ? shape : ([0] as const);
  const tag = d[0];
  if (!tag && "_tag" in v) {
    if (element && Object.keys(v).length > 1) element.partial = true;
    return v._tag as string;
  }
  const at = (x: unknown, s?: ShowShape): string =>
    typeof x === "string" ? JSON.stringify(x) : show(x, s, element);
  const list = Array.isArray(v);
  if (element && !list && isPlainDataBag(v)) {
    element.partial = true;
    return "";
  }
  const o = v as Record<string, unknown>;
  // A Map's or Set's key kind reads its stored keys back: a Set is the Map of its members to
  // `true`. A Tuple's slots past its tag are all shapes, which its type cannot say by index.
  // A record's shape is read for its own entries: an inherited `constructor` is no field's.
  const items = list
    ? v.map((x, i) => at(x, tag === "l" ? d[1] : tag === "t" ? (d[i + 1] as ShowShape) : 0))
    : tag === "m" || tag === "s"
      ? (mapEntries(o, d[1] || undefined) as [unknown, unknown][]).map(
          ([k, x]) => at(k, d[2]) + (tag === "m" ? `: ${at(x, d[3])}` : ""),
        )
      : Object.keys(o).map(
          (k) =>
            `${k}: ${at(o[k], shape && !isDescriptor(shape) && Object.hasOwn(shape, k) ? shape[k] : 0)}`,
        );
  const [open, close] = tag === "t" ? "()" : list || tag === "s" ? "[]" : "{}";
  return open + items.join(", ") + close;
}

// An ARIA value as the text it shows. A nullish one stays nullish: it writes no attribute, and
// still replaces the value a user tile's root gives the same name.
export function showAttr(v: unknown, shape?: ShowShape): unknown {
  return v === null || v === undefined ? v : show(v, shape);
}

// A tile's `aria` value: each of its values as `showAttr` writes it. A value that is no map is
// handed back for the renderer to refuse.
export function showEach(m: unknown, shape?: ShowShape): unknown {
  if (m === null || typeof m !== "object" || Array.isArray(m)) return m;
  return Object.fromEntries(
    Object.entries(m).map(([key, v]) => [key, showAttr(v, entryShape(shape, key))]),
  );
}

export function fmt(template: unknown, ...args: unknown[]): string {
  return show(template).replace(/\{(\d+)\}/g, (placeholder, digits: string) => {
    const i = Number(digits);
    return i < args.length ? show(args[i]) : placeholder;
  });
}

export function eq(a: unknown, b: unknown): boolean {
  return valueEqual(a, b);
}

export function freshId(): string {
  return readEnv("fresh-id", newId);
}

export function now(): number {
  return readEnv("now", () => Date.now());
}

export function random(): number {
  return readEnv("random", () => Math.random());
}

export function recordCopy(
  rec: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return { ...rec, ...patch };
}

export function unwrap(opt: unknown): unknown {
  if (opt && typeof opt === "object" && "_tag" in opt) {
    const o = opt as { _tag: string; _0?: unknown };
    if (o._tag === "Some" || o._tag === "Ok") return o._0;
    if (o._tag === "None") throw new KumikiPanic("get called on None");
    if (o._tag === "Err") throw new KumikiPanic("get called on an Err value");
  }
  return opt;
}

export function setPath(
  obj: unknown,
  path: readonly PathSegment[],
  value: unknown,
  own?: Owned,
): unknown {
  return _setPathHelper(obj, path, value, undefined, own);
}

export function index(recv: unknown, key: unknown): unknown {
  if (Array.isArray(recv)) return recv[listPosition(recv, key)];
  if (isEntryOf(recv, key)) return (recv as Record<string, unknown>)[entryKey(key)];
  const shown = typeof key === "string" ? JSON.stringify(key) : entryKey(key);
  const seen = JSON.stringify(recv);
  // A Map, a record and a variant are all plain objects, and a Map may hold the key "_tag",
  // so the message names none of them.
  throw new KumikiPanic(
    recv && typeof recv === "object"
      ? `Key ${shown} is not in ${seen}`
      : `Index ${shown} reaches no List or Map, but ${seen}`,
  );
}

/** `panic(message)` — raise Kumiki's controlled stop-the-program signal. */
export function panic(message: unknown): never {
  throw new KumikiPanic(String(message));
}

export function boundaryPanic(e: unknown, location: string): Record<string, unknown> {
  if (!isPanic(e)) throw e;
  // Recorded at the location the fallback shows, so the step and the fallback agree.
  const at = e.location || location;
  const { rec, episodeId } = recordInRenderPass(e, at);
  return userPanicInfo(rec, at, episodeId);
}

export function optionGetOr(opt: unknown, def: unknown): unknown {
  if (opt && typeof opt === "object" && "_tag" in opt) {
    const o = opt as { _tag: string; _0?: unknown };
    if (o._tag === "Some") return o._0;
    if (o._tag === "None") return def;
  }
  return opt ?? def;
}

export function Some(v: unknown): { _tag: "Some"; _0: unknown } {
  return { _tag: "Some", _0: v };
}

export const None: { _tag: "None" } = { _tag: "None" };

export function Ok(v: unknown): { _tag: "Ok"; _0: unknown } {
  return { _tag: "Ok", _0: v };
}

export function Err(v: unknown): { _tag: "Err"; _0: unknown } {
  return { _tag: "Err", _0: v };
}

export function variant(tag: string, ...args: unknown[]): { _tag: string; [k: string]: unknown } {
  const o: { _tag: string; [k: string]: unknown } = { _tag: tag };
  args.forEach((a, i) => {
    o[`_${i}`] = a;
  });
  return o;
}

export function variantIs(v: unknown, tag: string): boolean {
  return !!v && typeof v === "object" && "_tag" in v && (v as { _tag: string })._tag === tag;
}

/** List(T).chunk(n) → List(List(T)). The last chunk may be shorter. */
export function listChunk(xs: unknown[] | undefined | null, n: number): unknown[] {
  const arr = xs ?? [];
  const size = Math.max(1, Math.floor(n));
  const out: unknown[] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** List(T).zip(other) → List(Tuple(T, U)); truncates to the shorter list. */
export function listZip(
  a: unknown[] | undefined | null,
  b: unknown[] | undefined | null,
): unknown[] {
  const xs = a ?? [];
  const ys = b ?? [];
  const n = Math.min(xs.length, ys.length);
  const out: unknown[] = [];
  for (let i = 0; i < n; i++) out.push([xs[i], ys[i]]);
  return out;
}

/** Map(K,V).update(k, fn): apply fn to the current value of k, no-op if absent. */
export function mapUpdate(
  m: Record<string, unknown> | undefined | null,
  k: unknown,
  fn: (v: unknown) => unknown,
  own?: Owned,
): Record<string, unknown> {
  const obj = m ?? {};
  if (!isEntryOf(obj, k)) return obj;
  const held = obj[entryKey(k)];
  return mapInsert(obj, k, fn(own ? lent(own, held) : held), own);
}

/** The Set of `xs`: a Set written out, or List(T).to-set. */
export function setOf(xs: readonly unknown[] | undefined | null): Record<string, true> {
  const s: Record<string, true> = {};
  for (const x of xs ?? []) setEntry(s, entryKey(x), true);
  return s;
}

/** Set(T).add(x). Sets are stored as `{ [entryKey(x)]: true }`. */
export function setAdd(
  s: Record<string, true> | undefined | null,
  x: unknown,
  own?: Owned,
): Record<string, true> {
  return mapInsert(s, x, true, own) as Record<string, true>;
}

/** Set(T).union(other). */
export function setUnion(
  a: Record<string, true> | undefined | null,
  b: Record<string, true> | undefined | null,
): Record<string, true> {
  return { ...(a ?? {}), ...(b ?? {}) };
}

/** Set(T).intersect(other) — keys present in both. */
export function setIntersect(
  a: Record<string, true> | undefined | null,
  b: Record<string, true> | undefined | null,
): Record<string, true> {
  return setKeep(a, b, true);
}

/** Set(T).diff(other) — keys in a not in b. */
export function setDiff(
  a: Record<string, true> | undefined | null,
  b: Record<string, true> | undefined | null,
): Record<string, true> {
  return setKeep(a, b, false);
}

/** Option(T).or / Result(T,E).or — receiver when Some/Ok, else `other`. */
export function or(v: unknown, other: unknown): unknown {
  if (v && typeof v === "object" && "_tag" in (v as Record<string, unknown>)) {
    const tag = (v as { _tag: string })._tag;
    if (tag === "Some" || tag === "Ok") return v;
    if (tag === "None" || tag === "Err") return other;
  }
  return v ?? other;
}

/** Result(T,E).map-err(fn) — maps the Err payload, passes Ok through unchanged. */
export function mapErr(r: unknown, fn: (e: unknown) => unknown): unknown {
  if (r && typeof r === "object" && "_tag" in (r as Record<string, unknown>)) {
    const t = r as { _tag: string; _0?: unknown };
    if (t._tag === "Err") return { _tag: "Err", _0: fn(t._0) };
  }
  return r;
}

/** Polymorphic `.diff`: the receiver minus the argument (Time) or Set difference. */
export function diff(a: unknown, b: unknown): unknown {
  if (typeof a === "number" || typeof b === "number") {
    return (a as number) - (b as number);
  }
  return setDiff(a as Record<string, true>, b as Record<string, true>);
}

/** List(T).head → Option(T). */
export function listHead(xs: unknown[] | undefined | null): unknown {
  const a = xs ?? [];
  return a.length > 0 ? Some(a[0]) : None;
}

/** List(T).tail → List(T) (all but the first; empty list stays empty). */
export function listTail(xs: unknown[] | undefined | null): unknown[] {
  return (xs ?? []).slice(1);
}

/** List(T).last → Option(T). */
export function listLast(xs: unknown[] | undefined | null): unknown {
  const a = xs ?? [];
  return a.length > 0 ? Some(a[a.length - 1]) : None;
}

/** Set(T).to-list / Option(T).to-list → List(T). */
export function toList(v: unknown, kind?: KeyKind): unknown[] {
  if (kind === undefined && v && typeof v === "object" && "_tag" in v) {
    const o = v as { _tag: string; _0?: unknown };
    return o._tag === "Some" ? [o._0] : [];
  }
  // Return a fresh copy so the result never aliases a slot array, matching listHead/listTail/listLast which all produce new values.
  if (Array.isArray(v)) return [...v];
  // Set is stored as `{ [entryKey(x)]: true }`, so the element is read back through its recorded kind.
  if (v && typeof v === "object") {
    return Object.keys(v as Record<string, unknown>).map((k) => restoreKey(k, kind));
  }
  return [];
}

/** Result(T,E).get-err → E; panics (KumikiPanic) if the value is Ok. */
export function getErr(r: unknown): unknown {
  if (r && typeof r === "object" && "_tag" in (r as Record<string, unknown>)) {
    const t = r as { _tag: string; _0?: unknown };
    if (t._tag === "Err") return t._0;
  }
  throw new KumikiPanic("get-err called on a non-Err value");
}

/** Result(T,E).to-option → Option(T): Ok(v) → Some(v), Err(_) → None. */
export function toOption(r: unknown): unknown {
  if (r && typeof r === "object" && "_tag" in (r as Record<string, unknown>)) {
    const t = r as { _tag: string; _0?: unknown };
    if (t._tag === "Ok") return Some(t._0);
  }
  return None;
}

// Every text-to-Int / Float reading codegen emits calls these, so no two spellings can read a
// text differently. An Int past ±(2^53 - 1) would be another number than the one spelt.
export function parseIntOpt(text: unknown): { _tag: "Some"; _0: unknown } | { _tag: "None" } {
  return readNumber(text, INT_TEXT, Number.isSafeInteger);
}

export function parseFloatOpt(text: unknown): { _tag: "Some"; _0: unknown } | { _tag: "None" } {
  return readNumber(text, FLOAT_TEXT, Number.isFinite);
}

export function fileUrl(file: unknown): string {
  if (!file || typeof file !== "object") return "";
  const tagged = file as { _tag?: string; _0?: unknown };
  const inner = tagged._tag === "Some" ? tagged._0 : file;
  if (!inner || typeof inner !== "object") return "";
  const handle = (inner as { _file?: unknown })._file;
  if (
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    !(handle instanceof Blob)
  ) {
    return "";
  }
  const cached = _fileUrlCache.get(handle);
  if (cached) return cached;
  const url = URL.createObjectURL(handle);
  _fileUrlCache.set(handle, url);
  revokeWith(handle, url);
  return url;
}

/** `<effect>.running`, and `<effect>.running(<input>)` where `about` holds the input. */
export function running(app: object, effect: string, ...about: unknown[]): boolean {
  return readEnv(
    "effect-running",
    () => (app as Partial<MountedApp>)._running?.(effect, about) ?? false,
  );
}

export function prefersDark(): boolean {
  return readEnv("prefers-dark", () => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
}

/** `Bytes.from-text(text)` — UTF-8 encode. */
export function bytesFromText(text: unknown): Uint8Array {
  return new TextEncoder().encode(String(text ?? ""));
}

export function bytesFromBase64(b64: unknown): Uint8Array {
  if (b64 == null) return new Uint8Array();
  const s = String(b64);
  let bin: string;
  try {
    bin = atob(s);
  } catch {
    return new Uint8Array();
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** `Bytes.from-bytes(list)` — from List(Int) of byte values; clamps to low 8 bits. */
export function bytesFromBytes(arr: unknown): Uint8Array {
  const xs = Array.isArray(arr) ? (arr as number[]) : [];
  const out = new Uint8Array(xs.length);
  for (let i = 0; i < xs.length; i++) out[i] = Number(xs[i]) & 0xff;
  return out;
}

export function isFileValue(v: unknown): v is { size: number; _file: Blob } {
  return (
    typeof Blob !== "undefined" &&
    !!v &&
    typeof v === "object" &&
    (v as { _file?: unknown })._file instanceof Blob
  );
}

const _fileUrlCache: WeakMap<Blob, string> = new WeakMap();
let _fileUrlRegistry: FinalizationRegistry<string> | undefined;

/** Frees `url` once nothing holds `file` any more. */
function revokeWith(file: Blob, url: string): void {
  if (typeof FinalizationRegistry === "undefined") return;
  _fileUrlRegistry ??= new FinalizationRegistry((stale: string) => {
    try {
      URL.revokeObjectURL(stale);
    } catch {
      // Old URLs on a closed document throw; nothing to do.
    }
  });
  _fileUrlRegistry.register(file, url);
}
