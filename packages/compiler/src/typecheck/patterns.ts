import {
  assignable,
  paramSubstitution,
  substituteType,
  typeToString,
  unaliasType,
  writtenVariants,
} from "../assignable.ts";
import type {
  EndsOuterArm,
  Expr,
  MatchArm,
  Pattern,
  Pos,
  Statement,
  TileExpr,
  TypeExpr,
} from "../ast.ts";
import { placeOf } from "../program-files.ts";
import { BUILTIN_UNION_TAGS } from "../stdlib-types.ts";
import { capitalisedBindError, isCapitalised } from "./capitalised-names.ts";
import { bindLocal, type Ctx, innerScope, type KumikiError, type SymbolTable } from "./context.ts";
import { fits } from "./expr.ts";
import { appliedTo, inferType } from "./infer.ts";
import { patternBinds } from "./nested-scopes.ts";

export function armScope(
  arm: MatchArm,
  scrutType: TypeExpr | null,
  sym: SymbolTable,
  ctx: Ctx,
): Ctx {
  const inner = innerScope(ctx);
  checkPatternAgainstType(arm.pattern, scrutType, sym, [], inner);
  return inner;
}

/**
 * The type a match with these `arms` reads a scrutinee of type `t` as. A value written as a tag a
 * union of the program's own declares too is its `Option` / `Result` unless an arm names a tag
 * that type lacks; then it is the first such union that has every arm's tag and a variant holding
 * the value. A value written as a tag two or more unions
 * declare is read the same way from the union of that variant alone.
 */
export function matchedType(
  t: TypeExpr | null,
  arms: readonly { readonly pattern: Pattern }[],
  sym: SymbolTable,
): TypeExpr | null {
  return readAs(
    t,
    arms.map((arm) => arm.pattern),
    sym,
  );
}

/** `matchedType` of the value `match` reads, with W0220 where a comparison that stopped decides it. */
export function checkMatchedType(
  match: { readonly scrutinee: Expr; readonly arms: readonly { readonly pattern: Pattern }[] },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): TypeExpr | null {
  const own = inferType(match.scrutinee, sym, ctx);
  const read = matchedType(own, match.arms, sym);
  if (own !== null && read !== null && read !== own) {
    fits(own, read, match.scrutinee.pos, sym, errors);
  }
  return read;
}

function readAs(
  t: TypeExpr | null,
  patterns: readonly Pattern[],
  sym: SymbolTable,
): TypeExpr | null {
  if (t?.kind === "TypeUnion") return readWrittenUnionAs(t, patterns, sym);
  if (t?.kind !== "TypeApp") return t;
  if (t.name === "Tuple") {
    const columns = patterns.flatMap((p) =>
      p.kind === "PTuple" && p.items.length === t.args.length ? [p.items] : [],
    );
    if (columns.length === 0) return t;
    const args = t.args.map(
      (a, i) =>
        readAs(
          a,
          columns.map((items) => items[i] as Pattern),
          sym,
        ) ?? a,
    );
    return args.every((a, i) => a === t.args[i]) ? t : { ...t, args };
  }
  const written = writtenVariants(t)?.[0];
  const builtin = BUILTIN_UNION_TAGS.get(t.name);
  if (written === undefined || builtin === undefined) return t;
  const tags = patterns.flatMap((p) => (p.kind === "PVariant" ? [p.name] : []));
  if (tags.every((tag) => builtin.includes(tag))) return t;
  return firstUnionHolding(t, written.tag, tags, sym) ?? t;
}

function readWrittenUnionAs(
  t: TypeExpr & { kind: "TypeUnion" },
  patterns: readonly Pattern[],
  sym: SymbolTable,
): TypeExpr {
  const written = writtenVariants(t)?.[0];
  if (written === undefined) return t;
  const tags = patterns.flatMap((p) => (p.kind === "PVariant" ? [p.name] : []));
  if (tags.every((tag) => t.variants.some((v) => v.name === tag))) return t;
  return firstUnionHolding(t, written.tag, tags, sym) ?? t;
}

/**
 * The first union declaring `writtenTag` that declares each of `tags` too and holds a value of `t`,
 * a generic one applied to what the payloads `t` was written with make its parameters.
 */
