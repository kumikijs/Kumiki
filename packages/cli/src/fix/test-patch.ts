import type { TestDef } from "@kumikijs/compiler";
import { LexError, lex, type Pos, placeOf } from "@kumikijs/compiler";
import type { TestResult } from "@kumikijs/runtime";
import {
  type DefEntry,
  directDeps,
  offsetsIn,
  qnameOf,
  type Store,
  tokenLength,
} from "../store.ts";
import { escapeRegExp } from "../text.ts";
import { type AutoPatch, debugSkip, type PatchOrReason } from "./patch.ts";

type LineRange = [number, number];

/** What the planners look through for a place to edit. */
type Search = {
  source: string;
  result: TestResult;
  /** Where in the result the two values differ. */
  at: string;
  /**
   * Whether an offset is in the definition the test is of; then whether it is in one that refers
   * to, then in one of those refer to, and so on. Nothing else is part of what the test runs.
   */
  levels: readonly ((offset: number) => boolean)[];
};

function decodeKumikiStringBody(raw: string): string | null {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const esc = raw[++i];
    if (esc === "n") out += "\n";
    else if (esc === "t") out += "\t";
    else if (esc === "r") out += "\r";
    else if (esc === '"') out += '"';
    else if (esc === "\\") out += "\\";
    else return null;
  }
  return out;
}

/** `s` as a Kumiki string literal; null for a control character the language cannot escape. */
function kumikiStringLit(s: string): string | null {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\r") out += "\\r";
    else if (code < 0x20) return null;
    else out += ch;
  }
  return `${out}"`;
}

function lineOfOffset(source: string, offset: number): number {
  let line = 1;
  const end = Math.min(offset, source.length);
  for (let i = 0; i < end; i++) if (source[i] === "\n") line++;
  return line;
}

