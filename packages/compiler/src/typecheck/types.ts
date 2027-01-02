import {
  constructorArity,
  forwardedHead,
  isKnownTypeName,
  paramSubstitution,
  substituteType,
  typeToString,
  unaliasType,
  unknownType,
} from "../assignable.ts";
import {
  assertNever,
  isIntLiteral,
  type Pos,
  type Refinement,
  type RefinementNumber,
  type TypeDef,
  type TypeExpr,
} from "../ast.ts";
import { aliasTarget, forwardedParams } from "../def-graph.ts";
import { decoderKey, decoderKeyError, heldDecoder } from "../held-decoder.ts";
import { GENERIC_SELF_NESTING_LIMIT, scanPositions, typeKey } from "../refinement-positions.ts";
import {
  isCountArgument,
  type RefinementProblem,
  refinementBaseProblem,
  refinementProblem,
} from "../refinements.ts";
import { type ReservedTypeReason, reservedTypeReason } from "../stdlib-types.ts";
import type { KumikiError, SymbolTable } from "./context.ts";
import { intLiteralPrecision } from "./int-literal.ts";
import { undefinedType } from "./undefined-name.ts";

export function resolveType(
  t: TypeExpr,
  sym: SymbolTable,
  errors: KumikiError[],
  scope: TypeScope = EMPTY_SCOPE,
): void {
  const typeParams = scope.params;
  switch (t.kind) {
    case "TypePrim":
      return;
    case "TypeRef": {
      if (typeParams.has(t.name)) return;
      if (!isKnownTypeName(t.name, sym)) {
        errors.push(undefinedIn(t, sym, scope));
        return;
      }
      if (t.name === "Stream" && scope !== ANSWER_SCOPE) {
        errors.push(misplacedStream(t));
        return;
      }
      checkTypeArity(t.name, 0, t.pos, sym, errors);
      return;
    }
    case "TypeApp": {
      if (typeParams.has(t.name)) {
        // Substitution leaves such an application opaque, so this is its one report.
        errors.push({
          code: "E0210",
          kind: "type-arity-mismatch",
          message: `Type parameter "${t.name}" of "${scope.owner}" takes no type arguments, but is written "${t.name}(${t.args.map(typeToString).join(", ")})"`,
          pos: t.pos,
        });
      } else if (!isKnownTypeName(t.name, sym)) {
        errors.push(undefinedIn(t, sym, scope));
      } else if (t.name === "Stream" && scope !== ANSWER_SCOPE) {
        errors.push(misplacedStream(t));
      } else {
        checkTypeArity(t.name, t.args.length, t.pos, sym, errors);
        checkApplication(t, sym, typeParams, errors);
        refuseDecoderKey(t, sym, typeParams, errors);
      }
      const inside = scope === ANSWER_SCOPE ? EMPTY_SCOPE : scope;
      for (const a of t.args) resolveType(a, sym, errors, inside);
      return;
    }
    case "TypeRecord":
      for (const f of t.fields) resolveType(f.type, sym, errors, scope);
      return;
    case "TypeUnion":
      for (const v of t.variants) for (const p of v.payloads) resolveType(p, sym, errors, scope);
      return;
    case "TypeNominal":
    case "TypeRefinement":
      checkRefinement(t.refinement, t.inner, sym, typeParams, errors);
      resolveType(t.inner, sym, errors, scope);
      return;
  }
}

/** {@link resolveType} for an effect's `out=`, the one place a `Stream` is written. */
export function resolveAnswerType(t: TypeExpr, sym: SymbolTable, errors: KumikiError[]): void {
  const isStream = (t.kind === "TypeRef" || t.kind === "TypeApp") && t.name === "Stream";
  resolveType(t, sym, errors, isStream ? ANSWER_SCOPE : EMPTY_SCOPE);
}

function misplacedStream(t: TypeExpr): KumikiError {
  return {
    code: "E0252",
    kind: "misplaced-stream",
    message:
      `${typeToString(t)} is no type of a value: an effect's out= is written as one, alone, where ` +
      "the effect answers many times. Keep what its items add up to, such as a List(T) each .item adds to",
    pos: t.pos,
  };
}