export function firstUnionHolding(
  t: TypeExpr,
  writtenTag: string,
  tags: readonly string[],
  sym: SymbolTable,
): TypeExpr | undefined {
  const hasEveryTag = (u: TypeExpr | null): boolean =>
    u?.kind === "TypeUnion" && tags.every((tag) => u.variants.some((v) => v.name === tag));
  const unions = sym.unionsByTag.get(writtenTag) ?? [];
  const found = unions.find((u) => hasEveryTag(unaliasType(u, sym)) && assignable(t, u, sym));
  if (found?.kind !== "TypeApp") return found;
  return appliedTo(found, writtenVariants(t) ?? [], sym, t.pos) ?? found;
}

export function checkPatternBinds(pat: Pattern, errors: KumikiError[]): void {
  const seen = new Set<string>();
  for (const { name, pos, of } of patternBinds(pat)) {
    if (of !== undefined && isCapitalised(name)) {
      if (!seen.has(name)) errors.push(capitalisedBindError(name, of.name, of.binds, pos));
    } else if (seen.has(name)) {
      errors.push({
        code: "E0122",
        kind: "duplicate-pattern-bind",
        message:
          `"${name}" is bound twice in this pattern. The two binds are peers — nothing ` +
          `nests them, so the second does not shadow the first — and one of the two ` +
          `values the pattern names would be unreadable. Rename one`,
        pos,
      });
    }
    seen.add(name);
  }
}

export function checkPatternAgainstType(
  pat: Pattern,
  scrutType: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
  scope: Ctx,
): void {
  const t = unaliasType(scrutType, sym);
  const display = scrutType ?? t;

  if (pat.kind === "PWildcard") return;

  if (pat.kind === "PBind") {
    bindLocal(scope, pat.name, t === null ? null : scrutType);
    return;
  }

  if (pat.kind === "PTuple") {
    const tupleT = resolveToTuple(t, sym);
    if (tupleT === null) {
      for (const it of pat.items) {
        checkPatternAgainstType(it, null, sym, errors, scope);
      }
      return;
    }
    if (tupleT === "not-a-tuple") {
      errors.push({
        code: "E0208",
        kind: "pat-type-mismatch",
        message: `Tuple pattern cannot match scrutinee of type "${typeToString(display as TypeExpr)}"`,
        pos: pat.pos,
      });
      for (const it of pat.items) {
        checkPatternAgainstType(it, null, sym, errors, scope);
      }
      return;
    }
    if (tupleT.args.length !== pat.items.length) {
      errors.push({
        code: "E0207",
        kind: "pat-arity-mismatch",
        message: `Tuple pattern has ${pat.items.length} item(s) but scrutinee type "${typeToString(tupleT)}" has ${tupleT.args.length}`,
        pos: pat.pos,
      });
    }
    for (let i = 0; i < pat.items.length; i++) {
      const item = pat.items[i];
      if (!item) continue;
      const elemType = tupleT.args[i] ?? null;
      checkPatternAgainstType(item, elemType, sym, errors, scope);
    }
    return;
  }

  if (!t) {
    // Undecidable scrutinee — register binds without types and stop.
    for (const b of pat.binds) if (b !== "_") bindLocal(scope, b, null);
    return;
  }
  const payloads = lookupVariantPayloads(pat.name, t, sym);
  if (payloads === null) {
    for (const b of pat.binds) if (b !== "_") bindLocal(scope, b, null);
    return;
  }
  if (payloads === "unknown-tag") {
    errors.push({
      code: "E0209",
      kind: "pat-unknown-variant",
      message: `Variant "${pat.name}" is not a member of scrutinee type "${typeToString(display as TypeExpr)}"`,
      pos: pat.pos,
    });
    for (const b of pat.binds) if (b !== "_") bindLocal(scope, b, null);
    return;
  }
  if (payloads === "not-a-union") {
    errors.push({
      code: "E0208",
      kind: "pat-type-mismatch",
      message: `Variant pattern "${pat.name}" cannot match scrutinee of type "${typeToString(display as TypeExpr)}"`,
      pos: pat.pos,
    });
    for (const b of pat.binds) if (b !== "_") bindLocal(scope, b, null);
    return;
  }
  if (pat.binds.length !== payloads.length) {
    errors.push({
      code: "E0207",
      kind: "pat-arity-mismatch",
      message: `Variant "${pat.name}" pattern has ${pat.binds.length} bind(s) but the variant carries ${payloads.length} payload(s)`,
      pos: pat.pos,
    });
  }
  for (let i = 0; i < pat.binds.length; i++) {
    const name = pat.binds[i];
    if (!name || name === "_") continue;
    bindLocal(scope, name, payloads[i] ?? null);
  }
}

