import type { KumikiError, Pos, RegisteredCapabilities } from "@kumikijs/compiler";
import {
  BUILTIN_EFFECT_CAPS,
  calleeCandidates,
  check,
  collectTimerNames,
  constructorTags,
  nearestNames,
  parseSource,
  placeOf,
  qualifierCandidates,
  severityOf,
  variantTagsOf,
} from "@kumikijs/compiler";
import { readProgram } from "@kumikijs/compiler/node";
import { diagnosticKey, formatDiagnostic } from "../diagnostic.ts";
import { touchedLockViolation } from "../mutate/commit.ts";
import { authorOf } from "../mutate/op-log.ts";
import { type SourceChange, sourceChanges } from "../source-changes.ts";
import { isNamed, load, loadSource, type Store } from "../store.ts";
import { messageOf } from "../text.ts";
import { withWriteLock } from "../write-lock.ts";
import { writeProgram } from "../write-program.ts";
import {
  type AutoPatch,
  type CompilePatch,
  debugSkip,
  type PatchAnchor,
  placed,
  type SkipReason,
} from "./patch.ts";
import {
  addFirstArms,
  addLastField,
  appendAppCap,
  closeOffMatch,
  endBodyBefore,
  identifierAt,
  isNameAt,
  removeContentArg,
  replaceAt,
  wordAt,
} from "./text-edit.ts";

/** A planned repair without the diagnostic it answers, or the reason there is none. */
type Planned = Omit<AutoPatch, "code" | "message"> | Declined;

/** A reason there is no repair, and for a tie the names it would have had to choose between. */
type Declined = { reason: string; candidates?: string[] };

type Planner = (err: KumikiError, store: Store) => Planned;

/**
 * Whether `pos` is at a `$` name, which only a binder in scope supplies, never a top-level
 * definition.
 */
function atPositional(store: Store, pos: Pos): boolean {
  return store.lines[pos.line - 1]?.[pos.col - 1] === "$";
}

function namesIn(store: Store, ...layers: string[]): string[] {
  return store.entries
    .filter(isNamed)
    .filter((e) => layers.length === 0 || layers.includes(e.layer))
    .map((e) => e.name);
}

type NameRepair = {
  /** Prefix of every skip reason this repair reports, except a tie's shared `close-names-tied`. */
  prefix: string;
  /** How many quoted names the message must carry; the misspelled one is the first unless `pick` says otherwise. */
  quoted: 1 | 2;
  /** The names the misspelling may be close to; null when there are none to pick from. */
  pool: (store: Store, quoted: readonly string[], err: KumikiError) => Iterable<string> | null;
  /** The program's own names in a pool that holds built-in ones too, which outrank them at a tie. */
  declared?: (store: Store) => Iterable<string>;
  emptyPool?: string;
  noSuggestion: string;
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
    const pool = r.pool(store, quoted, err);
    if (pool === null) return { reason: `${r.prefix}${r.emptyPool}` };
    const near = nearestNames(missing, pool, r.declared?.(store));
    // Writing the first of a tie would let the order of the program's definitions pick the name.
    if (near.length > 1) return { reason: "close-names-tied", candidates: near };
    const suggested = near[0];
    if (suggested === undefined) return { reason: `${r.prefix}${r.noSuggestion}` };
    if (!isNameAt(store, err.pos, missing)) return { reason: "name-not-at-position" };
    return {
      description: `replace "${missing}" with "${suggested}" at ${placeOf(err.pos)}`,
      apply: (text) => replaceAt(text, err.pos, missing, suggested),
      anchor: { kind: "span", pos: err.pos },
    };
  };
}

/** The name the diagnostic is about, for the one it suggests. */
const suggestedName =
  (noSuggestion: string): Planner =>
  ({ didYouMean = [], message, namePos, pos }, store) => {
    const [suggested, ...others] = didYouMean;
    if (suggested === undefined) return { reason: noSuggestion };
    if (others.length > 0) return { reason: "close-names-tied", candidates: [...didYouMean] };
    const at = namePos ?? pos;
    const dotted = quotedNames(message).find((name) => isNameAt(store, at, name));
    const written = dotted ?? wordAt(store, at);
    if (written === null || !message.includes(written)) return { reason: "name-not-at-position" };
    return {
      description: `replace "${written}" with "${suggested}" at ${placeOf(at)}`,
      apply: (text) => replaceAt(text, at, written, suggested),
      anchor: { kind: "span", pos: at },
    };
  };

