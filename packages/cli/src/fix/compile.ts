import type { KumikiError, Pos, RegisteredCapabilities } from "@kumikijs/compiler";
import {
  BUILTIN_EFFECT_CAPS,
  calleeCandidates,
  check,
  collectTimerNames,
  constructorTags,
  lex,
  nearestNames,
  parse,
  parseFailure,
  placeOf,
  qualifierCandidates,
  severityOf,
  typeCandidates,
  variantTagsOf,
} from "@kumikijs/compiler";
import { readProgram } from "@kumikijs/compiler/node";
import { touchedLockViolation } from "../mutate/commit.ts";
import { listDefs, load, loadSource, rewriteHome, type Store } from "../store.ts";
import { messageOf } from "../text.ts";
import { withWriteLock } from "../write-lock.ts";
import { writeProgram } from "../write-program.ts";
import {
  type AutoPatch,
  type CompilePatch,
  debugSkip,
  type PatchAnchor,
  type SkipReason,
} from "./patch.ts";
import {
  append404Route,
  appendAppCap,
  identifierAt,
  removeContentArg,
  replaceAt,
  replaceOnLine,
} from "./text-edit.ts";

/** A planned repair without the diagnostic it answers, or the reason there is none. */
type Planned = Omit<AutoPatch, "code" | "message"> | Declined;

/** A reason there is no repair, and for a tie the names it would have had to choose between. */
type Declined = { reason: string; candidates?: string[] };

type Planner = (err: KumikiError, store: Store) => Planned;

function nameAnchor(store: Store, pos: Pos, missing: string): PatchAnchor {
  const line = store.lines[pos.line - 1];
  const at = pos.col - 1;
  return line !== undefined && line.slice(at, at + missing.length) === missing
    ? { kind: "span", pos }
    : { kind: "line", pos };
}

/**
 * Whether `pos` is at a `$` name, which only a binder in scope supplies, never a top-level
 * definition.
 */
function atPositional(store: Store, pos: Pos): boolean {
  return store.lines[pos.line - 1]?.[pos.col - 1] === "$";
}

/** Apply a name-suggest repair the way its anchor says it writes. */
function applyNameFix(anchor: PatchAnchor, missing: string, suggested: string) {
  return (text: string): string =>
    anchor.kind === "span"
      ? replaceAt(text, anchor.pos, missing, suggested)
      : anchor.kind === "line"
        ? replaceOnLine(text, anchor.pos, missing, suggested)
        : text;
}

function namesIn(store: Store, ...layers: string[]): string[] {
  return listDefs(store)
    .filter((e) => layers.length === 0 || layers.includes(e.layer))
    .map((e) => e.name);
}

type NameRepair = {
  /** Prefix of every skip reason this repair reports, except a tie's shared `close-names-tied`. */
  prefix: string;
  /** How many quoted names the message must carry; the misspelled one is the first unless `pick` says otherwise. */
  quoted: 1 | 2;
  /** The names the misspelling may be close to; null when there are none to pick from. */
  pool: (store: Store, quoted: readonly string[]) => Iterable<string> | null;
  /** The program's own names in a pool that holds built-in ones too, which outrank them at a tie. */
  declared?: (store: Store) => Iterable<string>;
  emptyPool?: string;
  noSuggestion: string;
  /** Write at the name when it sits at the diagnostic's position, else on its line. */
  anchored: boolean;
  pick?: (quoted: readonly string[]) => string;
};

/** The names a diagnostic's message quotes, in order. */
const quotedNames = (message: string): string[] =>
  Array.from(message.matchAll(/"([^"]+)"/g), (m) => m[1]!);