/**
 * `t` with type definitions, nominals and refinements peeled off until `stop` holds or nothing
 * peels further; `null` when `t` is absent, opaque, or a definition loops.
 */
function peelTo(
  t: TypeExpr | null,
  sym: SymbolTable,
  stop: (t: TypeExpr) => boolean,
): TypeExpr | null {
  const seen = new Set<string>();
  let cur = t;
  while (cur) {
    if (stop(cur)) return cur;
    if (cur.kind === "TypeNominal" || cur.kind === "TypeRefinement") {
      cur = cur.inner;
      continue;
    }
    if (cur.kind !== "TypeRef" && cur.kind !== "TypeApp") return cur;
    const def = sym.types.get(cur.name);
    if (!def) return cur.kind === "TypeRef" ? null : cur;
    if (seen.has(cur.name)) return null;
    seen.add(cur.name);
    cur =
      cur.kind === "TypeApp"
        ? substituteType(def.body, paramSubstitution(def.params, cur.args))
        : def.body;
  }
  return null;
}

const isVariantCarrier = (t: TypeExpr): boolean =>
  t.kind === "TypeUnion" || (t.kind === "TypeApp" && (t.name === "Option" || t.name === "Result"));

function lookupVariantPayloads(
  tag: string,
  scrut: TypeExpr | null,
  sym: SymbolTable,
): readonly TypeExpr[] | "unknown-tag" | "not-a-union" | null {
  const variants = variantsOf(scrut, sym);
  if (variants === null || variants === "not-a-union") return variants;
  return variants.find((v) => v.name === tag)?.payloads ?? "unknown-tag";
}

type VariantShape = { readonly name: string; readonly payloads: readonly TypeExpr[] };

/**
 * In declaration order, the built-ins included: `Option(T) ; None | Some(T)` and
 * `Result(T, E) ; Ok(T) | Err(E)`. `null` when the type is undecidable.
 */
function variantsOf(
  scrut: TypeExpr | null,
  sym: SymbolTable,
): readonly VariantShape[] | "not-a-union" | null {
  const t = peelTo(scrut, sym, isVariantCarrier);
  if (!t) return null;
  if (t.kind === "TypeUnion") return t.variants;
  if (t.kind !== "TypeApp") return "not-a-union";
  if (t.name === "Option") {
    const inner = t.args[0];
    return [
      { name: "None", payloads: [] },
      { name: "Some", payloads: inner ? [inner] : [] },
    ];
  }
  if (t.name === "Result") {
    const [okT, errT] = t.args;
    return [
      { name: "Ok", payloads: okT ? [okT] : [] },
      { name: "Err", payloads: errT ? [errT] : [] },
    ];
  }
  return "not-a-union";
}

type TupleType = TypeExpr & { kind: "TypeApp"; name: "Tuple" };

const isTuple = (t: TypeExpr): t is TupleType => t.kind === "TypeApp" && t.name === "Tuple";

function resolveToTuple(
  scrut: TypeExpr | null,
  sym: SymbolTable,
): TupleType | "not-a-tuple" | null {
  const t = peelTo(scrut, sym, isTuple);
  if (!t) return null;
  return isTuple(t) ? t : "not-a-tuple";
}

/** How many of the values a match leaves out are named; the rest are summed up as "among others". */
const WITNESSES_SHOWN = 8;

type AnyMatch =
  | (Expr & { kind: "MatchExpr" })
  | (Statement & { kind: "MatchStmt" })
  | (TileExpr & { kind: "TileMatch" });

/** The values `m` has no arm for, or null when it has one for each or that cannot be told. */
function missingArms(
  m: AnyMatch,
  scrutType: TypeExpr | null,
  sym: SymbolTable,
): { on: string; shown: string[]; others: boolean } | null {
  if (scrutType === null) return null;
  const taken = sym.matches.get(m.pos)?.taken ?? [];
  const uncovered = uncoveredRows(
    [...m.arms.map((arm) => arm.pattern), ...taken].map((pattern) => [pattern]),
    [scrutType],
    sym,
    // One past what is shown, so the message knows whether there are others.
    WITNESSES_SHOWN + 1,
  );
  if (uncovered === null || uncovered.length === 0) return null;
  return {
    on: typeToString(scrutType),
    shown: uncovered.slice(0, WITNESSES_SHOWN).map((w) => w.join(", ")),
    others: uncovered.length > WITNESSES_SHOWN,
  };
}