/** The first name the message quotes, for the closest one the program declares in `layers`. */
const declaredIn = (...layers: string[]): Planner =>
  nameRepair({
    prefix: "",
    quoted: 1,
    pool: (store) => namesIn(store, ...layers),
    noSuggestion: "no-close-name-suggestion",
  });

// A slot, a name bound around it, or a `fn` handed to a higher-order method by its bare name.
const undefinedValue = nameRepair({
  prefix: "",
  quoted: 1,
  pool: (store, _, { namesInScope = [] }) => [...namesIn(store, "slot", "fn"), ...namesInScope],
  noSuggestion: "no-close-name-suggestion",
});

const closeSlot = declaredIn("slot");

// Only a slot takes an assignment, so where the name is a bound one, or is as close to one as to
// any slot, a slot written there would be a guess.
const undefinedSlot: Planner = (err, store) => {
  const slots = namesIn(store, "slot");
  const bound = (err.namesInScope ?? []).filter((name) => !slots.includes(name));
  const written = quotedNames(err.message)[0] ?? "";
  const near = nearestNames(written, [...slots, ...bound]);
  return bound.includes(written) || near.some((name) => bound.includes(name))
    ? { reason: "e0103-target-may-be-a-bound-name" }
    : closeSlot(err, store);
};

/** The message names the field first, then the reducer the field misspells. */
const reducerInField = nameRepair({
  prefix: "",
  quoted: 2,
  pick: (quoted) => quoted[1]!,
  pool: (store) => namesIn(store, "reducer"),
  noSuggestion: "no-close-name-suggestion",
});

const undefinedName: Planner = (err, store) =>
  (err.message.includes('" refers to undefined reducer "')
    ? reducerInField
    : err.kind === "undef-slot"
      ? undefinedSlot
      : err.didYouMean !== undefined
        ? suggestedName("no-close-name-suggestion")
        : undefinedValue)(err, store);

/** Closes off the match that took the arm at `pos` from one around it. */
const closedOff: Planner = ({ openMatch, pos }) => {
  if (openMatch === undefined || openMatch.form === "tile") return { reason: "match-of-tiles" };
  const { pos: start, form } = openMatch;
  const brackets = form === "statement" ? "braces" : "parentheses";
  return {
    description: `put the match at ${placeOf(start)} in ${brackets}, before the arm at ${placeOf(pos)}`,
    apply: (text) => closeOffMatch(text, { pos: start, form }, pos),
    anchor: { kind: "span", pos },
  };
};

function variantTag(prefix: string): Planner {
  return nameRepair({
    prefix,
    quoted: 2,
    pool: (store, quoted) => {
      const tags = variantTagsOf(quoted[1]!, store.program);
      return tags && tags.length > 0 ? tags : null;
    },
    emptyPool: "unresolved-variant-type",
    noSuggestion: "no-close-tag",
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
 * in scope supplied.
 */
function positionalReason(err: KumikiError, store: Store): Declined | undefined {
  if (!atPositional(store, err.pos)) return undefined;
  return {
    reason: err.kind === "undef-slot" ? "e0103-positional-not-a-slot" : "e0103-positional-unbound",
  };
}

const closeTag = nameRepair({
  prefix: "e0116-",
  quoted: 1,
  pool: (store) => constructorTags(store.program),
  noSuggestion: "no-close-variant",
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
    }),
  ],
]);

// A tag named where a tile is named alone — the target of a route, a sub-route, an error-boundary,
// a tile-test or a test event — is a name the program already has, so a tile of a close name there
// names something else.
const undefinedTile: Planner = (err, store) =>
  constructorTags(store.program).includes(wordAt(store, err.pos) ?? "")
    ? { reason: "e0105-variant-tag-is-a-value" }
    : suggestedName("no-close-name-suggestion")(err, store);

const undefinedCallee = nameRepair({
  prefix: "e0116-",
  quoted: 1,
  pool: (store, quoted) => calleeCandidates(namesIn(store, "fn"), quoted[0]!),
  declared: (store) => namesIn(store, "fn"),
  noSuggestion: "no-close-callee",
});