// A key is stored as `entryKey` writes it, which keeps no `Decoder.Json(T)` check: a Decoder read
// back from a Map's keys or a Set is not the one put in, and handed on as a `decode` it decodes by
// none. A generic is reported where it is applied to a Decoder, unless its own body already keys by
// one, which is reported there.
function refuseDecoderKey(
  t: TypeExpr & { kind: "TypeApp" },
  sym: SymbolTable,
  typeParams: ReadonlySet<string>,
  errors: KumikiError[],
): void {
  if (t.name === "Map" || t.name === "Set") {
    const key = t.args[0];
    const held = key && heldDecoder(key, sym, typeParams);
    if (!key || !held) return;
    errors.push(decoderKeyError({ container: t.name, key, whole: held.whole }, key.pos));
    return;
  }
  const def = sym.types.get(t.name);
  if (!def || def.params.length === 0 || decoderKey(def.body, sym, new Set(def.params))) return;
  const found = decoderKey(t, sym, typeParams);
  if (found) errors.push(decoderKeyError(found, t.pos, t));
}

/** E0803 for a refinement in `t`, the type `place` checks a value by, that no walk of it reaches. */
export function checkNestedLowering(
  t: TypeExpr,
  place: string,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const { cut } = scanPositions(t, sym);
  if (cut === undefined) return;
  errors.push({
    code: "E0803",
    kind: "unimplemented-refinement",
    message: `Refinement inside ${place} is not enforced by the runtime: "${cut}" applies itself to a growing argument more than ${GENERIC_SELF_NESTING_LIMIT} levels deep`,
    pos,
  });
}

function checkRefinement(
  r: Refinement | undefined,
  inner: TypeExpr,
  sym: SymbolTable,
  typeParams: ReadonlySet<string>,
  errors: KumikiError[],
): void {
  if (!r) return;
  const base = refinedBase(inner, sym, typeParams);
  const problem = refinementProblem(r) ?? baseProblem(r, base);
  if (!problem) {
    checkNumberArgs(r, base, errors);
    return;
  }
  if (problem.kind === "unimplemented-refinement") {
    errors.push({
      code: "E0803",
      kind: "unimplemented-refinement",
      message: problem.message,
      pos: r.pos,
    });
    return;
  }
  errors.push({
    code: "E0804",
    kind: "refinement-args-invalid",
    message: problem.message,
    pos: r.pos,
  });
}

const isInt = (t: TypeExpr | null): boolean => t?.kind === "TypePrim" && t.name === "Int";

// A number argument over an `Int` stands for an `Int`, and so does a count over any base: the check
// is built from the number each literal was read as. A bound over an `Int` is judged as an `Int`
// literal is, by how it is written. A count is held to the safe range here, and one written with a
// point is E0804's, which refuses any argument that is no count. Over a `Float` a bound is a
// `Float`, which holds an approximation by nature. Over a type parameter it is judged where the
// generic is applied.
function checkNumberArgs(r: Refinement, base: TypeExpr | null, errors: KumikiError[]): void {
  const overInt = isInt(base);
  for (const n of r.numbers ?? []) {
    const problem = isCountArgument(r.pred, n.index)
      ? intLiteralPrecision(n, n.pos)
      : overInt
        ? intBoundProblem(r, n, "it is written over Int")
        : null;
    if (problem) errors.push(problem);
  }
}

/**
 * {@link checkNumberArgs} for a refinement an application puts over `Int`, once however often the
 * generic is applied: the literal is the definition's, reported where it is written.
 */
function checkAppliedNumberArgs(run: AppliedRun, r: Refinement): void {
  if (run.sym.appliedIntArgs.has(r)) return;
  run.sym.appliedIntArgs.add(r);
  // A count's refinement tests text, so over `Int` it is E0804 and never gets here.
  for (const n of r.numbers ?? []) {
    const problem = intBoundProblem(r, n, `${run.shown} applies it over Int`);
    if (problem) run.literals.push(problem);
  }
}

/**
 * The mistake in a bound that stands for an `Int`, judged as written: one written with a point is a
 * `Float` however it is read (E0201), and one with none outside the safe range is E0217's. `over`
 * says how the refinement comes to be over `Int`.
 */
function intBoundProblem(r: Refinement, n: RefinementNumber, over: string): KumikiError | null {
  if (isIntLiteral(n)) return intLiteralPrecision(n, n.pos);
  return {
    code: "E0201",
    kind: "type-mismatch",
    message: `Expected Int but got Float: argument ${n.index + 1} of refinement "${r.pred}" is ${n.raw}, written with a point, but ${over}`,
    pos: n.pos,
  };
}