/** The opening of a message on missing arms: the match, and each value it has none for. */
function leavesOut({ on, shown, others }: { on: string; shown: string[]; others: boolean }) {
  return `This match on "${on}" has no arm for ${shown.join(", ")}${others ? ", among others" : ""}`;
}

/** `_ -> …` written after a match that ends the last arm would be that match's arm. */
function takenByLastArm(m: AnyMatch): string {
  const form = openMatchAtEnd(m);
  return form === undefined
    ? ""
    : `. The match that ends this match's last arm takes every arm written after it: ${CLOSE_OFF[form]("the inner match")}, ` +
        "for an arm after it to be this match's";
}

/** A match whose arms are being checked, for a match in the last of them to read. */
export type OpenMatch = {
  readonly pos: Pos;
  readonly form: MatchForm;
  /** What its scrutinee is read as. */
  readonly type: TypeExpr | null;
  /** The match whose last arm it ends, with nothing to close it off before the next arm. */
  readonly outer: Pos | undefined;
  /** Its own arms, by their layout and their tags, that a match in its last arm took. */
  readonly taken: Pattern[];
};

/** Checks the pattern of each arm of a match, then what the arms leave out. */
export type ArmPatterns = {
  /** Binds in `scope`, which the arm's body is checked in, what `pattern` names. */
  readonly check: (pattern: Pattern, scope: Ctx) => void;
  /** Called once the bodies are checked, as a match in one may have taken an arm of this one. */
  readonly finish: () => void;
};

export function armPatterns(
  m: AnyMatch,
  type: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
): ArmPatterns {
  const form = FORM[m.kind];
  const open: OpenMatch = { pos: m.pos, form, type, outer: m.outer, taken: [] };
  sym.matches.set(m.pos, open);
  let fit = true;
  // The match that the arms from here on are written for.
  let owner: OpenMatch | undefined;
  return {
    check: (pattern, scope) => {
      checkPatternBinds(pattern, errors);
      if (owner === undefined) {
        const own: KumikiError[] = [];
        checkPatternAgainstType(pattern, type, sym, own, scope);
        if (own.length === 0) return;
        fit = false;
        const taken = takenFrom(open, pattern, own, sym, scope);
        errors.push(...(taken === undefined ? own : [taken.error]));
        if (taken === undefined) return;
        owner = taken.owner;
      }
      checkPatternAgainstType(pattern, owner.type, sym, [], scope);
      owner.taken.push(pattern);
    },
    finish: () => {
      // A pattern that does not fit is reported, and coverage counted against it would repeat that.
      if (!fit) return;
      if (form === "value") checkMatchCovers(m, type, sym, errors);
      else warnOfMissingArms(m, form, type, sym, errors);
      checkArmsAfterNestedMatch(m, form, type, sym, errors);
    },
  };
}

/**
 * The first of `misfits`, which are what is wrong with `pattern` as an arm of `m`, saying which
 * match around `m` the arm is for, when its pattern fits one that `m` took it from.
 */
function takenFrom(
  m: OpenMatch,
  pattern: Pattern,
  [misfit]: readonly KumikiError[],
  sym: SymbolTable,
  scope: Ctx,
): { owner: OpenMatch; error: KumikiError } | undefined {
  if (misfit?.code !== "E0208" && misfit?.code !== "E0209") return undefined;
  let inner = m;
  for (let at = m.outer; at !== undefined; at = inner.outer) {
    const owner = sym.matches.get(at);
    if (owner === undefined) return undefined;
    if (owner.type !== null && fitsMatch(pattern, owner.type, sym, scope)) {
      const [here, there] = [placeOf(inner.pos), placeOf(owner.pos)];
      const message =
        `${misfit.message}. It fits the match at ${there}, on "${typeToString(owner.type)}", but ` +
        `the match at ${here} ends an arm of that one, so it takes every arm written after it. ` +
        `To give this arm to the match at ` +
        `${there}, ${CLOSE_OFF[inner.form](`the match at ${here}`)}`;
      return {
        owner,
        error: { ...misfit, message, openMatch: { pos: inner.pos, form: inner.form } },
      };
    }
    inner = owner;
  }
  return undefined;
}