const undefinedEffect = nameRepair({
  prefix: "e0104-",
  quoted: 1,
  pool: (store) => namesIn(store, "effect").concat([...BUILTIN_EFFECT_CAPS.keys()]),
  declared: (store) => namesIn(store, "effect"),
  noSuggestion: "no-close-effect",
});

const PLANNERS: ReadonlyMap<string, Planner> = new Map<string, Planner>([
  ["E0102", declaredIn("reducer")], // undef-reducer
  [
    "E0103", // undef-ref / undef-slot
    (err, store) =>
      outOfScopeReason(err) ?? positionalReason(err, store) ?? undefinedName(err, store),
  ],
  ["E0105", undefinedTile], // undef-tile
  ["E0107", declaredIn("motion")], // undef-motion
  ["E0211", suggestedName("no-close-name-suggestion")], // undef-tile-in-selector
  ["E0251", suggestedName("no-close-key")], // unknown-key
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
    }),
  ],
  ["E0116", (err, store) => (UNDEFINED_NAME.get(err.kind) ?? undefinedCallee)(err, store)],
  ["E0108", suggestedName("no-close-name-suggestion")], // undef-member
  ["E0117", suggestedName("e0117-no-close-type")], // undef-type
  ["E0801", suggestedName("no-close-name-suggestion")], // undef-method
  [
    "E0104",
    (err, store) =>
      (err.kind === "init-not-effect-call"
        ? suggestedName("e0104-no-effect-call")
        : undefinedEffect)(err, store),
  ],
  [
    "E0118",
    nameRepair({
      prefix: "e0118-",
      quoted: 1,
      // Two names are those of a theme and its base, which is no slot and not the theme itself.
      pool: (store, [named, base]) => {
        if (base === undefined) return namesIn(store, "theme", "slot");
        return new Set([...namesIn(store, "theme")].filter((name) => name !== named));
      },
      pick: (quoted) => quoted.at(-1)!,
      noSuggestion: "no-close-theme",
    }),
  ],
  ["E0216", variantTag("e0216-")],
  [
    "E0208",
    (err, store) =>
      err.openMatch === undefined
        ? { reason: "e0208-pattern-of-another-type" }
        : closedOff(err, store),
  ],
  [
    "E0209",
    (err, store) => (err.openMatch === undefined ? variantTag("e0209-") : closedOff)(err, store),
  ],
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
  ["E0302", suggestedName("no-close-capability")], // unknown-capability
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
    (err) =>
      err.prefetched
        ? { reason: "e0119-reducer-is-prefetched-too" }
        : {
            description: `read the "route" slot instead of "$route" at ${placeOf(err.pos)}`,
            apply: (text) => replaceAt(text, err.pos, "$route", "route"),
            anchor: { kind: "span", pos: err.pos },
          },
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

/** The codes `kumiki fix` looks for a repair of. */
export const PLANNED_CODES: readonly string[] = [...PLANNERS.keys()];

/**
 * The warnings there is a repair of. It is planned only when the code is named: the program runs as
 * it is written, and what the repair writes is for the author to fill in or to agree to.
 */
const ADVISORY_PLANNERS: ReadonlyMap<string, Planner> = new Map<string, Planner>([
  ["W0219", closedOff],
  [
    "W0239",
    ({ bodyTokens, pos }) =>
      bodyTokens === undefined
        ? { reason: "w0239-no-body-to-end" }
        : {
            description: `end the body that takes what is at ${placeOf(pos)} before it, in braces`,
            apply: (text) => endBodyBefore(text, pos, bodyTokens),
            anchor: { kind: "span", pos },
          },
  ],
  [
    "W0232",
    ({ missingArms, pos }) =>
      missingArms === undefined
        ? { reason: "w0232-more-values-than-named" }
        : {
            description: `add ${missingArms.map((p) => `\`| ${p} -> ()\``).join(" ")} to the match at ${placeOf(pos)}`,
            apply: (text) =>
              addFirstArms(
                text,
                pos,
                missingArms.map((p) => `| ${p} -> ()`),
              ),
            anchor: { kind: "span", pos },
          },
  ],
  [
    "W0241",
    ({ didYouMean: [kept = ""] = [], message, pos }) => {
      const written = `"${quotedNames(message)[0]}"`;
      return {
        description: `replace ${written} with "${kept}" at ${placeOf(pos)}`,
        apply: (text) => replaceAt(text, pos, written, `"${kept}"`),
        anchor: { kind: "span", pos },
      };
    },
  ],
  [
    "W0236",
    ({ decoder, pos }) =>
      decoder === undefined
        ? { reason: "w0236-no-request-to-write-it-in" }
        : {
            description: `add \`decode: ${decoder}\` to the request at ${placeOf(pos)}`,
            apply: (text) => addLastField(text, pos, "decode", decoder),
            anchor: { kind: "span", pos },
          },
  ],
]);