/** The middles of `a` and `b` once their common prefix and suffix are cut off. */
function affixDiff(a: string, b: string): { midA: string; midE: string } {
  let p = 0;
  const minLen = Math.min(a.length, b.length);
  while (p < minLen && a[p] === b[p]) p++;
  let s = 0;
  while (s < minLen - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return { midA: a.slice(p, a.length - s), midE: b.slice(p, b.length - s) };
}

export function testBodyLineRanges(store: Store): LineRange[] {
  return store.defs
    .filter((e) => e.def.kind === "TestDef")
    .map((e): LineRange => [e.range.startLine, e.range.endLine]);
}

function testDefOf(store: Store, testName: string): TestDef | undefined {
  return store.defs.map((e) => e.def).find((d) => d.kind === "TestDef" && d.name === testName) as
    | TestDef
    | undefined;
}

/** The definition a `reducer-test` or a `tile-test` is of. */
function testedBy({ testKind, target }: TestDef): string | undefined {
  if (target === undefined) return undefined;
  if (testKind === "tile-test") return `tile.${target}`;
  return testKind === "reducer-test" ? `reducer.${target}` : undefined;
}

/**
 * The definitions a test runs, as far as the program says: the one it is of, then those that one
 * refers to, then those they refer to. A test of no one definition starts from what it refers to.
 */
function definitionsRunBy(store: Store, test: TestDef): DefEntry[][] {
  const tested = testedBy(test);
  const seen = new Set([`test.${test.name}`]);
  const levels: DefEntry[][] = [];
  let level = tested === undefined ? directDeps(store, `test.${test.name}`) : [tested];
  while (level.length > 0) {
    for (const q of level) seen.add(q);
    levels.push(level.flatMap((q) => store.byQName.get(q) ?? []));
    level = [...new Set(level.flatMap((q) => directDeps(store, q)))].filter((q) => !seen.has(q));
  }
  return levels;
}

function reducersWritingSlot(store: Store, slotName: string): DefEntry[] {
  const assigns = new RegExp(`\\b${escapeRegExp(slotName)}\\s*:=`);
  return store.defs.filter(
    ({ def, range }) =>
      def.kind === "ReducerDef" && assigns.test(store.source.slice(range.start, range.end)),
  );
}

// A tile-test leaf the renderer reads through `show`: a caption, an ARIA value or a `data-*` one. Its text may come
// from a value of any type (`label=n` with an `Int` `n` reads "3"), so the part of a literal that
// spells the same text is no evidence the literal renders it. An `aria-label` must be a Text, and
// is still left alone with the other ARIA values.
const SHOWN_LEAF = /\.(label|legend|caption|(?:aria|data)-[\w-]+)$/;

/** The edits of the source that may make a failing test pass, or why there is none. */
export type TestPatches = { patches: AutoPatch[]; reason: string };

/**
 * Plans the edits that turn a failing test's actual leaf into the expected one, each alone: of the
 * exact literal first, then of a part of a string literal, then of a reducer's arithmetic, and each
 * in the definition the test is of before the ones it uses. Whether one does is for a run to say.
 */
export function planTestPatches(
  source: string,
  r: TestResult,
  excludedLineRanges: LineRange[] = [],
  store?: Store,
): TestPatches {
  const bail = (reason: string): TestPatches => {
    debugSkip("planTestPatch", reason, r.name);
    return { patches: [], reason };
  };
  if (r.error !== undefined) return bail("test-threw");
  // A panic in `expect` leaves no expected value for a source edit to reach.
  if (!r.pass && r.diffAt === "(expect)") return bail("expect-panicked");
  if (r.pass || !r.leaf) return bail("test-passes-or-no-leaf");
  const { expected, actual } = r.leaf;
  if (actual === expected) return bail("leaf-equal-no-diff");
  const at = r.diffAt ?? "(leaf)";
  const test = store && testDefOf(store, r.name);
  if (test?.testKind === "tile-test" && typeof actual !== "string") {
    return bail("tile-leaf-not-text");
  }
  const search = {
    source,
    result: r,
    at,
    levels: levelsOf(source, excludedLineRanges, store, test),
  };
  const plans = [planExactLiteralPatch(search, actual, expected)];
  if (typeof actual === "string" && typeof expected === "string") {
    plans.push(
      test?.testKind === "tile-test" && SHOWN_LEAF.test(at)
        ? { patches: [], reason: "tile-leaf-shown" }
        : planPartialStringPatch(search, actual, expected),
    );
  }
  if (
    store &&
    typeof actual === "number" &&
    typeof expected === "number" &&
    r.diffAt?.startsWith("slots.")
  ) {
    const slotName = r.diffAt.slice("slots.".length);
    plans.push(planArithmeticPatch(search, store, test, slotName, actual, expected));
  }
  const patches = plans.flatMap((p) => p.patches);
  const reason = plans.at(-1)!.reason;
  return patches.length > 0 ? { patches, reason } : bail(reason);
}

/** What the test runs, as the program in `store` has it; all but `excluded` for a source alone. */
function levelsOf(
  source: string,
  excluded: readonly LineRange[],
  store: Store | undefined,
  test: TestDef | undefined,
): Search["levels"] {
  if (store !== undefined && test !== undefined) {
    return definitionsRunBy(store, test).map(
      (level) => (offset) => level.some(({ range }) => offset >= range.start && offset < range.end),
    );
  }
  return [
    (offset) => {
      const line = lineOfOffset(source, offset);
      return !excluded.some(([lo, hi]) => line >= lo && line <= hi);
    },
  ];
}

export function planTestPatchExplained(...args: Parameters<typeof planTestPatches>): PatchOrReason {
  const { patches, reason } = planTestPatches(...args);
  const [patch] = patches;
  return patch === undefined ? { patch: null, reason } : { patch };
}

export function planTestPatch(...args: Parameters<typeof planTestPatches>): AutoPatch | null {
  return planTestPatchExplained(...args).patch;
}

/** The edit that writes `text` over `source` from `start` to `end`, where the token at `pos` starts. */
function spliceAt(
  { result, at }: Search,
  what: string,
  { start, end, pos }: { start: number; end: number; pos: Pos },
  text: string,
): AutoPatch {
  return {
    code: "TEST",
    message: `test "${result.name}" failed at ${at}`,
    description: `${what} at ${placeOf(pos)}`,
    apply: (source) => source.slice(0, start) + text + source.slice(end),
    anchor: { kind: "region" },
  };
}

function leafLit(v: unknown): string | null {
  if (typeof v === "string") return kumikiStringLit(v);
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (typeof v === "boolean") return v ? "true" : "false";
  return null;
}

export function iterStringLiterals(
  source: string,
): Array<{ start: number; end: number; body: string }> {
  const out: Array<{ start: number; end: number; body: string }> = [];
  const re = /"(?:[^"\\]|\\.)*"/g;
  let m: RegExpExecArray | null = re.exec(source);
  while (m !== null) {
    const start = m.index;
    const end = start + m[0].length;
    out.push({ start, end, body: m[0].slice(1, -1) });
    m = re.exec(source);
  }
  return out;
}

/** Where each token of `source` is, by where it starts; `null` when it does not lex. */
function tokensOf(source: string): Map<number, { pos: Pos; end: number }> | null {
  let tokens: ReturnType<typeof lex>;
  try {
    tokens = lex(source);
  } catch (e) {
    if (e instanceof LexError) return null;
    throw e;
  }
  const offsetOf = offsetsIn(source);
  return new Map(
    tokens
      .filter((t) => t.kind !== "eof")
      .map((t) => {
        const start = offsetOf(t.pos);
        return [start, { pos: t.pos, end: start + tokenLength(source, start, t) }];
      }),
  );
}

/** For each level with just one of `hits` in it, that one. */
const soleHits = <H extends { start: number }>({ levels }: Search, hits: readonly H[]): H[] =>
  levels.flatMap((isIn) => {
    const [only, more] = hits.filter((h) => isIn(h.start));
    return only !== undefined && more === undefined ? [only] : [];
  });