/** The type a refinement over `inner` is written over, with each type parameter left opaque. */
function refinedBase(
  inner: TypeExpr,
  sym: SymbolTable,
  typeParams: ReadonlySet<string>,
): TypeExpr | null {
  return unaliasType(substituteType(inner, opaqueParams(typeParams, inner.pos)), sym);
}

/** {@link refinementBaseProblem} for `r` over `base`, as a checker problem. */
function baseProblem(r: Refinement, base: TypeExpr | null): RefinementProblem | undefined {
  const message = base ? refinementBaseProblem(r, base) : undefined;
  return message ? { kind: "refinement-args-invalid", message } : undefined;
}

/** Each of `params` mapped to the opaque type, so that nothing is concluded from it. */
function opaqueParams(params: Iterable<string>, pos: Pos): Map<string, TypeExpr> {
  return new Map([...params].map((p) => [p, unknownType(pos)]));
}

function checkApplication(
  app: TypeExpr & { kind: "TypeApp" },
  sym: SymbolTable,
  typeParams: ReadonlySet<string>,
  errors: KumikiError[],
): void {
  const def = sym.types.get(app.name);
  if (!def) return;
  const opaque = opaqueParams(typeParams, app.pos);
  const args = app.args.map((a) => substituteType(a, opaque));
  const unapplied = def.params.map(() => unknownType(app.pos));
  const run: AppliedRun = {
    shown: typeToString(app),
    sym,
    reported: new Map(),
    out: [],
    literals: [],
  };
  appliedBaseProblems(app.name, args, unapplied, run, { entered: null, from: null, walked: null });
  for (const message of run.out) {
    errors.push({ code: "E0804", kind: "refinement-args-invalid", message, pos: app.pos });
  }
  errors.push(...run.literals);
}

type AppliedRun = {
  readonly shown: string;
  readonly sym: SymbolTable;
  readonly reported: Map<Refinement, Set<string>>;
  readonly out: string[];
  /** Diagnostics at a definition's literal, for a refinement the application puts over `Int`. */
  readonly literals: KumikiError[];
};

type AppliedScope = {
  readonly entered: string | null;
  readonly from: AppliedScope | null;
  walked: WalkedApplication[] | null;
};

/** Whether `name` was entered on the way to `scope`. */
function hasEntered(scope: AppliedScope, name: string): boolean {
  for (let s: AppliedScope | null = scope; s; s = s.from) if (s.entered === name) return true;
  return false;
}

type WalkedApplication = {
  readonly name: string;
  readonly args: readonly TypeExpr[];
  readonly judged: readonly TypeExpr[];
};