/** Those of `warnings` whose code names a repair, a code once. */
export function advisoryRepairs(warnings: readonly KumikiError[]): string[] {
  return [...new Set(warnings.map((w) => w.code))].filter((code) => ADVISORY_PLANNERS.has(code));
}

export function planFixesExplained(
  store: Store,
  errors: KumikiError[],
): { patches: CompilePatch[]; skipped: SkipReason[] } {
  const patches: CompilePatch[] = [];
  const skipped: SkipReason[] = [];
  for (const err of errors) {
    const planner = PLANNERS.get(err.code) ?? ADVISORY_PLANNERS.get(err.code);
    const planned = planner?.(err, store) ?? { reason: "no-repair-branch" };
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
      const { code, message } = err;
      patches.push(placed(store, { code, message, diagnostic: err, ...planned }));
    }
  }
  return { patches, skipped };
}

export function planFixes(store: Store, errors: KumikiError[]): AutoPatch[] {
  return planFixesExplained(store, errors).patches;
}

const ANCHOR_TIER: Record<PatchAnchor["kind"], number> = { span: 0, region: 1 };

/**
 * Exact spans first, bottom-up so earlier offsets stay valid; then region patches. The sort is
 * stable, so two patches it does not tell apart (two in the `region` tier, or two spans at one
 * position) keep the plan's order. A `region` patch must not depend on that order; see
 * `PatchAnchor`.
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

/** Why no repair was written: the gate refused it, or an ownership lock. */
export type FixBlock =
  | { reason: "introduced"; introduced: KumikiError[] }
  | { reason: "resolved-none" }
  | { reason: "parse-error"; message: string }
  | { reason: "locked"; message: string };

/** A repair that is not written, with what a write of it is refused for. */
export type RefusedRepair = { patch: CompilePatch; blocked: FixBlock };

/** What the checker says of a program, and the repairs there are for it, none of them tried. */
type FixDraft = {
  /** Typecheck errors on `path`, warnings excluded. Empty when the file is clean. */
  errors: KumikiError[];
  /** What the checker says only once another error is repaired, and so is not the repair's doing. */
  followOns: KumikiError[];
  warnings: KumikiError[];
  /** What the repairs are planned for: `errors`, or the warnings of the code the caller named. */
  targets: KumikiError[];
  /** Repairable subset, filtered by `onlyCode` when the caller passed it. */
  patches: CompilePatch[];
  skipped: SkipReason[];
};

export type FixPlan = FixDraft & {
  /** Those of the repairs a write of them all leaves out, or refuses. */
  refused: RefusedRepair[];
  /** Why `patches` is empty though there are repairs. */
  blocked?: FixBlock;
};

function draftFix(
  path: string,
  onlyCode: string | undefined,
  capabilities: RegisteredCapabilities,
): FixDraft {
  const store = load(path);
  const diagnostics = check(store.program, { capabilities, followOns: true });
  const followOns = diagnostics.filter((d) => d.followsFrom !== undefined);
  const errors = repairable(diagnostics).filter((d) => d.followsFrom === undefined);
  const warnings = advisory(diagnostics);
  const targets =
    onlyCode !== undefined && ADVISORY_PLANNERS.has(onlyCode)
      ? warnings.filter((w) => w.code === onlyCode)
      : errors;
  const { patches: all, skipped } = planFixesExplained(store, targets);
  const patches = onlyCode ? all.filter((p) => p.code === onlyCode) : all;
  return { errors, followOns, warnings, targets, patches, skipped };
}