function nameRepair(r: NameRepair): Planner {
  return (err, store) => {
    const quoted = quotedNames(err.message);
    if (quoted.length < r.quoted) return { reason: `${r.prefix}quoted-name-extract-failed` };
    const missing = r.pick?.(quoted) ?? quoted[0]!;
    const pool = r.pool(store, quoted);
    if (pool === null) return { reason: `${r.prefix}${r.emptyPool}` };
    const near = nearestNames(missing, pool, r.declared?.(store));
    // Writing the first of a tie would let the order of the program's definitions pick the name.
    if (near.length > 1) return { reason: "close-names-tied", candidates: near };
    const suggested = near[0];
    if (suggested === undefined) return { reason: `${r.prefix}${r.noSuggestion}` };
    const anchor: PatchAnchor = r.anchored
      ? nameAnchor(store, err.pos, missing)
      : { kind: "span", pos: err.pos };
    return {
      description: `replace "${missing}" with "${suggested}" at ${placeOf(err.pos)}`,
      apply: applyNameFix(anchor, missing, suggested),
      anchor,
    };
  };
}

const anyDefinition = nameRepair({
  prefix: "",
  quoted: 1,
  pool: (store) => namesIn(store),
  noSuggestion: "no-close-name-suggestion",
  anchored: true,
});

/** The message names the field first, then the reducer the field misspells. */
const reducerInField = nameRepair({
  prefix: "",
  quoted: 2,
  pick: (quoted) => quoted[1]!,
  pool: (store) => namesIn(store, "reducer"),
  noSuggestion: "no-close-name-suggestion",
  anchored: true,
});

const undefinedName: Planner = (err, store) =>
  (err.message.includes('" refers to undefined reducer "') ? reducerInField : anyDefinition)(
    err,
    store,
  );

function variantTag(prefix: string, anchored: boolean): Planner {
  return nameRepair({
    prefix,
    quoted: 2,
    pool: (store, quoted) => {
      const tags = variantTagsOf(quoted[1]!, store.program);
      return tags && tags.length > 0 ? tags : null;
    },
    emptyPool: "unresolved-variant-type",
    noSuggestion: "no-close-tag",
    anchored,
  });
}

/**
 * A read outside the nested scope that declares the name, after it ended or before it begins, is
 * out of scope, not misspelled: a renamed read can type-check, and the regression gate then counts
 * it as resolved.
 */
function outOfScopeReason(err: KumikiError): Declined | undefined {
  if (err.endedScope !== undefined) return { reason: "e0103-read-after-scope-ended" };
  if (err.laterScope !== undefined) return { reason: "e0103-read-before-scope-begins" };
  return undefined;
}

/**
 * A `$` name renamed to the nearest top-level definition can type-check, and is never what a binder
 * in scope supplied. An assignment's position is at its target's last member, not at the `$`, so
 * the name the message reports is checked too.
 */
function positionalReason(err: KumikiError, store: Store): Declined | undefined {
  const named = /"([^"]+)"/.exec(err.message)?.[1];
  if (!named?.startsWith("$") && !atPositional(store, err.pos)) return undefined;
  return {
    reason: err.kind === "undef-slot" ? "e0103-positional-not-a-slot" : "e0103-positional-unbound",
  };
}

const closeTag = nameRepair({
  prefix: "e0116-",
  quoted: 1,
  pool: (store) => constructorTags(store.program),
  noSuggestion: "no-close-variant",
  anchored: false,
});

// No tag fits a type that is no union, so a tag written there is an E0201 again; and a definition's
// name is spelled right, so a tag close to it names something else.
const undefinedVariant: Planner = (err, store) => {
  if (err.untaggedType !== undefined) return { reason: "e0116-tag-in-untagged-type" };
  const written = quotedNames(err.message)[0];
  return written !== undefined && namesIn(store).includes(written)
    ? { reason: "e0116-names-a-definition" }
    : closeTag(err, store);
};

// Each kind is repaired from the namespace its diagnostic suggests from: a slot
// or tile proposed for a callee is E0116 again at the same position.
const UNDEFINED_NAME: ReadonlyMap<string, Planner> = new Map([
  ["undef-variant", undefinedVariant],
  [
    "undef-qualifier",
    nameRepair({
      prefix: "e0116-",
      quoted: 1,
      pool: (store) => qualifierCandidates(store.program),
      noSuggestion: "no-close-qualifier",
      anchored: false,
    }),
  ],
]);

