import type { EffectResult } from "./core.ts";
import { decodeOf, decodeRead } from "./effects-decode.ts";
import { bytesFromText, isFileValue, None, Some, show } from "./stdlib.ts";

type Backend = "localStorage" | "sessionStorage";

// No JSON text starts with it, so a text stored as plain JSON, whichever build
// wrote it, never reads as tagged.
const TAGGED = "~";

// The numbers JSON has no form for, each by the one spelling its `$float` tag takes.
const FLOATS = new Map([
  ["NaN", Number.NaN],
  ["Infinity", Number.POSITIVE_INFINITY],
  ["-Infinity", Number.NEGATIVE_INFINITY],
  ["-0", -0],
]);

// Standard base64, padded, as `btoa` writes it.
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isUntagged(v: unknown): boolean {
  return typeof v === "number" && (!Number.isFinite(v) || Object.is(v, -0));
}

function tagOf(v: unknown): unknown {
  // `untag` reads back only padded standard base64 (`BASE64`), which is what `Bytes.show` writes.
  if (v instanceof Uint8Array) return { $bytes: show(v) };
  if (isUntagged(v)) return { $float: Object.is(v, -0) ? "-0" : String(v) };
  return v;
}

/** Whether `v` holds, anywhere in it, a value JSON has no form for. */
function needsTags(v: unknown): boolean {
  if (v instanceof Uint8Array || isUntagged(v)) return true;
  if (v === null || typeof v !== "object") return false;
  return (Array.isArray(v) ? v : Object.values(v)).some(needsTags);
}

// An object key may start with `$` (a Map or Set of Text); one more `$` in front keeps it from
// reading as a tag.
function shiftKeys(v: unknown, shift: 1 | -1): unknown {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return v;
  const entries = Object.entries(v);
  if (!entries.some(([k]) => k.startsWith("$"))) return v;
  const shifted = (k: string) => (shift === 1 ? `$${k}` : k.slice(1));
  return Object.fromEntries(entries.map(([k, x]) => [k.startsWith("$") ? shifted(k) : k, x]));
}

function encodeStored(value: unknown): string | undefined {
  if (!needsTags(value)) return JSON.stringify(value);
  return (
    TAGGED +
    JSON.stringify(value, (_key, v: unknown) => {
      const tag = tagOf(v);
      return tag !== v ? tag : shiftKeys(v, 1);
    })
  );
}

// In the tagged form a key that starts with one `$` belongs to a tag, and a tag is exactly
// `{"$bytes": <base64>}` or `{"$float": <one of FLOATS>}`; anything else is not a stored value.
function untag(_key: string, v: unknown): unknown {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return v;
  const keys = Object.keys(v);
  const tag = keys.find((k) => k.startsWith("$") && !k.startsWith("$$"));
  if (tag === undefined) return shiftKeys(v, -1);
  const x = (v as Record<string, unknown>)[tag];
  if (keys.length === 1 && tag === "$bytes" && typeof x === "string" && BASE64.test(x)) {
    return Uint8Array.from(atob(x), (c) => c.charCodeAt(0));
  }
  if (keys.length === 1 && tag === "$float" && typeof x === "string" && FLOATS.has(x)) {
    return FLOATS.get(x);
  }
  throw new Error(`${JSON.stringify(v)} is not a tag`);
}

function decodeStored(raw: string): unknown {
  return raw.startsWith(TAGGED) ? JSON.parse(raw.slice(TAGGED.length), untag) : JSON.parse(raw);
}

// What `storage-write` stores for a `Bytes` is that one value in the tagged form, so
// `Decoder.Bytes` reads it back as those bytes. Any other text, tagged or not, is its UTF-8.
function bytesOf(raw: string): Uint8Array {
  const stored = raw.startsWith(TAGGED) ? decodedOrUndefined(raw) : undefined;
  return stored instanceof Uint8Array ? stored : bytesFromText(raw);
}

function decodedOrUndefined(raw: string): unknown {
  try {
    return decodeStored(raw);
  } catch {
    return undefined;
  }
}

/** What a read of `backend` asks for. */
export type StoredRead = { key: string; decode?: unknown };