/** The repairs `applyFixPlan` would write to the program at `path` as it is now. */
export function planFix(
  path: string,
  onlyCode: string | undefined,
  capabilities: RegisteredCapabilities = [],
  author?: string,
): FixPlan {
  const draft = draftFix(path, onlyCode, capabilities);
  const { refused, blocked } = tryRepairs(path, draft, readProgram(path), capabilities, author);
  const left = new Set(refused.map((r) => r.patch));
  return {
    ...draft,
    patches: draft.patches.filter((p) => !left.has(p)),
    refused,
    ...(blocked === undefined ? {} : { blocked }),
  };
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
  /** The lines that were written. */
  changes: SourceChange[];
  remaining: KumikiError[];
  warnings: KumikiError[];
  parseError?: string;
  regressionBlocked?: boolean;
  blocked?: FixBlock;
  writeError?: string;
  skipped: SkipReason[];
  /** The repairs that were left out, or all of them where `blocked` is set. */
  refused: RefusedRepair[];
};

function nothingWritten(
  draft: FixDraft,
  before: string,
  refused: RefusedRepair[] = [],
  approved = 0,
): FixApplyResult & { applied: 0 } {
  return {
    applied: 0,
    written: [],
    approved,
    before,
    after: before,
    changes: [],
    remaining: draft.errors,
    warnings: draft.warnings,
    skipped: draft.skipped,
    refused,
  };
}

export function applyFixPlan(
  path: string,
  onlyCode: string | undefined,
  capabilities: RegisteredCapabilities = [],
  author?: string,
): FixApplyResult {
  const draft = draftFix(path, onlyCode, capabilities);
  const before = readProgram(path);
  if (draft.patches.length === 0) return nothingWritten(draft, before);
  const { refused, blocked, ...tried } = tryRepairs(path, draft, before, capabilities, author);
  if (blocked !== undefined) {
    return {
      ...nothingWritten(draft, before, refused),
      remaining: tried.remaining,
      blocked,
      ...(blocked.reason === "locked" ? {} : { regressionBlocked: true }),
      ...(blocked.reason === "parse-error" ? { parseError: blocked.message } : {}),
    };
  }
  const { after, written, remaining, warnings } = tried;
  const unwritten = writeFix(path, before, after, author);
  if (unwritten !== undefined) {
    return { ...nothingWritten(draft, before, refused, written.length), ...unwritten };
  }
  return {
    applied: written.length,
    written,
    approved: written.length,
    before,
    after,
    changes: sourceChanges(loadSource(before), after),
    remaining,
    warnings,
    skipped: [...draft.skipped, ...refused.map(leftOut)],
    refused,
  };
}

const leftOut = ({ patch: { code, message, diagnostic }, blocked }: RefusedRepair): SkipReason => ({
  code,
  reason:
    blocked.reason === "locked"
      ? "locked"
      : code === "E0714"
        ? "e0714-section-has-errors"
        : "repair-shows-an-error",
  message,
  diagnostic,
});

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

type Trial = {
  after: string;
  written: CompilePatch[];
  remaining: KumikiError[];
  warnings: KumikiError[];
  refused: RefusedRepair[];
  /** Why nothing can be written. */
  blocked?: FixBlock;
};

/** What writing the repairs of `draft` over `before` comes to, without writing it. */
function tryRepairs(
  path: string,
  draft: FixDraft,
  before: string,
  capabilities: RegisteredCapabilities,
  author: string | undefined,
): Trial {
  const { patches, errors, warnings } = draft;
  const none = { after: before, written: [], remaining: errors, warnings, refused: [] };
  const allFor = (blocked: FixBlock): Trial => ({
    ...none,
    blocked,
    refused: patches.map((patch) => ({ patch, blocked })),
  });
  if (patches.length === 0) return none;
  const all = compose(before, patches);
  if (all.written.length === 0) return allFor({ reason: "resolved-none" });
  // Before the gate: a repair the lock refuses is refused whatever the gate would say, unchecked.
  const lockOn = (after: string): FixBlock | undefined => {
    const message = touchedLockViolation(path, before, after, authorOf(author));
    return message === undefined ? undefined : { reason: "locked", message };
  };
  const locked = lockOn(all.after);
  if (locked !== undefined) {
    const held = patches.flatMap((patch): RefusedRepair[] => {
      const blocked = lockOn(compose(before, [patch]).after);
      return blocked === undefined ? [] : [{ patch, blocked }];
    });
    const isHeld = new Set(held.map(({ patch }) => patch));
    const free = patches.filter((patch) => !isHeld.has(patch));
    if (held.length === 0) return allFor(locked);
    if (free.length === 0) return { ...none, blocked: locked, refused: held };
    const rest = tryRepairs(path, { ...draft, patches: free }, before, capabilities, author);
    return { ...rest, refused: [...held, ...rest.refused] };
  }
  const gate = gatePlan(draft, all.after, capabilities);
  if (gate.blocked === undefined) {
    return { ...all, remaining: gate.remaining, warnings: gate.warnings, refused: [] };
  }
  const { blocked, remaining } = gate;
  return blocked.reason === "introduced"
    ? withoutExposingRepairs(draft, before, capabilities, { ...none, blocked })
    : { ...allFor(blocked), remaining };
}