// The undefined tile is the last name E0105 quotes: a route's message quotes its path first, and an
// error-boundary's or a sub-route's the tile that declares it.
const undefinedTileName = (quoted: readonly string[]): string => quoted[quoted.length - 1]!;

// A name E0105 reports names no value either, so a slot, `fn` or reducer written in its place is
// E0128, and so is a builtin's bare name in a container: only the program's own tiles repair it.
const closeTile = nameRepair({
  prefix: "",
  quoted: 1,
  pick: undefinedTileName,
  pool: (store) => namesIn(store, "tile"),
  noSuggestion: "no-close-name-suggestion",
  anchored: true,
});

// A tag named where a tile is named alone — the target of a route, a sub-route, an error-boundary,
// a tile-test or a test event — is a name the program already has, so a tile of a close name there
// names something else.
const undefinedTile: Planner = (err, store) => {
  const quoted = quotedNames(err.message);
  return quoted.length > 0 && constructorTags(store.program).includes(undefinedTileName(quoted))
    ? { reason: "e0105-variant-tag-is-a-value" }
    : closeTile(err, store);
};

const undefinedCallee = nameRepair({
  prefix: "e0116-",
  quoted: 1,
  pool: (store, quoted) => calleeCandidates(namesIn(store, "fn"), quoted[0]!),
  declared: (store) => namesIn(store, "fn"),
  noSuggestion: "no-close-callee",
  anchored: false,
});

