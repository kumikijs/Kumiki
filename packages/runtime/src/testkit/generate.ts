import { entryKey } from "../core.ts";
import { reportText } from "./expect.ts";

/** A type's generation recipe, emitted by codegen from the `for-all` types. */
export type GenDesc =
  | { t: "Int"; min?: number; max?: number; oneOf?: (number | string)[] }
  | { t: "Float"; min?: number; max?: number; oneOf?: (number | string)[] }
  | {
      t: "Text";
      minLen?: number;
      maxLen?: number;
      /** A refined shape to build an instance of, rather than free text. */
      form?: "email" | "url" | "uuid";
      oneOf?: (number | string)[];
    }
  | { t: "Bytes" }
  | { t: "Bool" }
  | { t: "Unit" }
  | { t: "List"; elem: GenDesc }
  | { t: "Set"; elem: GenDesc }
  | { t: "Map"; key: GenDesc; val: GenDesc }
  | { t: "Option"; inner: GenDesc }
  /** `base`: the outcomes to take past the recursion depth bound ({@link GEN_DEPTH}). */
  | { t: "Result"; ok: GenDesc; err: GenDesc; base?: ("Ok" | "Err")[] }
  | { t: "Record"; fields: { name: string; desc: GenDesc }[] }
  | { t: "Tuple"; items: GenDesc[] }
  /** `base`: the variants (by index) to take past the recursion depth bound. */
  | { t: "Union"; variants: { name: string; payloads: GenDesc[] }[]; base?: number[] }
  /** A recursive type: inside `body`, `{t: "Rec", name}` is a step back into it. */
  | { t: "Fix"; name: string; body: GenDesc }
  | { t: "Rec"; name: string };

/**
 * Defines rather than assigns, since an assignment to `"__proto__"` hits the inherited setter and
 * makes no entry; the flags match an assigned property, so spread, JSON and a later overwrite treat
 * it alike.
 */
export function putOwn(o: Record<string, unknown>, k: string, v: unknown): void {
  Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
}

/** Deterministic PRNG (mulberry32) so a failing property reproduces exactly. */
export function _rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function _hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const _GEN_ASCII = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ";

/** How much longer than its shortest a generated text may be when nothing caps it. */
const GEN_TEXT_SPAN = 50;

/** The most bytes a generated `Bytes` holds. */
const GEN_BYTES_MAX = 50;

/**
 * A value of one of the shapes `email` / `url` / `uuid` refine to, within the lengths given. The
 * compiler refuses lengths no instance has (an email or url shorter than 5, a uuid other than 36).
 */
function genForm(
  form: "email" | "url" | "uuid",
  rng: () => number,
  minLen: number | undefined,
  maxLen: number | undefined,
): string {
  const hex = (n: number): string => {
    let s = "";
    for (let i = 0; i < n; i++) s += "0123456789abcdef"[Math.floor(rng() * 16)];
    return s;
  };
  const word = (n: number): string => {
    let s = "";
    for (let i = 0; i < n; i++) s += "abcdefghijklmnopqrstuvwxyz"[Math.floor(rng() * 26)];
    return s;
  };
  if (form === "uuid") return `${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}`;
  if (minLen === undefined && maxLen === undefined) {
    if (form === "email") return `${word(6)}@${word(6)}.example.com`;
    return `https://${word(6)}.example.com/${word(4)}`;
  }
  const lo = Math.max(minLen ?? 0, 5);
  const hi = maxLen ?? lo + GEN_TEXT_SPAN;
  const len = lo + Math.floor(rng() * (hi - lo + 1));
  if (form === "email") {
    const tld = Math.min(3, len - 4);
    const rest = len - 2 - tld;
    const local = 1 + Math.floor(rng() * (rest - 1));
    return `${word(local)}@${word(rest - local)}.${word(tld)}`;
  }
  if (len >= 22) {
    const host = 1 + Math.floor(rng() * (len - 21));
    return `https://${word(host)}.example.com/${word(len - 21 - host)}`;
  }
  if (len >= 9) return `https://${word(len - 8)}`;
  return `${word(len - 4)}://${word(1)}`;
}