/** Whether `pattern` names a variant or a tuple of `type`, rather than any value. */
function fitsMatch(pattern: Pattern, type: TypeExpr, sym: SymbolTable, scope: Ctx): boolean {
  const shape =
    pattern.kind === "PVariant"
      ? lookupVariantPayloads(pattern.name, unaliasType(type, sym), sym)
      : pattern.kind === "PTuple"
        ? resolveToTuple(unaliasType(type, sym), sym)
        : null;
  if (shape === null) return false;
  const misfits: KumikiError[] = [];
  checkPatternAgainstType(pattern, type, sym, misfits, innerScope(scope));
  return misfits.length === 0;
}

function checkMatchCovers(
  m: AnyMatch,
  scrutType: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const missing = missingArms(m, scrutType, sym);
  if (missing === null) return;
  errors.push({
    code: "E0227",
    kind: "non-exhaustive-match",
    message:
      `${leavesOut(missing)}, and a match used as a value has to evaluate to one of its arms. ` +
      `Add the missing arms, or end with \`_ -> …\`${takenByLastArm(m)}`,
    pos: m.pos,
  });
}

const WITHOUT_AN_ARM = {
  statement: { does: "runs nothing for it", onPurpose: "do nothing" },
  tile: { does: "shows nothing for it", onPurpose: "show nothing" },
} as const;

/** For a match that may leave values out. */
function warnOfMissingArms(
  m: AnyMatch,
  form: keyof typeof WITHOUT_AN_ARM,
  scrutType: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const missing = missingArms(m, scrutType, sym);
  if (missing === null) return;
  const { does, onPurpose } = WITHOUT_AN_ARM[form];
  errors.push({
    code: "W0232",
    kind: "partial-match",
    severity: "warning",
    message:
      `${leavesOut(missing)}, and ${does}. Add the missing arms, or end with \`_ -> ()\` to ` +
      `${onPurpose} on purpose${takenByLastArm(m)}`,
    pos: m.pos,
    ...(missing.others ? {} : { missingArms: missing.shown }),
  });
}

/** What ends `node`, when that may be a match that no token closes off. */
function endOf(node: Expr | TileExpr | Statement): Expr | TileExpr | Statement | undefined {
  switch (node.kind) {
    case "BinOp":
    case "UnaryOp":
    case "SlotAssign":
    case "LetStmt":
      return node.rhs;
    case "IfExpr":
    case "TileIf":
      return node.alternate;
    case "IfStmt":
      return (node.alternate.length > 0 ? node.alternate : node.consequent).at(-1);
    case "LetIn":
    case "TileFor":
      return node.body;
    case "ForStmt":
      return node.body.at(-1);
    default:
      return undefined;
  }
}

const FORM = { MatchExpr: "value", MatchStmt: "statement", TileMatch: "tile" } as const;

/** The form of the match that ends `m`'s last arm, where nothing closes it off before that. */
function openMatchAtEnd(m: AnyMatch): MatchForm | undefined {
  const body = m.arms.at(-1)?.body;
  let end = Array.isArray(body) ? body.at(-1) : body;
  while (end) {
    if (end.kind === "MatchExpr" || end.kind === "MatchStmt" || end.kind === "TileMatch") {
      return end.outer === undefined ? undefined : FORM[end.kind];
    }
    end = endOf(end);
  }
  return undefined;
}

/** How each form of `match` is closed off before the end of the arm it is written in. */
const CLOSE_OFF = {
  value: (inner: string) => `put ${inner} in parentheses: \`(match … with …)\``,
  statement: (inner: string) => `put ${inner} in braces: \`{ match … with … }\``,
  tile: (inner: string) => `move ${inner} into a tile of its own and name that tile in the arm`,
} as const;

type MatchForm = keyof typeof CLOSE_OFF;

function patternText(p: Pattern): string {
  switch (p.kind) {
    case "PWildcard":
      return "_";
    case "PBind":
      return p.name;
    case "PVariant":
      return p.binds.length === 0 ? p.name : `${p.name}(${p.binds.join(", ")})`;
    case "PTuple":
      return `(${p.items.map(patternText).join(", ")})`;
  }
}

/**
 * A `match` that ends an arm of another takes every arm written after it, the ones laid out for
 * the other included, so the first of them its arms above already cover is reported.
 */