function planExactLiteralPatch(search: Search, actual: unknown, expected: unknown): TestPatches {
  const { source } = search;
  const actualLit = leafLit(actual);
  const expectedLit = leafLit(expected);
  if (actualLit === null || expectedLit === null) {
    return { patches: [], reason: "leaf-not-a-kumiki-literal" };
  }
  const tokens = tokensOf(source);
  if (tokens === null) return { patches: [], reason: "source-does-not-lex" };
  const ends = new Set([...tokens.values()].map((t) => t.end));
  const hits: { start: number; end: number; pos: Pos }[] = [];
  for (let at = source.indexOf(actualLit); at !== -1; at = source.indexOf(actualLit, at + 1)) {
    const token = tokens.get(at);
    const end = at + actualLit.length;
    if (token !== undefined && ends.has(end)) hits.push({ start: at, end, pos: token.pos });
  }
  return {
    patches: soleHits(search, hits).map((hit) =>
      spliceAt(search, `replace ${actualLit} with ${expectedLit}`, hit, expectedLit),
    ),
    reason: "no-scoped-literal-hit",
  };
}

function planPartialStringPatch(search: Search, actual: string, expected: string): TestPatches {
  const { midA, midE } = affixDiff(actual, expected);
  const declined = (reason: string): TestPatches => ({ patches: [], reason });
  if (midA.length === 0 || midE.length === 0) return declined("affix-empty-middle");
  const { source, levels } = search;
  const tokens = tokensOf(source);
  const matches = iterStringLiterals(source).flatMap(({ start, end, body }) => {
    const pos = tokens?.get(start)?.pos;
    if (pos === undefined || !levels.some((isIn) => isIn(start))) return [];
    const decoded = decodeKumikiStringBody(body);
    if (decoded === null) {
      const snippet = source.slice(start, Math.min(end, start + 40));
      debugSkip("planPartialStringPatch", "decoder-returned-null", snippet);
    }
    return decoded?.includes(midA) ? [{ start, end, pos, decoded }] : [];
  });
  if (matches.length === 0) return declined("no-string-literal-contains-mida");
  const sole = soleHits(search, matches);
  if (sole.length === 0) return declined("ambiguous-string-literal-match");
  return {
    patches: sole.flatMap((hit) => {
      const { decoded } = hit;
      const from = decoded.indexOf(midA);
      const patched = decoded.slice(0, from) + midE + decoded.slice(from + midA.length);
      const literal = kumikiStringLit(patched);
      const what = `replace "${midA}" with "${midE}" inside "${decoded}"`;
      return literal === null ? [] : [spliceAt(search, what, hit, literal)];
    }),
    reason: "patched-body-unspellable",
  };
}

/** Re-solves `slot := slot op N` in the reducer that writes the slot so it yields `expected`. */
function planArithmeticPatch(
  search: Search,
  store: Store,
  test: TestDef | undefined,
  slotName: string,
  actual: number,
  expected: number,
): TestPatches {
  const declined = (reason: string): TestPatches => ({ patches: [], reason });
  const writers = reducersWritingSlot(store, slotName);
  const tested = test && testedBy(test);
  const reducer = writers.find((e) => qnameOf(e) === tested) ?? writers[0];
  if (reducer === undefined || (writers.length > 1 && qnameOf(reducer) !== tested)) {
    return declined("ambiguous-reducer-set");
  }
  const statement = new RegExp(
    `\\b${escapeRegExp(slotName)}\\s*:=\\s*${escapeRegExp(slotName)}\\s*([+\\-*])\\s*(-?\\d+)\\b`,
  );
  const { start: from, end: to } = reducer.range;
  const found = statement.exec(store.source.slice(from, to));
  if (found === null) return declined("no-additive-multiplicative-shape");
  const start = from + found.index;
  const pos = tokensOf(store.source)?.get(start)?.pos;
  if (pos === undefined) return declined("no-additive-multiplicative-shape");
  const op = found[1] as "+" | "-" | "*";
  const n = Number.parseInt(found[2]!, 10);
  if (!Number.isSafeInteger(n)) return declined("non-safe-integer-operand");
  const solved =
    op === "*" ? solvedFactor(n, actual, expected) : solvedTerm(op, n, actual, expected);
  if ("reason" in solved) return declined(solved.reason);
  const written = `${slotName} := ${slotName} ${solved.op} ${solved.n}`;
  const what = `replace ${slotName} := ${slotName} ${op} ${n} with ${written}`;
  const hit = { start, end: start + found[0].length, pos };
  return { patches: [spliceAt(search, what, hit, written)], reason: "" };
}

type Solved = { op: "+" | "-" | "*"; n: number } | { reason: string };

function solvedTerm(op: "+" | "-", n: number, actual: number, expected: number): Solved {
  const base = actual - (op === "+" ? n : -n);
  const term = expected - base;
  if (term === 0) return { reason: "additive-zero-delta" };
  const solved = { op: term > 0 ? "+" : "-", n: Math.abs(term) } as const;
  return solved.op === op && solved.n === n ? { reason: "additive-noop-solution" } : solved;
}

function solvedFactor(n: number, actual: number, expected: number): Solved {
  if (n === 0 || actual === 0) return { reason: "multiplicative-zero-guard" };
  const base = actual / n;
  if (!Number.isInteger(base)) return { reason: "multiplicative-nonintegral-base" };
  const factor = expected / base;
  return Number.isInteger(factor) && factor !== n
    ? { op: "*", n: factor }
    : { reason: "multiplicative-nonintegral-solution" };
}