const PLANNERS: ReadonlyMap<string, Planner> = new Map<string, Planner>([
  ["E0102", anyDefinition], // undef-reducer
  [
    "E0103", // undef-ref / undef-slot
    (err, store) =>
      outOfScopeReason(err) ?? positionalReason(err, store) ?? undefinedName(err, store),
  ],
  ["E0105", undefinedTile], // undef-tile
  ["E0107", anyDefinition], // undef-motion
  [
    "E0211", // undef-tile-in-selector
    nameRepair({
      prefix: "",
      quoted: 1,
      pick: (quoted) => quoted[quoted.length - 1]!,
      pool: (store) => namesIn(store),
      noSuggestion: "no-close-name-suggestion",
      anchored: true,
    }),
  ],
  [
    "E0106",
    nameRepair({
      prefix: "e0106-",
      quoted: 1,
      pool: (store) => {
        const timers = collectTimerNames(store.program);
        return timers.size > 0 ? timers : null;
      },
      emptyPool: "empty-timer-namespace",
      noSuggestion: "no-close-timer",
      anchored: true,
    }),
  ],
  ["E0116", (err, store) => (UNDEFINED_NAME.get(err.kind) ?? undefinedCallee)(err, store)],
  [
    "E0117",
    nameRepair({
      prefix: "e0117-",
      quoted: 1,
      pool: (store) => typeCandidates(namesIn(store, "type")),
      declared: (store) => namesIn(store, "type"),
      noSuggestion: "no-close-type",
      anchored: false,
    }),
  ],
  [
    "E0104",
    nameRepair({
      prefix: "e0104-",
      quoted: 1,
      pool: (store) => namesIn(store, "effect").concat([...BUILTIN_EFFECT_CAPS.keys()]),
      declared: (store) => namesIn(store, "effect"),
      noSuggestion: "no-close-effect",
      anchored: false,
    }),
  ],
  [
    "E0118",
    nameRepair({
      prefix: "e0118-",
      quoted: 1,
      pool: (store) => namesIn(store, "theme", "slot"),
      noSuggestion: "no-close-theme",
      anchored: false,
    }),
  ],
  ["E0216", variantTag("e0216-", false)],
  ["E0209", variantTag("e0209-", true)],
  [
    "E0301",
    (err, store) => {
      const cap = /requires capability "([^"]+)"/.exec(err.message)?.[1];
      if (cap === undefined) return { reason: "e0301-quoted-name-extract-failed" };
      if (!store.defs.some((e) => e.def.kind === "AppDef")) return { reason: "e0301-no-app-def" };
      if (appendAppCap(store.source, cap) === null) {
        return { reason: "e0301-cap-already-present-or-no-caps-field" };
      }
      return {
        description: `add capability "${cap}" to app.caps`,
        apply: (text) => appendAppCap(text, cap) ?? text,
        anchor: { kind: "region" },
      };
    },
  ],
  [
    "E0001",
    (err, store) => {
      // Adding an entry repairs `missing-404` alone: a redirect at `/404` has to be replaced by the
      // author (an entry beside it would be E0008), and a sub-route at `/404` removed.
      if (err.kind === "404-is-redirect") return { reason: "e0001-404-is-a-redirect" };
      if (err.kind === "404-in-sub-routes") return { reason: "e0001-404-in-sub-routes" };
      if (append404Route(store.source) === null) return { reason: "e0001-no-routes-clause" };
      const defined = store.byQName.has("tile.NotFound");
      return {
        description: defined
          ? `add "/404" -> NotFound to app.routes`
          : `add "/404" -> NotFound to app.routes, and define tile NotFound`,
        apply: (text) => {
          const routed = append404Route(text);
          return routed === null || defined ? (routed ?? text) : withNotFoundTile(routed);
        },
        anchor: { kind: "region" },
      };
    },
  ],
  [
    "E0218",
    (err, store) => {
      // No suffix alone repairs other targets: what an `Option`'s `None` iterates is the author's call.
      if (!err.accessor) return { reason: "e0218-no-accessor" };
      const remedy = `.${err.accessor}`;
      const name = identifierAt(store, err.pos);
      if (!name) return { reason: "e0218-target-not-a-plain-name" };
      return {
        description: `append "${remedy}" to "${name}" at ${placeOf(err.pos)}`,
        apply: (text) => replaceAt(text, err.pos, name, `${name}${remedy}`),
        anchor: { kind: "span", pos: err.pos },
      };
    },
  ],
  [
    "E0119",
    (err) => ({
      description: `read the "route" slot instead of "$route" at ${placeOf(err.pos)}`,
      apply: (text) => replaceAt(text, err.pos, "$route", "route"),
      anchor: { kind: "span", pos: err.pos },
    }),
  ],
  [
    "E0129",
    (err) => {
      if (err.unrendered === "text-prop") {
        return {
          description: `make the text= value the positional content at ${placeOf(err.pos)}`,
          apply: (text) => replaceAt(text, err.pos, "text=", ""),
          anchor: { kind: "span", pos: err.pos },
        };
      }
      if (err.unrendered === "text-shadowed") {
        return {
          description: `remove the text= argument the positional one shadows at ${placeOf(err.pos)}`,
          apply: (text) => removeContentArg(text, err.pos, "text="),
          anchor: { kind: "span", pos: err.pos },
        };
      }
      if (err.unrendered === "text-bound" || err.unrendered === "positional-bound") {
        const written = err.unrendered === "text-bound" ? "text=" : "positional";
        return {
          description: `remove the ${written} argument bind= replaces at ${placeOf(err.pos)}`,
          apply: (text) => removeContentArg(text, err.pos, written),
          anchor: { kind: "span", pos: err.pos },
        };
      }
      // A block entry names no shape: `kumiki fix` leaves the block as written.
      if (err.unrendered === undefined) return { reason: "e0129-block-entry-not-rewritten" };
      return { reason: "e0129-dropped-argument-has-no-single-repair" };
    },
  ],
  ["E0124", () => ({ reason: "e0124-type-arguments-unknown" })],
  [
    "E0714",
    (err, store) => {
      const section = err.nearestSection;
      const written = identifierAt(store, err.pos);
      if (section === undefined || written === null) return { reason: "e0714-no-single-section" };
      return {
        description: `replace "${written}" with "${section}" at ${placeOf(err.pos)}`,
        apply: (text) => replaceAt(text, err.pos, written, section),
        anchor: { kind: "span", pos: err.pos },
      };
    },
  ],
]);