async function readFrom(backend: Backend, input: unknown): Promise<EffectResult> {
  try {
    const { key, decode } = input as StoredRead;
    return await readStored(backend, { key, decode }, () => globalThis[backend].getItem(key));
  } catch (e) {
    return failed(String(e));
  }
}

/** What `held` answers of the text under `key`, as the `Option` its `decode` reads in it. */
export async function readStored(
  backend: Backend,
  { key, decode: given }: StoredRead,
  held: () => string | null,
): Promise<EffectResult> {
  const decode = decodeOf(given);
  if (typeof decode === "object") return failed(decode.refused);
  const raw = held();
  if (raw === null) return { kind: "ok", value: None };
  // The tagged form is JSON's, so a JSON decoding reads it, and `Decoder.Text` delivers the
  // stored text as it is.
  const decoded = await decodeRead(decode, {
    text: async () => raw,
    bytes: async () => bytesOf(raw),
    parse: decodeStored,
    unparsed: (e) =>
      `the text under ${JSON.stringify(key)} in ${backend} is not a stored value (${String(e)})`,
  });
  return decoded.ok ? { kind: "ok", value: Some(decoded.value) } : failed(decoded.message);
}

/** An `err` whose value is the message itself, the declared `Text`. */
export function failed(message: string): EffectResult {
  return { kind: "err", value: message };
}

function attempt(backend: Backend, call: string, run: (s: Storage) => void): EffectResult {
  try {
    run(globalThis[backend]);
    return { kind: "ok", value: null };
  } catch (e) {
    return failed(`${backend}.${call} failed: ${String(e)}`);
  }
}

// A `File` is its fields beside `_file`, the picked file, which JSON writes as `{}`. One with no
// file in `_file` (decoded from JSON) has nothing to lose and is stored as its JSON, `_file: {}`
// included.
function heldFile(v: unknown): { _file: Blob; name?: unknown } | undefined {
  if (v === null || typeof v !== "object" || v instanceof Uint8Array) return undefined;
  if (isFileValue(v)) return v;
  for (const x of Array.isArray(v) ? v : Object.values(v)) {
    const file = heldFile(x);
    if (file) return file;
  }
  return undefined;
}

function writeTo(backend: Backend, cap: string, input: unknown): EffectResult {
  if (typeof input !== "object" || input === null) {
    return failed(`${cap}: the request is not a record (got ${String(input)})`);
  }
  const req = input as { key?: unknown; value?: unknown };
  const key = req.key;
  if (typeof key !== "string" || key === "") {
    return failed(`${cap}: a write or a remove needs a non-empty text key (got ${String(key)})`);
  }
  const at = JSON.stringify(key);
  if (!("value" in req)) return attempt(backend, `removeItem(${at})`, (s) => s.removeItem(key));
  const file = heldFile(req.value);
  if (file) {
    const name = JSON.stringify(String(file.name));
    return failed(
      `${cap}: the value for ${at} holds the File ${name}, and ${backend} would keep only its name, size and type, not the file; nothing was stored`,
    );
  }
  const raw = encodeStored(req.value);
  if (raw === undefined) {
    return failed(`${cap}: the value for ${at} cannot be stored (got ${String(req.value)})`);
  }
  return attempt(backend, `setItem(${at})`, (s) => s.setItem(key, raw));
}

export async function storageRead(input: unknown): Promise<EffectResult> {
  return readFrom("localStorage", input);
}

export async function storageWrite(input: unknown): Promise<EffectResult> {
  return writeTo("localStorage", "storage.write", input);
}

/** A `storage.write` declared `in=Unit` with no `map-request`: empties the origin's localStorage. */
export async function storageClear(): Promise<EffectResult> {
  return attempt("localStorage", "clear()", (s) => s.clear());
}

export async function sessionRead(input: unknown): Promise<EffectResult> {
  return readFrom("sessionStorage", input);
}

export async function sessionWrite(input: unknown): Promise<EffectResult> {
  return writeTo("sessionStorage", "session.write", input);
}

/** A `session.write` declared `in=Unit` with no `map-request`: empties the tab's sessionStorage. */
export async function sessionClear(): Promise<EffectResult> {
  return attempt("sessionStorage", "clear()", (s) => s.clear());
}