// Every value in a shape passes the runtime's own check for the form, so a shrunk form stays one.
const FORM_SHAPES: Record<"email" | "url" | "uuid", readonly RegExp[]> = {
  email: [/^[a-z]+@[a-z]+\.example\.com$/],
  url: [/^https:\/\/[a-z]+\.example\.com\/[a-z]+$/],
  uuid: [/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/],
};

// The shapes `genForm` builds an email or url in when a length refinement sits beside it. A url
// takes one of three by its length (up to 8, 9 to 21, from 22), and no value fits two of them.
const SIZED_FORM_SHAPES: Record<"email" | "url", readonly RegExp[]> = {
  email: [/^[a-z]+@[a-z]+\.[a-z]{1,3}$/],
  url: [/^[a-z]{1,4}:\/\/[a-z]$/, /^https:\/\/[a-z]+$/, /^https:\/\/[a-z]+\.example\.com\/[a-z]*$/],
};

function formShapes(desc: TextDesc): readonly RegExp[] {
  if (desc.form === undefined) return [];
  const sized = desc.minLen !== undefined || desc.maxLen !== undefined;
  return sized && desc.form !== "uuid" ? SIZED_FORM_SHAPES[desc.form] : FORM_SHAPES[desc.form];
}

// `one-of` names the whole domain, whatever the base type is, so it is answered ahead of the type it refines.
function choicesOf(desc: GenDesc): (number | string)[] | undefined {
  return "oneOf" in desc && desc.oneOf && desc.oneOf.length > 0 ? desc.oneOf : undefined;
}

type TextDesc = Extract<GenDesc, { t: "Text" }>;
type ScalarDesc = Extract<GenDesc, { t: "Int" | "Float" | "Text" }>;

/**
 * Whether `v` is in the domain `desc` declares, read from the fields generation builds to. The
 * spans an unbounded type is sampled from are not part of the domain.
 */
function admits(desc: ScalarDesc, v: unknown): boolean {
  if (desc.t === "Text") {
    return (
      typeof v === "string" &&
      v.length >= (desc.minLen ?? 0) &&
      v.length <= (desc.maxLen ?? Number.POSITIVE_INFINITY) &&
      (desc.form === undefined || formShapes(desc).some((shape) => shape.test(v)))
    );
  }
  return (
    typeof v === "number" &&
    (desc.t === "Float" || Number.isInteger(v)) &&
    v >= (desc.min ?? Number.NEGATIVE_INFINITY) &&
    v <= (desc.max ?? Number.POSITIVE_INFINITY)
  );
}

/**
 * `v` with one of its words (a run of letters) cut to half its length, then with one cut by its
 * last letter. A form shortens a word this way and keeps its literal parts: halving first takes a
 * long word down in a few rounds, and there is one candidate per word rather than per character.
 */