function checkArmsAfterNestedMatch(
  m: EndsOuterArm & { arms: readonly { readonly pattern: Pattern }[]; pos: Pos },
  form: MatchForm,
  scrutType: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const { outer } = m;
  if (outer === undefined) return;
  const patterns = m.arms.map((arm) => arm.pattern);
  const reached = patterns.findIndex(
    (_, k) => k > 0 && covers(patterns.slice(0, k), scrutType, sym),
  );
  const arm = patterns[reached];
  if (arm === undefined) return;
  errors.push({
    code: "W0219",
    kind: "unreachable-nested-arm",
    severity: "warning",
    message:
      `The arm \`${patternText(arm)}\` can never be reached: it belongs to the match at ` +
      `${placeOf(m.pos)}, whose arms above it already match every value. That match ends an arm of ` +
      `the match at ${placeOf(outer)}, so it takes every arm written after it. To give this arm to ` +
      `the match at ${placeOf(outer)}, ${CLOSE_OFF[form]("the inner match")}`,
    pos: arm.pos,
    openMatch: { pos: m.pos, form },
  });
}

/**
 * True when every value `scrutType` holds is matched by one of `patterns`; false when that hinges
 * on an undecidable type.
 */
function covers(
  patterns: readonly Pattern[],
  scrutType: TypeExpr | null,
  sym: SymbolTable,
): boolean {
  const uncovered = uncoveredRows(
    patterns.map((p) => [p]),
    [scrutType],
    sym,
    1,
  );
  return uncovered !== null && uncovered.length === 0;
}

const isIrrefutable = (p: Pattern): boolean => p.kind === "PWildcard" || p.kind === "PBind";

/**
 * Up to `limit` of the values no row matches, one pattern per column of `types`, in the order the
 * types declare their variants; `[]` when the rows cover every value, `null` when every value they
 * miss hinges on an undecidable type. A variant pattern's payloads are binds, so a variant arm
 * covers its whole variant, and with no literal patterns a type that is neither a union nor a
 * tuple is matched only by `_` or a name. An undecidable type whose column holds a variant or
 * tuple pattern answers `null` unless its `_`-or-name rows cover the rest on their own, since
 * nothing says which values such a pattern leaves out; a column of only `_` or names is matched
 * as `_`. A variant that answers `null` is passed over when another one has values to name, and
 * the search stops at `limit`, so the work is bounded by the values named, not by all of them.
 */
function uncoveredRows(
  rows: readonly (readonly Pattern[])[],
  types: readonly (TypeExpr | null)[],
  sym: SymbolTable,
  limit: number,
): string[][] | null {
  if (rows.some((row) => row.every(isIrrefutable))) return [];
  if (rows.length === 0) return [types.map(() => "_")];
  const [first = null, ...rest] = types;
  const head = unaliasType(first, sym);
  const narrow = (open: (p: Pattern) => readonly Pattern[] | null): Pattern[][] =>
    rows.flatMap((row) => {
      const [p, ...tail] = row;
      const opened = p === undefined ? null : open(p);
      return opened === null ? [] : [[...opened, ...tail]];
    });

  const variants = variantsOf(head, sym);
  if (variants !== null && variants !== "not-a-union") {
    const out: string[][] = [];
    let undecided = false;
    for (const v of variants) {
      if (out.length >= limit) break;
      const sub = uncoveredRows(
        narrow((p) =>
          isIrrefutable(p) || (p.kind === "PVariant" && p.name === v.name) ? [] : null,
        ),
        rest,
        sym,
        limit - out.length,
      );
      if (sub === null) {
        undecided = true;
        continue;
      }
      const shown =
        v.payloads.length === 0 ? v.name : `${v.name}(${v.payloads.map(() => "_").join(", ")})`;
      for (const w of sub) out.push([shown, ...w]);
    }
    return out.length === 0 && undecided ? null : out;
  }

  const tuple = resolveToTuple(head, sym);
  if (tuple !== null && tuple !== "not-a-tuple") {
    const n = tuple.args.length;
    const sub = uncoveredRows(
      narrow((p) => {
        if (isIrrefutable(p)) {
          return tuple.args.map((): Pattern => ({ kind: "PWildcard", pos: p.pos }));
        }
        return p.kind === "PTuple" && p.items.length === n ? p.items : null;
      }),
      [...tuple.args, ...rest],
      sym,
      limit,
    );
    if (sub === null) return null;
    return sub.map((w) => [`(${w.slice(0, n).join(", ")})`, ...w.slice(n)]);
  }

  const sub = uncoveredRows(
    narrow((p) => (isIrrefutable(p) ? [] : null)),
    rest,
    sym,
    limit,
  );
  if (sub === null || sub.length === 0) return sub;
  if (variants === null && rows.some((row) => row[0] !== undefined && !isIrrefutable(row[0]))) {
    return null;
  }
  return sub.map((w) => ["_", ...w]);
}