/**
 * The checker does not read what an unknown name takes: a section's entries, an effect's argument
 * and capability, a tile's props. A repair of the name can therefore be what shows it an error
 * there. Leaves out each repair that does, so that the rest of the plan is written; `nothing` when
 * nothing can be.
 */
function withoutExposingRepairs(
  draft: FixDraft,
  before: string,
  capabilities: RegisteredCapabilities,
  nothing: Trial,
): Trial {
  const attempt = (patches: CompilePatch[]) => {
    const composed = compose(before, patches);
    return { ...composed, gate: gatePlan(draft, composed.after, capabilities) };
  };
  const kept: CompilePatch[] = [];
  const left = new Map<CompilePatch, FixBlock>();
  let aside = draft.patches;
  // Again while one more is kept: a repair may need another one of the plan beside it.
  for (let tried = -1; tried !== aside.length; ) {
    tried = aside.length;
    aside = aside.filter((patch) => {
      const { blocked } = attempt([...kept, patch]).gate;
      if (blocked?.reason === "introduced") {
        left.set(patch, blocked);
        return true;
      }
      kept.push(patch);
      return false;
    });
  }
  const { gate, after, written } = attempt(kept);
  const refused = aside.map((patch) => ({ patch, blocked: left.get(patch)! }));
  if (gate.blocked === undefined) {
    const { remaining, warnings } = gate;
    return { after, written, remaining, warnings, refused };
  }
  const { blocked } = gate;
  return { ...nothing, refused: [...refused, ...kept.map((patch) => ({ patch, blocked }))] };
}

/** Why a write `fix` made did not land; each member is the field it becomes on the result. */
type WriteRefusal = { blocked: Extract<FixBlock, { reason: "locked" }> } | { writeError: string };

/**
 * The one place `fix` writes a source. Under the write lock, as the mutators write, so the file
 * and the ownership lock are read as they are now, not as they were when the repair was planned
 * on `before`: a file another writer changed since is left as it is, and every repair is held to
 * the lock.
 */
export function writeFix(
  path: string,
  before: string,
  after: string,
  author?: string,
): WriteRefusal | undefined {
  try {
    return withWriteLock(path, (): WriteRefusal | undefined => {
      if (readProgram(path) !== before) {
        return {
          writeError: `${path} changed since the repair was planned; nothing was written. Run fix again.`,
        };
      }
      const locked = touchedLockViolation(path, before, after, authorOf(author));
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
      blocked: Exclude<FixBlock, { reason: "locked" }>;
      remaining: KumikiError[];
    };

const gatePlan = (
  { errors, followOns, targets }: FixDraft,
  after: string,
  capabilities: RegisteredCapabilities,
): GateVerdict => gateComposed(errors, after, capabilities, followOns, targets);

/** Accepts the composed patches only if they resolve one of `targets` and introduce no error. */
export function gateComposed(
  errors: KumikiError[],
  after: string,
  capabilities: RegisteredCapabilities = [],
  followOns: KumikiError[] = [],
  targets: KumikiError[] = errors,
): GateVerdict {
  const diagnostics = check(parseSource(after).program, { capabilities });
  const remaining = repairable(diagnostics);
  const introduced = surplus(remaining, [...errors, ...followOns]);
  const unparsed = introduced.find((d) => d.code === "E0000");
  if (unparsed !== undefined) {
    return {
      blocked: { reason: "parse-error", message: formatDiagnostic(unparsed) },
      remaining: [...errors, unparsed],
    };
  }
  if (introduced.length > 0)
    return { blocked: { reason: "introduced", introduced }, remaining: errors };
  if (surplus(targets, diagnostics).length === 0) {
    return { blocked: { reason: "resolved-none" }, remaining: errors };
  }
  return { remaining, warnings: advisory(diagnostics) };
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