function shortenedWords(v: string): string[] {
  const words = [...v.matchAll(/[a-z]+/g)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
  const cut = (keep: (len: number) => number) =>
    words.map(({ start, end }) => v.slice(0, start + keep(end - start)) + v.slice(end));
  return [...cut((len) => Math.floor(len / 2)), ...cut((len) => len - 1)];
}

/**
 * How many steps into a recursive type generation takes freely. Past it every choice takes the way
 * that ends soonest (a `base` choice, `None`, an empty collection), so the value ends.
 */
const GEN_DEPTH = 4;

/**
 * The most members a collection is generated with, halved at each step into a recursive type: a
 * type that recurses through two collections at once would otherwise grow by their product at
 * every step.
 */
const genSize = (depth: number): number => (depth >= GEN_DEPTH ? 0 : Math.floor(10 / 2 ** depth));

/** The recursive types entered on the way to a descriptor, by name, and how many steps deep. */
type GenScope = { types: ReadonlyMap<string, GenDesc>; depth: number };

const GEN_TOP: GenScope = { types: new Map(), depth: 0 };

export function genValue(desc: GenDesc, rng: () => number, scope: GenScope = GEN_TOP): unknown {
  const choices = choicesOf(desc);
  if (choices) return choices[Math.floor(rng() * choices.length)];
  const gen = (d: GenDesc): unknown => genValue(d, rng, scope);
  const ending = scope.depth >= GEN_DEPTH;
  const size = (): number => {
    const most = genSize(scope.depth);
    return most === 0 ? 0 : Math.floor(rng() * (most + 1));
  };
  switch (desc.t) {
    case "Int": {
      const lo = desc.min ?? -1000;
      const hi = desc.max ?? 1000;
      return lo + Math.floor(rng() * (hi - lo + 1));
    }
    case "Float": {
      const lo = desc.min ?? -1000;
      const hi = desc.max ?? 1000;
      return lo + rng() * (hi - lo);
    }
    case "Text": {
      if (desc.form) return genForm(desc.form, rng, desc.minLen, desc.maxLen);
      const minLen = desc.minLen ?? 0;
      const maxLen = desc.maxLen ?? minLen + GEN_TEXT_SPAN;
      const len = minLen + Math.floor(rng() * (maxLen - minLen + 1));
      let s = "";
      for (let i = 0; i < len; i++) s += _GEN_ASCII[Math.floor(rng() * _GEN_ASCII.length)];
      return s;
    }
    case "Bytes": {
      const bytes = new Uint8Array(Math.floor(rng() * (GEN_BYTES_MAX + 1)));
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(rng() * 256);
      return bytes;
    }
    case "Bool":
      return rng() < 0.5;
    case "Unit":
      return null;
    case "List": {
      const n = size();
      const a: unknown[] = [];
      for (let i = 0; i < n; i++) a.push(gen(desc.elem));
      return a;
    }
    // Keyed the way `add` / `insert` key a member, so a lookup in the program under test finds it.
    case "Set": {
      const n = size();
      const o: Record<string, true> = {};
      for (let i = 0; i < n; i++) putOwn(o, entryKey(gen(desc.elem)), true);
      return o;
    }
    case "Map": {
      const n = size();
      const o: Record<string, unknown> = {};
      for (let i = 0; i < n; i++) putOwn(o, entryKey(gen(desc.key)), gen(desc.val));
      return o;
    }
    case "Option":
      return ending || rng() < 0.5 ? { _tag: "None" } : { _tag: "Some", _0: gen(desc.inner) };
    case "Result": {
      const tag =
        ending && desc.base
          ? desc.base[Math.floor(rng() * desc.base.length)]
          : rng() < 0.5
            ? "Ok"
            : "Err";
      return tag === "Ok" ? { _tag: "Ok", _0: gen(desc.ok) } : { _tag: "Err", _0: gen(desc.err) };
    }
    case "Record": {
      const o: Record<string, unknown> = {};
      for (const f of desc.fields) putOwn(o, f.name, gen(f.desc));
      return o;
    }
    case "Tuple":
      return desc.items.map(gen);
    case "Union": {
      const choices = ending && desc.base ? desc.base.map((i) => desc.variants[i]) : desc.variants;
      const v = choices[Math.floor(rng() * choices.length)];
      if (!v) throw new Error("no generator for a union with no variant to take");
      const node: Record<string, unknown> = { _tag: v.name };
      v.payloads.forEach((p, i) => {
        node[`_${i}`] = gen(p);
      });
      return node;
    }
    case "Fix":
      return genValue(desc.body, rng, {
        types: new Map(scope.types).set(desc.name, desc.body),
        depth: scope.depth,
      });
    case "Rec": {
      const body = scope.types.get(desc.name);
      if (!body) {
        throw new Error(
          `no generator for "${desc.name}": no recursive type of that name encloses it`,
        );
      }
      return genValue(body, rng, { types: scope.types, depth: scope.depth + 1 });
    }
    default:
      throw new Error(`no generator for the descriptor ${reportText(desc)}`);
  }
}

/**
 * Values "simpler" than `v` that are still values of `desc`, simplest first. A candidate outside
 * the type would be one the generator never produces, which a slot may refuse, so the
 * counterexample reported would be one no generated trial was run on.
 */
function shrinkCandidates(
  v: unknown,
  desc: GenDesc,
  types: ReadonlyMap<string, GenDesc>,
): unknown[] {
  const choices = choicesOf(desc);
  if (choices) {
    const at = choices.indexOf(v as number | string);
    return at > 0 ? choices.slice(0, at) : [];
  }
  switch (desc.t) {
    case "Int":
    case "Float": {
      if (typeof v !== "number") return [];
      const target = Math.min(
        Math.max(0, desc.min ?? Number.NEGATIVE_INFINITY),
        desc.max ?? Number.POSITIVE_INFINITY,
      );
      if (v === target) return [];
      const half = target + Math.trunc((v - target) / 2);
      return (half === target ? [target] : [target, half]).filter((c) => admits(desc, c));
    }
    case "Text": {
      if (typeof v !== "string") return [];
      const out = new Set([
        v.slice(0, desc.minLen ?? 0),
        v.slice(0, Math.max(desc.minLen ?? 0, Math.floor(v.length / 2))),
      ]);
      if (desc.form) for (const c of shortenedWords(v)) out.add(c);
      out.delete(v);
      // A form keeps the one of its shapes it was generated in.
      const shape = formShapes(desc).find((s) => s.test(v));
      return [...out].filter((c) => admits(desc, c) && (shape === undefined || shape.test(c)));
    }
    // Halving takes a long value down in a few rounds; dropping the last byte then stops it only at
    // a failing prefix that passes without its last byte, which halving alone can step over.
    case "Bytes": {
      if (!(v instanceof Uint8Array) || v.length === 0) return [];
      const lengths = new Set([0, Math.floor(v.length / 2), v.length - 1]);
      return [...lengths].map((n) => v.slice(0, n));
    }
    case "List":
      if (!Array.isArray(v) || v.length === 0) return [];
      return [[], ...v.map((_, i) => [...v.slice(0, i), ...v.slice(i + 1)])];
    case "Set":
    case "Map": {
      if (!v || typeof v !== "object") return [];
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o);
      if (keys.length === 0) return [];
      return [
        {},
        ...keys.map((k) => {
          const cp = { ...o };
          delete cp[k];
          return cp;
        }),
      ];
    }
    case "Option":
      return (v as { _tag?: unknown } | null)?._tag === "Some" ? [{ _tag: "None" }] : [];
    case "Record": {
      if (!v || typeof v !== "object") return [];
      const o = v as Record<string, unknown>;
      return desc.fields.flatMap((f) =>
        shrinkCandidates(o[f.name], f.desc, types).map((c) => ({ ...o, [f.name]: c })),
      );
    }
    case "Tuple":
      if (!Array.isArray(v)) return [];
      return desc.items.flatMap((d, i) =>
        shrinkCandidates(v[i], d, types).map((c) => v.map((x, j) => (j === i ? c : x))),
      );
    case "Fix":
      return shrinkCandidates(v, desc.body, new Map(types).set(desc.name, desc.body));
    case "Rec": {
      const body = types.get(desc.name);
      return body ? shrinkCandidates(v, body, types) : [];
    }
    default:
      return [];
  }
}

/** Greedily minimize a failing binding set, holding each var's failure. */
export function shrinkCounterexample(
  vars: Record<string, GenDesc>,
  fails: (b: Record<string, unknown>) => boolean,
  binds: Record<string, unknown>,
): Record<string, unknown> {
  let cur = { ...binds };
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 1000) {
    improved = false;
    for (const k of Object.keys(vars)) {
      for (const cand of shrinkCandidates(cur[k], vars[k] as GenDesc, new Map())) {
        const next = { ...cur, [k]: cand };
        if (fails(next)) {
          cur = next;
          improved = true;
          break;
        }
      }
    }
  }
  return cur;
}