function sameNodes(a: readonly TypeExpr[], b: readonly TypeExpr[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function readAlike(a: readonly TypeExpr[], b: readonly TypeExpr[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (x === undefined || y === undefined || typeKey(x) !== typeKey(y)) return false;
  }
  return true;
}

/** Whether `name` has been walked from `scope` with these very argument nodes. */
function walkedFrom(
  scope: AppliedScope,
  name: string,
  args: readonly TypeExpr[],
  judged: readonly TypeExpr[],
): boolean {
  if (!scope.walked) return false;
  for (const w of scope.walked) {
    if (w.name === name && sameNodes(w.args, args) && sameNodes(w.judged, judged)) return true;
  }
  return false;
}

/** Record `message` for `r`, unless `r` has already given it. */
function reportApplied(run: AppliedRun, r: Refinement, message: string): void {
  let given = run.reported.get(r);
  if (!given) {
    given = new Set();
    run.reported.set(r, given);
  }
  if (given.has(message)) return;
  given.add(message);
  run.out.push(message);
}

// A stack rather than a recursion: a chain of generics, each applying the one below, is as long
// as the program makes it. Work is pushed in reverse so the messages come out in depth-first order.
function appliedBaseProblems(
  name: string,
  args: readonly TypeExpr[],
  judged: readonly TypeExpr[],
  run: AppliedRun,
  scope: AppliedScope,
): void {
  const todo: AppliedWork[] = [{ kind: "enter", name, args, judged, scope }];
  for (let work = todo.pop(); work !== undefined; work = todo.pop()) {
    if (work.kind === "enter") enterApplied(work, run, todo);
    else walkApplied(work.t, work.at, run, todo);
  }
}

type AppliedWork =
  | {
      readonly kind: "enter";
      readonly name: string;
      readonly args: readonly TypeExpr[];
      readonly judged: readonly TypeExpr[];
      readonly scope: AppliedScope;
    }
  | { readonly kind: "walk"; readonly t: TypeExpr; readonly at: AppliedBody };

type AppliedBody = {
  readonly applied: ReadonlyMap<string, TypeExpr>;
  readonly before: ReadonlyMap<string, TypeExpr>;
  readonly inside: AppliedScope;
};

function enterApplied(
  work: AppliedWork & { kind: "enter" },
  run: AppliedRun,
  todo: AppliedWork[],
): void {
  const { name, scope } = work;
  const { sym } = run;
  const def = sym.types.get(name);
  if (!def || hasEntered(scope, name) || def.params.length !== work.args.length) return;
  const args = work.args.map((a) => forwardedHead(a, sym));
  const judged = work.judged.map((a) => forwardedHead(a, sym));
  // Arguments that read as the judged ones make every was/now pair below one type read twice,
  // which can never report, so the walk is not taken.
  if (readAlike(args, judged)) return;
  if (walkedFrom(scope, name, args, judged)) return;
  scope.walked ??= [];
  scope.walked.push({ name, args, judged });
  const at: AppliedBody = {
    applied: paramSubstitution(def.params, args),
    before: paramSubstitution(def.params, judged),
    inside: { entered: name, from: scope, walked: null },
  };
  todo.push({ kind: "walk", t: def.body, at });
}

function walkApplied(t: TypeExpr, at: AppliedBody, run: AppliedRun, todo: AppliedWork[]): void {
  const parts = (xs: readonly TypeExpr[]): void => {
    for (let i = xs.length - 1; i >= 0; i -= 1) {
      const x = xs[i];
      if (x) todo.push({ kind: "walk", t: x, at });
    }
  };
  switch (t.kind) {
    case "TypePrim":
    case "TypeRef":
      return;
    case "TypeApp": {
      parts(t.args);
      // Substituted whole, so that a parameter at the head leaves no application to enter
      // rather than naming a top-level generic.
      const nested = substituteType(t, at.applied);
      if (nested.kind === "TypeApp") {
        todo.push({
          kind: "enter",
          name: t.name,
          args: nested.args,
          judged: t.args.map((a) => substituteType(a, at.before)),
          scope: at.inside,
        });
      }
      return;
    }
    case "TypeRecord":
      parts(t.fields.map((f) => f.type));
      return;
    case "TypeUnion":
      parts(t.variants.flatMap((v) => v.payloads));
      return;
    case "TypeNominal":
    case "TypeRefinement": {
      const r = t.refinement;
      // A problem with the arguments is the definition's, reported there.
      if (r && !refinementProblem(r)) {
        const was = unaliasType(substituteType(t.inner, at.before), run.sym);
        const now = unaliasType(substituteType(t.inner, at.applied), run.sym);
        if (now && !(was && refinementBaseProblem(r, was))) {
          const over = `${run.shown} applies it over ${typeToString(now)}`;
          const message = refinementBaseProblem(r, now, over);
          if (message) reportApplied(run, r, message);
          else if (isInt(now) && !isInt(was)) checkAppliedNumberArgs(run, r);
        }
      }
      todo.push({ kind: "walk", t: t.inner, at });
      return;
    }
    default:
      assertNever(t);
  }
}

function checkTypeArity(
  name: string,
  given: number,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const arity = constructorArity(name, sym);
  // `Tuple` takes any number of arguments from two: no literal writes, and no pattern reads, one item.
  if (arity === null ? given >= 2 : arity === given) return;
  errors.push({
    code: "E0210",
    kind: "type-arity-mismatch",
    message:
      arity === null
        ? `Type "${name}" expects at least 2 type arguments but got ${given}`
        : `Type "${name}" expects ${arity} type argument(s) but got ${given}`,
    pos,
  });
}

type TypeScope = {
  readonly owner: string;
  readonly params: ReadonlySet<string>;
  /** The whole type the owner is defined as. */
  readonly body?: TypeExpr;
};

/** E0117 for `t`, which may be a union of one variant written without its `|`. */
function undefinedIn(
  t: TypeExpr & { kind: "TypeRef" | "TypeApp" },
  sym: SymbolTable,
  { owner, params, body }: TypeScope,
): KumikiError {
  const error = undefinedType(t.name, t.pos, sym, params);
  if (t !== body || error.didYouMean !== undefined || !/^[A-Z]/.test(t.name)) return error;
  const union = `\`type ${owner} = | ${typeToString(t)}\``;
  return { ...error, message: `${error.message} — a union of one variant is ${union}` };
}

const EMPTY_SCOPE: TypeScope = { owner: "", params: new Set() };
const ANSWER_SCOPE: TypeScope = { owner: "", params: new Set() };

const RESERVED_TYPE_MEANING: Readonly<Record<ReservedTypeReason, string>> = {
  primitive: "the primitive type",
  constructor: "the built-in type constructor",
  "runtime-supplied": "the standard library's",
};

export function checkTypeDef(def: TypeDef, sym: SymbolTable, errors: KumikiError[]): void {
  resolveType(def.body, sym, errors, {
    owner: def.name,
    params: new Set(def.params),
    body: def.body,
  });
}

/**
 * A program's own definition under a name that already means a primitive, a built-in constructor or
 * a runtime-supplied standard library type (E0231). It is reported from the program's definitions, not from
 * {@link checkTypeDef}, which also judges the standard library's own entries when a type reaches
 * them.
 */
export function reservedTypeName(def: TypeDef): KumikiError | null {
  const reason = reservedTypeReason(def.name);
  if (reason === undefined) return null;
  return {
    code: "E0231",
    kind: "reserved-type-name",
    message: `Type "${def.name}" collides with ${RESERVED_TYPE_MEANING[reason]} ${def.name}; uses of it never see this type`,
    pos: def.pos,
  };
}

/**
 * Whether a definition `t` names, directly or through the ones it names, has an error of its own:
 * one {@link checkTypeDef} reports, or an alias that resolves to itself (E0009).
 */
export function reachesBrokenDefinition(t: TypeExpr, sym: SymbolTable): boolean {
  const reached = new Map<string, TypeDef>();
  const todo: { t: TypeExpr; params: ReadonlySet<string> }[] = [{ t, params: EMPTY_SCOPE.params }];
  for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
    const { t: cur, params } = at;
    const inside = (parts: readonly TypeExpr[]) => {
      for (const p of parts) todo.push({ t: p, params });
    };
    switch (cur.kind) {
      case "TypePrim":
        break;
      case "TypeRef":
      case "TypeApp": {
        if (cur.kind === "TypeApp") inside(cur.args);
        const def = params.has(cur.name) ? undefined : sym.types.get(cur.name);
        if (!def || reached.has(def.name)) break;
        reached.set(def.name, def);
        todo.push({ t: def.body, params: new Set(def.params) });
        break;
      }
      case "TypeRecord":
        inside(cur.fields.map((f) => f.type));
        break;
      case "TypeUnion":
        inside(cur.variants.flatMap((v) => v.payloads));
        break;
      case "TypeNominal":
      case "TypeRefinement":
        inside([cur.inner]);
        break;
      default:
        assertNever(cur);
    }
  }
  // The look reports nothing, so a refinement it judges is left for the real check to report.
  const looked: SymbolTable = { ...sym, appliedIntArgs: new WeakSet() };
  const scratch: KumikiError[] = [];
  for (const def of reached.values()) checkTypeDef(def, looked, scratch);
  return scratch.length > 0 || [...reached.values()].some(aliasCycleFinder(sym));
}

/** Whether following alias targets from a definition comes back round, each one walked once. */
function aliasCycleFinder(sym: SymbolTable): (def: TypeDef) => boolean {
  const typeOf = (name: string): TypeDef | undefined => sym.types.get(name);
  const forwarded = forwardedParams(typeOf, "through");
  const settled = new Set<string>();
  return (start) => {
    const path = new Set<string>();
    for (let d = typeOf(start.name); d !== undefined && !settled.has(d.name); ) {
      if (path.has(d.name)) return true;
      path.add(d.name);
      const edge = aliasTarget(d, typeOf, forwarded);
      d = edge ? typeOf(edge.to) : undefined;
    }
    for (const name of path) settled.add(name);
    return false;
  };
}