/** `text`, a whole program, with a `NotFound` tile at the start of the file its app is in. */
function withNotFoundTile(text: string): string {
  const store = loadSource(text);
  const [app] = listDefs(store, "app");
  if (app === undefined) return text;
  return rewriteHome(store, app, (home) => `\ntile NotFound = page(heading("404"))\n${home.text}`);
}

export function planFixesExplained(
  store: Store,
  errors: KumikiError[],
): { patches: CompilePatch[]; skipped: SkipReason[] } {
  const patches: CompilePatch[] = [];
  const skipped: SkipReason[] = [];
  for (const err of errors) {
    const planned = PLANNERS.get(err.code)?.(err, store) ?? { reason: "no-repair-branch" };
    if ("reason" in planned) {
      const { reason, candidates } = planned;
      skipped.push({
        code: err.code,
        reason,
        message: err.message,
        diagnostic: err,
        ...(candidates === undefined ? {} : { candidates }),
      });
      const tied = candidates === undefined ? "" : ` (${candidates.join(", ")})`;
      debugSkip(`planFixes:${err.code}`, reason, `${err.message}${tied}`);
    } else {
      patches.push({ code: err.code, message: err.message, diagnostic: err, ...planned });
    }
  }
  return { patches, skipped };
}

export function planFixes(store: Store, errors: KumikiError[]): AutoPatch[] {
  return planFixesExplained(store, errors).patches;
}

const ANCHOR_TIER: Record<PatchAnchor["kind"], number> = { span: 0, line: 1, region: 2 };

/**
 * Exact spans first, bottom-up so earlier offsets stay valid; then line and region patches. The
 * sort is stable, so two patches it does not tell apart (two in the `line` tier, two in the
 * `region` tier, or two spans at one position) keep the plan's order. A `region` patch must not
 * depend on that order; see `PatchAnchor`.
 */
function applicationOrder<P extends AutoPatch>(patches: P[]): P[] {
  return [...patches].sort((a, b) => {
    const tier = ANCHOR_TIER[a.anchor.kind] - ANCHOR_TIER[b.anchor.kind];
    if (tier !== 0) return tier;
    if (a.anchor.kind !== "span" || b.anchor.kind !== "span") return 0;
    return b.anchor.pos.line - a.anchor.pos.line || b.anchor.pos.col - a.anchor.pos.col;
  });
}

export function repairable(diagnostics: KumikiError[]): KumikiError[] {
  return diagnostics.filter((d) => severityOf(d) === "error");
}

export function advisory(diagnostics: KumikiError[]): KumikiError[] {
  return diagnostics.filter((d) => severityOf(d) === "warning");
}

export type FixPlan = {
  /** Typecheck errors on `path`, warnings excluded. Empty when the file is clean. */
  errors: KumikiError[];
  /** What the checker says only once another error is repaired, and so is not the repair's doing. */
  followOns: KumikiError[];
  warnings: KumikiError[];
  /** Repairable subset, filtered by `onlyCode` when the caller passed it. */
  patches: CompilePatch[];
  skipped: SkipReason[];
};

export function planFix(
  path: string,
  onlyCode: string | undefined,
  capabilities: RegisteredCapabilities = [],
): FixPlan {
  const store = load(path);
  const diagnostics = check(store.program, { capabilities, followOns: true });
  const followOns = diagnostics.filter((d) => d.followsFrom !== undefined);
  const errors = repairable(diagnostics).filter((d) => d.followsFrom === undefined);
  const warnings = advisory(diagnostics);
  if (errors.length === 0) return { errors, followOns, warnings, patches: [], skipped: [] };
  const { patches: all, skipped } = planFixesExplained(store, errors);
  const patches = onlyCode ? all.filter((p) => p.code === onlyCode) : all;
  return { errors, followOns, warnings, patches, skipped };
}

