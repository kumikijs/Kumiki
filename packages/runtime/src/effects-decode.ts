import type { RefinementFailure } from "./core.ts";
import { showRefinementFailure } from "./core.ts";

/**
 * What `Decoder.Json(T)` lowers to: given a parsed value, the `T` it read from it, built anew and
 * holding only what `T` declares, or the first position that is not a `T`. It leaves the value it
 * is given as it was.
 */
export type DecodeCheck = (
  v: unknown,
) => { kind: "ok"; value: unknown } | { kind: "err"; value: RefinementFailure };

/** The sentinels `Decoder.Json` / `Decoder.Text` / `Decoder.Bytes` / `Decoder.None` lower to. */
const SENTINELS = ["json", "text", "bytes", "none"] as const;

/** What a body is read by: a sentinel naming the decoding, or the check above. */
export type Decode = (typeof SENTINELS)[number] | DecodeCheck;

/** A `decode` that is none of the decoders, and the message naming it that the effect fails with. */
export type NotADecoder = { refused: string };

/**
 * A missing or `null` `decode` is JSON. Anything else that is no decoder is refused: the checker
 * holds a `decode` a literal writes to `Decoder`, but one computed at run time (in a request a
 * `fn` returns, a slot holds, or `$1` is) can hold any value, and read as some fallback decoding
 * it would deliver a value of a type the effect does not declare, with nothing reporting it.
 */
export function decodeOf(decode: unknown): Decode | NotADecoder {
  if (decode === undefined || decode === null) return "json";
  if (typeof decode === "function") return decode as DecodeCheck;
  const sentinel = SENTINELS.find((s) => s === decode);
  if (sentinel) return sentinel;
  return { refused: `decode is ${shown(decode)}, which is not a Decoder` };
}

/** What `T.from-json(text)` answers: the `T` that `decode` reads in `text`, or why there is none. */
export function readJson(
  text: string,
  decode: Decode,
): { _tag: "Ok"; _0: unknown } | { _tag: "Err"; _0: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { _tag: "Err", _0: String(e) };
  }
  const read = check(decode, value);
  return read.ok ? { _tag: "Ok", _0: read.value } : { _tag: "Err", _0: read.why };
}

/** `value` as JSON writes it, or its `typeof` where JSON has no text for it. */
function shown(value: unknown): string {
  try {
    return JSON.stringify(value) ?? typeof value;
  } catch {
    return typeof value;
  }
}

/** Whether `decode` parses the body as JSON — the sentinel, or a `Decoder.Json(T)` check. */
export function decodesJson(decode: Decode): decode is "json" | DecodeCheck {
  return decode === "json" || typeof decode === "function";
}

/** What a read holds before it is decoded, read only the way the decoder asks. */
export type Undecoded = {
  text: () => Promise<string>;
  bytes: () => Promise<Uint8Array>;
  /** How a JSON decoding parses the text, for a read that stores a form of its own. */
  parse?: (text: string) => unknown;
  /** What a text `parse` throws on is reported as, after `decode failed: `. */
  unparsed?: (e: unknown) => string;
};

/** The refused `text` is what an `HttpError` carries as its `body`. */
export type Decoded = { ok: true; value: unknown } | { ok: false; message: string; text: string };

export async function decodeRead(decode: Decode, read: Undecoded): Promise<Decoded> {
  if (decodesJson(decode)) {
    const text = await read.text();
    const parse = read.parse ?? JSON.parse;
    let value: unknown;
    try {
      value = parse(text);
    } catch (e) {
      const why = read.unparsed ? read.unparsed(e) : String(e);
      return { ok: false, message: `decode failed: ${why}`, text };
    }
    const checked = decodeChecked(decode, value);
    return checked.ok ? checked : { ...checked, text };
  }
  switch (decode) {
    case "text":
      return { ok: true, value: await read.text() };
    case "bytes":
      return { ok: true, value: await read.bytes() };
    case "none":
      return { ok: true, value: null };
  }
}

/**
 * What a read delivers once `decode` has checked `value`: the value the check read from it, or
 * why it refused. A decoding with no check delivers `value` itself. A check that throws, as a
 * recursive type's does on a value nested past what the stack holds, refuses the value too, and
 * so does one that answers neither `ok` nor `err`.
 */
export function decodeChecked(
  decode: Decode,
  value: unknown,
): { ok: true; value: unknown } | { ok: false; message: string } {
  const read = check(decode, value);
  return read.ok ? read : { ok: false, message: `decode failed: ${read.why}` };
}

export function check(
  decode: Decode,
  value: unknown,
): { ok: true; value: unknown } | { ok: false; why: string } {
  if (typeof decode !== "function") return { ok: true, value };
  let answer: ReturnType<DecodeCheck>;
  try {
    answer = decode(value);
  } catch (e) {
    return { ok: false, why: String(e) };
  }
  if (answer?.kind === "ok") return { ok: true, value: answer.value };
  const why =
    answer?.kind === "err"
      ? showRefinementFailure(answer.value)
      : `decode answered ${shown(answer)}, not {kind, value}`;
  return { ok: false, why };
}
