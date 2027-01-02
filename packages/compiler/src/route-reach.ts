// Whether a path a program writes can come to one of its routes, decided before it runs. A pattern
// matches as the runtime's router matches it (packages/runtime/src/router.ts), so a change to one
// belongs in the other.

import { BASE_ORIGIN, leavesOrigin, resolveTarget } from "@kumikijs/runtime/route-target";
import { nearestName } from "@kumikijs/runtime/text-distance";

/** A path as far as it is written. */
export type WrittenPath = {
  readonly text: string;
  /** Whether a value the program computes follows `text`, in its last segment or after it. */
  readonly open: boolean;
};

/** The segments of a path as the URL parser writes them, `null` where a value fills one. */
type Segments = readonly (string | null)[];

const NOT_FOUND = "/404";

const FILLED = /%7B[^/]+%7D/i;

/** `text`'s own segments, and what it has of one that goes on. Null where it names no path of the app. */
function segmentsOf({ text, open }: WrittenPath): { whole: Segments; begun: string | null } | null {
  if (!text.startsWith("/") || leavesOrigin(text)) return null;
  const path = text.replace(/[?#].*$/s, "");
  const goesOn = open && path === text;
  const pathname = new URL(path, BASE_ORIGIN).pathname;
  const written = pathname.split("/").slice(1);
  const begun = goesOn ? (written.pop() ?? "") : null;
  const whole = written.filter(Boolean).map((seg) => (FILLED.test(seg) ? null : seg));
  return { whole, begun: begun !== null && FILLED.test(begun) ? "" : begun };
}

const patternSegments = (pattern: string): string[] => pattern.split("/").filter(Boolean);

/** A static segment as the URL parser writes it, which the path is compared with too. */
const encoded = (seg: string): string => new URL(`/${seg}`, BASE_ORIGIN).pathname.slice(1);

/** Whether `pattern` matches some path written this way. */
function canMatch(pattern: string, whole: Segments, begun: string | null): boolean {
  const pat = patternSegments(pattern);
  for (const [i, p] of pat.entries()) {
    if (p === "*") return true;
    const seg = whole[i];
    // The text that goes on may be the rest of any pattern.
    if (seg === undefined) {
      return begun !== null && (p.startsWith(":") || encoded(p).startsWith(begun));
    }
    if (seg !== null && !p.startsWith(":") && p !== seg && encoded(p) !== seg) return false;
  }
  // What a program adds to `/` may be a query or a hash; what it adds to `/posts/` is a segment.
  return whole.length === pat.length && (begun === null || (begun === "" && pat.length === 0));
}

const textOf = (whole: Segments, begun: string | null): string[] => [
  ...whole.map((seg) => seg ?? "{}"),
  ...(begun === null ? [] : [begun]),
];

/** `pattern` with what the path has at each place the pattern leaves open, to compare the two as text. */
function spelledAs(pattern: string, whole: Segments, begun: string | null): string {
  const written = textOf(whole, begun);
  const pat = patternSegments(pattern);
  const star = pat.indexOf("*");
  const fixed = star === -1 ? pat : pat.slice(0, star);
  const filled = fixed.map((p, i) => (p.startsWith(":") ? (written[i] ?? p) : encoded(p)));
  const all = star === -1 ? filled : [...filled, ...written.slice(star)];
  return `/${(begun === null ? all : all.slice(0, written.length)).join("/")}`;
}

export type Unreached = { readonly nearest: string | null };

/**
 * Null where one of `patterns` may match `path`, where `path` is not one of the app's, such as a URL
 * with a scheme or a target relative to the page, and where it is `/404`, the page of a path no
 * pattern matches.
 */
export function unreached(path: WrittenPath, patterns: readonly string[]): Unreached | null {
  const segments = segmentsOf(path);
  if (segments === null || (path.text === NOT_FOUND && !path.open)) return null;
  const { whole, begun } = segments;
  const matched = patterns.filter((p) => p !== NOT_FOUND);
  if (matched.some((p) => canMatch(p, whole, begun))) return null;
  const spelled = new Map<string, string>();
  for (const p of matched) {
    // Any short path is a few letters from `/`, which nobody means by one.
    if (p === "/") continue;
    const text = spelledAs(p, whole, begun);
    if (!spelled.has(text)) spelled.set(text, p);
  }
  const nearest = nearestName(`/${textOf(whole, begun).join("/")}`, spelled.keys());
  return { nearest: spelled.get(nearest ?? "") ?? null };
}

/** A redirect's target as a path, resolved against the path it redirects from. */
export function redirectPath(target: string, from: string): WrittenPath {
  const resolved = resolveTarget(target, from);
  const segments = resolved.split("/").map((seg) => (seg.startsWith(":") ? `{${seg}}` : seg));
  const star = segments.indexOf("*");
  if (star === -1) return { text: segments.join("/"), open: false };
  return { text: `${segments.slice(0, star).join("/")}/`, open: true };
}