export type FixApplyResult = {
  /** Number of patches actually applied. `0` when the file was already clean or nothing was auto-fixable. */
  applied: number;
  /** Those patches. */
  written: CompilePatch[];
  approved: number;
  /** Source before writing. Equal to `after` when `applied === 0`. */
  before: string;
  /** Source after writing (already on disk). */
  after: string;
  remaining: KumikiError[];
  warnings: KumikiError[];
  parseError?: string;
  regressionBlocked?: boolean;
  blocked?:
    | { reason: "introduced"; introduced: KumikiError[] }
    | { reason: "resolved-none" }
    | { reason: "parse-error"; message: string }
    | { reason: "locked"; message: string };
  writeError?: string;
  skipped: SkipReason[];
};

function nothingWritten(
  plan: FixPlan,
  before: string,
  approved = 0,
): Omit<FixApplyResult, "remaining"> & { applied: 0 } {
  return {
    applied: 0,
    written: [],
    approved,
    before,
    after: before,
    warnings: plan.warnings,
    skipped: plan.skipped,
  };
}

export function applyFixPlan(
  path: string,
  onlyCode: string | undefined,
  capabilities: RegisteredCapabilities = [],
): FixApplyResult {
  const plan = planFix(path, onlyCode, capabilities);
  const before = readProgram(path);
  if (plan.patches.length === 0) {
    return { ...nothingWritten(plan, before), remaining: plan.errors };
  }
  const planned = compose(before, plan.patches);
  if (planned.written.length === 0) {
    return { ...nothingWritten(plan, before), remaining: plan.errors };
  }
  // Before the gate: a repair the lock refuses is refused whatever the gate would say, unchecked.
  const locked = touchedLockViolation(path, before, planned.after);
  if (locked !== undefined) {
    return {
      ...nothingWritten(plan, before),
      remaining: plan.errors,
      blocked: { reason: "locked", message: locked },
    };
  }
  const full = gateComposed(plan.errors, planned.after, capabilities, plan.followOns);
  const { gate, after, written, setAside } = (full.blocked?.reason === "introduced"
    ? withoutExposingRenames(plan, before, capabilities)
    : undefined) ?? { gate: full, ...planned, setAside: [] };
  const applied = written.length;
  if (gate.blocked !== undefined) {
    return {
      ...nothingWritten(plan, before),
      remaining: gate.remaining,
      regressionBlocked: true,
      blocked: gate.blocked,
      ...(gate.blocked.reason === "parse-error" ? { parseError: gate.blocked.message } : {}),
    };
  }
  const refused = writeFix(path, before, after);
  if (refused !== undefined) {
    return { ...nothingWritten(plan, before, applied), remaining: plan.errors, ...refused };
  }
  return {
    applied,
    written,
    approved: applied,
    before,
    after,
    remaining: gate.remaining,
    warnings: gate.warnings,
    skipped: [...plan.skipped, ...setAside],
  };
}

/** `before` with `patches` applied, and those of them that changed it. */
function compose(
  before: string,
  patches: CompilePatch[],
): { after: string; written: CompilePatch[] } {
  let after = before;
  const written: CompilePatch[] = [];
  for (const p of applicationOrder(patches)) {
    const next = p.apply(after);
    if (next !== after) written.push(p);
    after = next;
  }
  return { after, written };
}

/**
 * The checker reads nothing inside a test section it does not know, so a rename to one it does can
 * be what shows it an error there. Leaves out each rename that does, so that the rest of the plan is
 * written; absent when nothing can be.
 */
function withoutExposingRenames(
  plan: FixPlan,
  before: string,
  capabilities: RegisteredCapabilities,
) {
  const attempt = (patches: CompilePatch[]) => {
    const composed = compose(before, patches);
    return {
      ...composed,
      gate: gateComposed(plan.errors, composed.after, capabilities, plan.followOns),
    };
  };
  const kept = plan.patches.filter((p) => p.code !== "E0714");
  const setAside: SkipReason[] = [];
  for (const rename of plan.patches.filter((p) => p.code === "E0714")) {
    if (attempt([...kept, rename]).gate.blocked === undefined) {
      kept.push(rename);
    } else {
      const { code, message, diagnostic } = rename;
      setAside.push({ code, reason: "e0714-section-has-errors", message, diagnostic });
    }
  }
  if (setAside.length === 0) return undefined;
  const rest = attempt(kept);
  return rest.gate.blocked === undefined ? { ...rest, setAside } : undefined;
}

/** Why a write `fix` made did not land; each member is the field it becomes on the result. */
type WriteRefusal =
  | { blocked: Extract<NonNullable<FixApplyResult["blocked"]>, { reason: "locked" }> }
  | { writeError: string };

/**
 * The one place `fix` writes a source. Under the write lock, as the mutators write, so the file
 * and the ownership lock are read as they are now, not as they were when the repair was planned
 * on `before`: a file another writer changed since is left as it is, and every repair is held to
 * the lock.
 */
export function writeFix(path: string, before: string, after: string): WriteRefusal | undefined {
  try {
    return withWriteLock(path, (): WriteRefusal | undefined => {
      if (readProgram(path) !== before) {
        return {
          writeError: `${path} changed since the repair was planned; nothing was written. Run fix again.`,
        };
      }
      const locked = touchedLockViolation(path, before, after);
      if (locked !== undefined) return { blocked: { reason: "locked", message: locked } };
      writeProgram(path, before, after);
      return undefined;
    });
  } catch (e) {
    return { writeError: messageOf(e) };
  }
}

export type GateVerdict =
  | { blocked?: undefined; remaining: KumikiError[]; warnings: KumikiError[] }
  | {
      blocked: Exclude<NonNullable<FixApplyResult["blocked"]>, { reason: "locked" }>;
      remaining: KumikiError[];
    };

/** Accepts the composed patches only if they resolve something and introduce nothing. */
export function gateComposed(
  errors: KumikiError[],
  after: string,
  capabilities: RegisteredCapabilities = [],
  followOns: KumikiError[] = [],
): GateVerdict {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(lex(after));
  } catch (e) {
    const synthetic = parseFailure(e);
    return {
      blocked: { reason: "parse-error", message: synthetic.message },
      remaining: [...errors, synthetic],
    };
  }
  const diagnostics = check(parsed, { capabilities });
  const remaining = repairable(diagnostics);
  const introduced = surplus(remaining, [...errors, ...followOns]);
  if (introduced.length > 0)
    return { blocked: { reason: "introduced", introduced }, remaining: errors };
  if (surplus(errors, remaining).length === 0) {
    return { blocked: { reason: "resolved-none" }, remaining: errors };
  }
  return { remaining, warnings: advisory(diagnostics) };
}

/** A `line:col` a message names, such as where E0103's name is declared later. */
const POSITION_IN_MESSAGE = /\b\d+:\d+\b/g;

/**
 * Who a diagnostic is, wherever it sits: a repair that moves lines or columns moves the positions
 * a message names as well as the diagnostic's own, so neither may make a moved diagnostic new.
 */
function diagnosticKey(e: KumikiError): string {
  return JSON.stringify([e.code, e.kind, e.message.replace(POSITION_IN_MESSAGE, "L:C")]);
}

/** The diagnostics of `a` left over once each one in `b` cancels an equal one. */
function surplus(a: readonly KumikiError[], b: readonly KumikiError[]): KumikiError[] {
  const budget = new Map<string, number>();
  for (const e of b) {
    const k = diagnosticKey(e);
    budget.set(k, (budget.get(k) ?? 0) + 1);
  }
  const extra: KumikiError[] = [];
  for (const e of a) {
    const k = diagnosticKey(e);
    const left = budget.get(k) ?? 0;
    if (left > 0) budget.set(k, left - 1);
    else extra.push(e);
  }
  return extra;
}
