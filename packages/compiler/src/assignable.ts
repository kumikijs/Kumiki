import type { Pos, Refinement, TypeDef, TypeExpr } from "./ast.ts";
import { forwardedParams, type NominalReading } from "./def-graph.ts";
import {
  BUILTIN_TYPE_CONSTRUCTORS,
  isTypeConstructor,
  ONE_OR_MANY,
  STREAM,
} from "./stdlib-types.ts";

/** The slice of the checker's symbol table the type relation needs. */
export type TypeEnv = { types: ReadonlyMap<string, TypeDef> };

export const unknownType = (pos: Pos): TypeExpr => ({ kind: "TypeRef", name: "?", pos });

export const isUndecided = (t: TypeExpr): boolean => t.kind === "TypeRef" && t.name === "?";

/**
 * True when nothing can be concluded about `t`: it is absent, a bare name that is no type, or a
 * name that is no type constructor applied to arguments.
 */
export function isOpaque(t: TypeExpr | null, env: TypeEnv): boolean {
  const u = unaliasType(t, env);
  return u === null || u.kind === "TypeRef";
}

export function unaliasType(t: TypeExpr | null, env: TypeEnv): TypeExpr | null {
  return followChain(t, newWalk(env), null);
}

/**
 * The refinements on a type's own chain (not its positions), base outward: the order a failed
 * predicate is named in.
 */
export function refinementsOf(t: TypeExpr, env: TypeEnv): Refinement[] {
  const outermostFirst: Refinement[] = [];
  followChain(t, newWalk(env), outermostFirst);
  return outermostFirst.reverse();
}

type ArgOrigins = WeakMap<TypeExpr, ReadonlySet<string>>;

type Walk = {
  readonly env: TypeEnv;
  readonly origins: ArgOrigins;
  readonly facts: TableFacts;
};

type Forwarded = Readonly<Record<NominalReading, (def: TypeDef) => number | null>>;

type TableFacts = {
  readonly forwarded: Forwarded;
  // Each name's normal form: a chain is followed once, not once per `where` judged over it.
  readonly normal: Map<string, TypeExpr | null>;
};

const factsOf = perTable((env): TableFacts => {
  const lookup = (name: string) => env.types.get(name);
  return {
    forwarded: {
      through: forwardedParams(lookup, "through"),
      stop: forwardedParams(lookup, "stop"),
    },
    normal: new Map(),
  };
});

function newWalk(env: TypeEnv): Walk {
  return { env, origins: new WeakMap(), facts: factsOf(env) };
}

// Copied only once shared, so a walk down a chain of aliases stays linear in its length.
class Guard {
  private names: ReadonlySet<string>;
  private own: Set<string> | null = null;

  constructor(names: ReadonlySet<string>) {
    this.names = names;
  }

  has(name: string): boolean {
    return this.names.has(name);
  }

  /** The names in force, handed to the caller to keep: the next entry copies them first. */
  share(): ReadonlySet<string> {
    this.own = null;
    return this.names;
  }

  readAs(t: TypeExpr, origins: ArgOrigins): void {
    const recorded = origins.get(t);
    if (recorded === undefined) return;
    this.names = recorded;
    this.own = null;
  }

  enter(name: string): void {
    if (this.own === null) {
      this.own = new Set(this.names);
      this.names = this.own;
    }
    this.own.add(name);
  }
}

export function forwardedHead(t: TypeExpr, env: TypeEnv): TypeExpr {
  // Asked of every argument a walk substitutes: one that is no application
  // is answered before the table is looked up.
  if (t.kind !== "TypeApp") return t;
  const { forwarded } = factsOf(env);
  let cur: TypeExpr = t;
  for (;;) {
    if (cur.kind !== "TypeApp") return cur;
    const def = env.types.get(cur.name);
    if (!def) return cur;
    const arg = forwardedArg(cur, def, forwarded.through);
    if (!arg) return cur;
    cur = arg;
  }
}

function applyDef(
  t: TypeExpr & { kind: "TypeRef" | "TypeApp" },
  def: TypeDef,
  guard: Guard,
  origins: ArgOrigins,
): TypeExpr {
  if (t.kind === "TypeRef") return def.body;
  const seen = guard.share();
  const sub = new Map<string, TypeExpr>();
  def.params.forEach((p, i) => {
    const arg = t.args[i];
    if (!arg) return;
    const copy = { ...arg };
    origins.set(copy, origins.get(arg) ?? seen);
    sub.set(p, copy);
  });
  return substituteType(def.body, sub);
}

function forwardedArg(
  t: TypeExpr & { kind: "TypeRef" | "TypeApp" },
  def: TypeDef,
  forwarded: (def: TypeDef) => number | null,
): TypeExpr | null {
  if (t.kind !== "TypeApp") return null;
  const i = forwarded(def);
  return i === null ? null : (t.args[i] ?? null);
}

// A loop rather than a recursion: nothing bounds how many definitions a chain passes through, so
// recursing once per step would overflow the stack on a chain the parser accepts.
function followChain(
  t: TypeExpr | null,
  walk: Walk,
  predicates: Refinement[] | null,
): TypeExpr | null {
  const { normal } = walk.facts;
  const named: string[] = [];
  const settle = (form: TypeExpr | null): TypeExpr | null => {
    for (const name of named) normal.set(name, form);
    return form;
  };
  const guard = new Guard(new Set());
  let cur = t;
  for (;;) {
    if (!cur) return settle(null);
    guard.readAs(cur, walk.origins);
    if (cur.kind === "TypeNominal" || cur.kind === "TypeRefinement") {
      if (predicates && cur.refinement) predicates.push(cur.refinement);
      cur = cur.inner;
      continue;
    }
    if (cur.kind !== "TypeRef" && cur.kind !== "TypeApp") return settle(cur);
    const def = walk.env.types.get(cur.name);
    // Arguments to a name that is no type constructor describe nothing to compare against, and no
    // value has the type `Stream`, which is reported where it is written for one.
    if (!def) {
      return settle(
        cur.kind === "TypeApp" && (cur.name === STREAM || !isKnownTypeName(cur.name, walk.env))
          ? { kind: "TypeRef", name: cur.name, pos: cur.pos }
          : cur,
      );
    }
    if (guard.has(cur.name)) return settle(null);
    if (!predicates) {
      if (cur.kind === "TypeRef") {
        if (normal.has(cur.name)) return settle(normal.get(cur.name) ?? null);
        named.push(cur.name);
      }
      const arg = forwardedArg(cur, def, walk.facts.forwarded.through);
      if (arg) {
        cur = arg;
        continue;
      }
    }
    const name = cur.name;
    cur = applyDef(cur, def, guard, walk.origins);
    guard.enter(name);
  }
}

function bareType(t: TypeExpr): TypeExpr {
  let cur = t;
  while (cur.kind === "TypeRefinement") cur = cur.inner;
  return cur;
}

function nominalDecl(
  t: TypeExpr | null,
  outer: ReadonlySet<string>,
  walk: Walk,
): { readonly name: string; readonly over: TypeExpr } | null {
  // A loop: nothing bounds how many definitions a chain passes through.
  const guard = new Guard(outer);
  let cur = t;
  for (;;) {
    if (!cur) return null;
    guard.readAs(cur, walk.origins);
    if (cur.kind === "TypeRefinement") {
      cur = cur.inner;
      continue;
    }
    if (cur.kind !== "TypeRef" && cur.kind !== "TypeApp") return null;
    if (guard.has(cur.name)) return null;
    const def = walk.env.types.get(cur.name);
    if (!def) return null;
    const arg = forwardedArg(cur, def, walk.facts.forwarded.stop);
    if (arg) {
      cur = arg;
      continue;
    }
    const body = applyDef(cur, def, guard, walk.origins);
    const bare = bareType(body);
    if (bare.kind === "TypeNominal") return { name: cur.name, over: bare.inner };
    guard.enter(cur.name);
    cur = body;
  }
}

function nominalChain(t: TypeExpr | null, env: TypeEnv): string[] {
  const chain: string[] = [];
  const walk = newWalk(env);
  let cur = t;
  for (;;) {
    const decl = nominalDecl(cur, new Set(chain), walk);
    if (decl === null) return chain;
    chain.push(decl.name);
    if (chain.length > NOMINAL_CHAIN_LIMIT) return [];
    cur = decl.over;
  }
}

/** Whether `t` is declared as the nominal type `name`, itself or over it. */
export function carriesNominal(t: TypeExpr, name: string, env: TypeEnv): boolean {
  return nominalChain(t, env).includes(name);
}

/** How many nominal names `nominalChain` lists before it stops and answers "cannot tell". */
const NOMINAL_CHAIN_LIMIT = 4096;

export function nominallyComparable(a: TypeExpr | null, b: TypeExpr | null, env: TypeEnv): boolean {
  const [an, bn] = [nominalChain(a, env), nominalChain(b, env)];
  const [aName, bName] = [an[0], bn[0]];
  if (aName === undefined || bName === undefined) return true;
  return an.includes(bName) || bn.includes(aName);
}

export function paramSubstitution(params: string[], args: TypeExpr[]): Map<string, TypeExpr> {
  const sub = new Map<string, TypeExpr>();
  params.forEach((p, i) => {
    const a = args[i];
    if (a) sub.set(p, a);
  });
  return sub;
}

export function substituteType(t: TypeExpr, sub: ReadonlyMap<string, TypeExpr>): TypeExpr {
  switch (t.kind) {
    case "TypeRef":
      return sub.get(t.name) ?? t;
    case "TypeApp":
      // A parameter takes no arguments (E0210 where written); left in place, the head
      // would resolve against a top-level type that shares the parameter's name.
      if (sub.has(t.name)) return unknownType(t.pos);
      return { ...t, args: t.args.map((a) => substituteType(a, sub)) };
    case "TypeRecord":
      return {
        ...t,
        fields: t.fields.map((f) => ({ ...f, type: substituteType(f.type, sub) })),
      };
    case "TypeUnion":
      return {
        ...t,
        variants: t.variants.map((v) => ({
          ...v,
          payloads: v.payloads.map((p) => substituteType(p, sub)),
        })),
      };
    case "TypeNominal":
    case "TypeRefinement":
      return { ...t, inner: substituteType(t.inner, sub) };
    default:
      return t;
  }
}

export function recordFieldType(
  rec: TypeExpr & { kind: "TypeRecord" },
  name: string,
): TypeExpr | null {
  return rec.fields.find((f) => f.name === name)?.type ?? null;
}

/** The place an index into the unaliased `base` names — a List's element, a Map's value — or `null` (a Set has members, not places). */
export function indexPlaceType(base: TypeExpr | null): TypeExpr | null {
  if (base?.kind !== "TypeApp") return null;
  if (base.name === "List") return base.args[0] ?? null;
  if (base.name === "Map") return base.args[1] ?? null;
  return null;
}

export function elementType(t: TypeExpr | null, env: TypeEnv): TypeExpr | null {
  const u = unaliasType(t, env);
  if (u?.kind !== "TypeApp") return null;
  if (u.name === "List" || u.name === "Set") return u.args[0] ?? null;
  return null;
}

/**
 * A tag a value was written as, with the types of its payloads: `Ok`, `Some([1, 2])`. Kept on the
 * `Option` / `Result` the checker reads such a value as when a union of the program's own
 * declares the same tag, since then the value is that union's too.
 */
export type WrittenVariant = { readonly tag: string; readonly payloads: readonly TypeExpr[] };

const writtenAs = new WeakMap<TypeExpr, readonly WrittenVariant[]>();

/** `t`, read also as the variants it may have been written as. */
export function asWritten(t: TypeExpr, variants: readonly WrittenVariant[]): TypeExpr {
  writtenAs.set(t, variants);
  return t;
}

/** The variants a value of type `t` may have been written as, when it lands in a union. */
export function writtenVariants(t: TypeExpr | null): readonly WrittenVariant[] | undefined {
  return t === null ? undefined : writtenAs.get(t);
}

/** Whether `t`, or a type written inside it, is read as the variants it may have been written as. */
function readsAsWritten(t: TypeExpr): boolean {
  let found = false;
  eachPart(t, (part) => {
    found ||= writtenAs.has(part);
  });
  return found;
}

const joinedFrom = new WeakMap<TypeExpr, readonly [TypeExpr, TypeExpr]>();

/** `t`, the type a value of `a` or of `b` is read as, where JSON writes the two in different forms. */
export function asJoined(t: TypeExpr, types: readonly [a: TypeExpr, b: TypeExpr]): TypeExpr {
  joinedFrom.set(t, types);
  return t;
}

/** Two types a value of type `t` may be of, where JSON writes the one in another form than the other. */
export function joinedTypes(t: TypeExpr): readonly [TypeExpr, TypeExpr] | undefined {
  return joinedFrom.get(t);
}

const widensTo: ReadonlyMap<string, ReadonlySet<string>> = new Map([["Int", new Set(["Float"])]]);

/**
 * What comparing two types answers: `unproven` when it found no mismatch but stopped following a
 * pair of growing generics at {@link REENTRY_LIMIT}, past which there may be one.
 */
export type Relation = "holds" | "fails" | "unproven";

export function relationOf(
  actual: TypeExpr | null,
  declared: TypeExpr | null,
  env: TypeEnv,
): Relation {
  const reentries = new Map<string, number>();
  const path = { met: new Set<string>(), unfolded: new Map<string, number>(), reentries };
  if (!relate(actual, declared, env, path)) return "fails";
  return [...reentries.values()].some((n) => n > REENTRY_LIMIT) ? "unproven" : "holds";
}

/** Whether no mismatch was found. `unproven` is assignable too, and `fits` is what reports it. */
export const assignable = (
  actual: TypeExpr | null,
  declared: TypeExpr | null,
  env: TypeEnv,
): boolean => relationOf(actual, declared, env) !== "fails";

// A comparison is one conjunction: the first part that does not fit fails all of it. So `met`, every
// pair compared so far and keyed on the types as written, answers yes for a pair met again wherever
// it was met, and the work grows with the pairs and not with the paths to them. The pairs are finite
// for a regular recursive type. A generic that nests its argument deeper at each level (`G` against an identically shaped `H`, with
// `type G(T) = Leaf(T) | Node(G(List(T)))`) writes a new pair at every level, so for a pair of heads
// that applies such a generic, `unfolded` keeps the size it was last entered at on the way down. A
// re-entry that grew counts against its pair of heads in `reentries`, which the whole comparison
// shares, and past `REENTRY_LIMIT` such a re-entry answers yes, as a repeated pair does, and leaves
// the comparison `unproven`.
type Path = {
  readonly met: Set<string>;
  readonly unfolded: ReadonlyMap<string, number>;
  readonly reentries: Map<string, number>;
};

/** How many re-entries that grew one pair of heads may make in one comparison. */
export const REENTRY_LIMIT = 64;

function relate(
  actual: TypeExpr | null,
  declared: TypeExpr | null,
  env: TypeEnv,
  path: Path,
): boolean {
  // A type read as the variants it was written as reads the same as one that is not, so its pair is
  // compared each time. It is a literal's, and no part of a literal is the literal again.
  if (actual !== null && declared !== null && !readsAsWritten(actual)) {
    const [from, to] = [typeToString(actual), typeToString(declared)];
    const key = `${from} ⇒ ${to}`;
    if (from === to || path.met.has(key)) return true;
    path.met.add(key);
  }
  const required = nominalDecl(declared, new Set(), newWalk(env))?.name;
  if (required !== undefined) {
    const declaredAs = nominalChain(actual, env);
    if (declaredAs.length > 0 && !declaredAs.includes(required)) return false;
  }
  if (actual?.kind === "TypeApp" && declared?.kind === "TypeApp") {
    const uses = sharedGeneric(actual, declared, env);
    if (uses) {
      const [as, ds] = [actual.args, declared.args];
      return uses.every((use, i) => relateArgument(use, as[i] ?? null, ds[i] ?? null, env, path));
    }
  }
  const heads = nestingHeads(actual, declared, env);
  if (heads !== null) {
    const size = typeSize(actual) + typeSize(declared);
    const last = path.unfolded.get(heads);
    if (last !== undefined && size > last) {
      const spent = (path.reentries.get(heads) ?? 0) + 1;
      path.reentries.set(heads, spent);
      if (spent > REENTRY_LIMIT) return true;
    }
    path = { ...path, unfolded: new Map(path.unfolded).set(heads, size) };
  }
  const a = unaliasType(actual, env);
  const d = unaliasType(declared, env);
  if (a === null || d === null) return true;
  if (a.kind === "TypeRef" || d.kind === "TypeRef") return true;
  const held = heldBeside(a, d);
  if (held) return relate(actual, held, env, path);

  switch (d.kind) {
    case "TypePrim":
      if (a.kind !== "TypePrim") return false;
      if (a.name === d.name) return true;
      return widensTo.get(a.name)?.has(d.name) ?? false;

    case "TypeApp": {
      if (a.kind !== "TypeApp" || a.name !== d.name) return false;
      // A short `List` / `Map` / generic is already E0210, so a missing argument agrees below;
      // `Tuple` takes any number of arguments, and a different number is a different type.
      if (d.name === "Tuple" && a.args.length !== d.args.length) return false;
      return d.args.every((darg, i) => {
        const aarg = a.args[i];
        return aarg === undefined || relate(aarg, darg, env, path);
      });
    }

    case "TypeRecord": {
      if (a.kind !== "TypeRecord") return false;
      for (const f of d.fields) {
        const got = recordFieldType(a, f.name);
        if (got === null) return false;
        if (!relate(got, f.type, env, path)) return false;
      }
      return a.fields.every((f) => recordFieldType(d, f.name) !== null);
    }

    case "TypeUnion": {
      const written = writtenAs.get(a);
      if (written) return written.every((w) => unionHolds(d, w, env, path));
      if (a.kind !== "TypeUnion") return false;
      return a.variants.every((av) => {
        const dv = d.variants.find((v) => v.name === av.name);
        if (!dv || dv.payloads.length !== av.payloads.length) return false;
        return av.payloads.every((p, i) => relate(p, dv.payloads[i] ?? null, env, path));
      });
    }

    default:
      return true;
  }
}

/**
 * Of a place of type `d` that takes one value or a list of them, the type a value of type `a` is
 * held to there; `undefined` where `d` is any other type, and where `a` is such a place's own type.
 */
export function heldBeside(a: TypeExpr | null, d: TypeExpr): TypeExpr | undefined {
  if (d.kind !== "TypeApp" || d.name !== ONE_OR_MANY) return undefined;
  const of = a?.kind === "TypeApp" ? a.name : undefined;
  if (of === ONE_OR_MANY) return undefined;
  return of === "List" ? { ...d, name: "List" } : d.args[0];
}

// A variant holds a value written as its tag when it has as many payloads and each one written fits.
// A payload left to a generic's parameter fits anything while the parameter is undecided (`?`); an
// applied type such as `Box(Int)` has substituted it before the value is checked.
function unionHolds(
  union: TypeExpr & { kind: "TypeUnion" },
  written: WrittenVariant,
  env: TypeEnv,
  path: Path,
): boolean {
  const v = union.variants.find((x) => x.name === written.tag);
  if (!v || v.payloads.length !== written.payloads.length) return false;
  return written.payloads.every((p, i) => relate(p, v.payloads[i] ?? null, env, path));
}

/**
 * How comparing two applications of one generic reads an argument, as unfolding both bodies would:
 * `unread` when no comparison reaches the parameter (it is not named, or only as an argument the
 * applied generic, its own recursion included, leaves `unread`); `normal` where the parameter is
 * itself a `nominal`'s inner type, compared past every nominal the argument has; `written`, nominal
 * identity included, everywhere else. The strictest reading wins.
 */
type ArgumentUse = "unread" | "normal" | "written";

const STRICTNESS: Readonly<Record<ArgumentUse, number>> = { unread: 0, normal: 1, written: 2 };

/** The strictest of `reads`, or `unread` when there are none. */
const strictest = (reads: readonly ArgumentUse[]): ArgumentUse =>
  reads.reduce<ArgumentUse>((a, b) => (STRICTNESS[b] > STRICTNESS[a] ? b : a), "unread");

function relateArgument(
  use: ArgumentUse,
  actual: TypeExpr | null,
  declared: TypeExpr | null,
  env: TypeEnv,
  path: Path,
): boolean {
  switch (use) {
    case "unread":
      return true;
    case "normal":
      return relate(unaliasType(actual, env), unaliasType(declared, env), env, path);
    case "written":
      return relate(actual, declared, env, path);
  }
}

// A generic applied to the wrong number of arguments is E0210's, and is unfolded like any other.
function sharedGeneric(
  actual: TypeExpr & { kind: "TypeApp" },
  declared: TypeExpr & { kind: "TypeApp" },
  env: TypeEnv,
): readonly ArgumentUse[] | null {
  if (actual.name !== declared.name || !isGenericApplication(actual, env)) return null;
  const uses = argumentUsesIn(env).get(actual.name);
  if (!uses || actual.args.length !== uses.length || declared.args.length !== uses.length) {
    return null;
  }
  return uses;
}

function isGenericApplication(t: TypeExpr | null, env: TypeEnv): boolean {
  return t?.kind === "TypeApp" && (env.types.get(t.name)?.params.length ?? 0) > 0;
}

/** The key of the two heads, when either side applies a generic that nests its argument deeper. */
function nestingHeads(
  actual: TypeExpr | null,
  declared: TypeExpr | null,
  env: TypeEnv,
): string | null {
  const nesting = nestingGenericsIn(env);
  const nests = (t: TypeExpr | null) => t?.kind === "TypeApp" && nesting.has(t.name);
  return nests(actual) || nests(declared) ? `${headName(actual)} ⇒ ${headName(declared)}` : null;
}

// A structural type is keyed on its kind, after a `#` that no type name can start with.
function headName(t: TypeExpr | null): string {
  if (t === null) return "";
  return t.kind === "TypeRef" || t.kind === "TypeApp" ? t.name : `#${t.kind}`;
}

export function typeSize(t: TypeExpr | null): number {
  if (t === null) return 0;
  switch (t.kind) {
    case "TypePrim":
    case "TypeRef":
      return 1;
    case "TypeApp":
      return t.args.reduce((n, a) => n + typeSize(a), 1);
    case "TypeRecord":
      return t.fields.reduce((n, f) => n + typeSize(f.type), 1);
    case "TypeUnion":
      return t.variants.reduce((n, v) => v.payloads.reduce((m, p) => m + typeSize(p), n), 1);
    case "TypeNominal":
    case "TypeRefinement":
      return 1 + typeSize(t.inner);
  }
}

/** `build`, run once for each symbol table and kept for as long as the table lives. */
export function perTable<T>(build: (env: TypeEnv) => T): (env: TypeEnv) => T {
  const built = new WeakMap<TypeEnv["types"], T>();
  return (env) => {
    const kept = built.get(env.types);
    if (kept !== undefined) return kept;
    const value = build(env);
    built.set(env.types, value);
    return value;
  };
}

// The least fixed point, passing over every generic until nothing changes: every answer starts
// `unread` and is only ever joined with a stricter one, which keeps a parameter that is only handed
// back into the recursion `unread`, as the co-inductive guard answers when bodies unfold.
const argumentUsesIn = perTable((env): ReadonlyMap<string, readonly ArgumentUse[]> => {
  const { stop, through } = factsOf(env).forwarded;
  const generics = [...env.types.values()].filter((d) => d.params.length > 0);
  const uses = new Map<string, readonly ArgumentUse[]>(
    generics.map((d) => [d.name, d.params.map((): ArgumentUse => "unread")]),
  );

  const readOf = (t: TypeExpr, p: string, as: ArgumentUse): ArgumentUse => {
    switch (t.kind) {
      case "TypeRef":
        return t.name === p ? as : "unread";
      case "TypePrim":
        return "unread";
      case "TypeRecord":
        return strictest(t.fields.map((f) => readOf(f.type, p, "written")));
      case "TypeUnion":
        return strictest(t.variants.flatMap((v) => v.payloads.map((x) => readOf(x, p, "written"))));
      // An inline `nominal` declares no name, so no nominal check reads it.
      case "TypeNominal":
        return readOf(t.inner, p, "normal");
      case "TypeRefinement":
        return readOf(t.inner, p, as);
      case "TypeApp": {
        const def = env.types.get(t.name);
        if (!def) return strictest(t.args.map((a) => readOf(a, p, "written")));
        const own = uses.get(def.name);
        if (!own) return "unread";
        const handed = as === "normal" ? through(def) : null;
        if (handed !== null) {
          const arg = t.args[handed];
          return arg ? readOf(arg, p, "normal") : "unread";
        }
        return strictest(
          t.args.map((a, i) => {
            const use = own[i] ?? "unread";
            return use === "unread" ? "unread" : readOf(a, p, use);
          }),
        );
      }
    }
  };

  // The nominal check reads an argument a generic hands straight back with no `nominal` on the way.
  const classify = (d: TypeDef): readonly ArgumentUse[] => {
    const handed = stop(d);
    if (handed !== null) return d.params.map((_, i) => (i === handed ? "written" : "unread"));
    return d.params.map((p) => readOf(d.body, p, "normal"));
  };

  let changed = true;
  while (changed) {
    changed = false;
    for (const d of generics) {
      const prev = uses.get(d.name) ?? [];
      const next = classify(d).map((u, i) => strictest([u, prev[i] ?? "unread"]));
      if (next.every((u, i) => u === prev[i])) continue;
      uses.set(d.name, next);
      changed = true;
    }
  }
  return uses;
});

/**
 * The generics that nest an argument deeper at each level: following where each parameter is
 * handed, through the generics its body applies, leads back to a parameter it started from, at
 * least once inside a larger argument (`Node(G(List(T)))`). Comparing any other generics reaches
 * finitely many pairs as written, which `met` ends.
 */
export const nestingGenericsIn = perTable((env): ReadonlySet<string> => {
  const generics = [...env.types.values()].filter((d) => d.params.length > 0);
  // One node for each parameter of each generic, numbered on from the generic's first.
  const first = new Map<string, number>();
  const owner: string[] = [];
  for (const d of generics) {
    first.set(d.name, owner.length);
    owner.push(...d.params.map(() => d.name));
  }
  const ahead: number[][] = owner.map(() => []);
  const behind: number[][] = owner.map(() => []);
  const deeper: [from: number, to: number][] = [];
  for (const d of generics) {
    const base = first.get(d.name) ?? 0;
    eachPart(d.body, (t) => {
      if (t.kind !== "TypeApp" || d.params.includes(t.name)) return;
      const callee = env.types.get(t.name);
      const to = first.get(t.name);
      if (!callee || to === undefined) return;
      t.args.slice(0, callee.params.length).forEach((arg, j) => {
        const named = new Set<string>();
        eachPart(arg, (x) => {
          if (x.kind === "TypeRef") named.add(x.name);
        });
        d.params.forEach((p, i) => {
          if (!named.has(p)) return;
          ahead[base + i]?.push(to + j);
          behind[to + j]?.push(base + i);
          if (arg.kind !== "TypeRef") deeper.push([base + i, to + j]);
        });
      });
    });
  }

  // Kosaraju: the order the nodes finish in along `ahead`, then one component per tree along
  // `behind`, latest finished first. An edge that nests deeper inside one component is on a cycle.
  const finished: number[] = [];
  const seen = new Set<number>();
  for (let root = 0; root < owner.length; root++) {
    if (seen.has(root)) continue;
    seen.add(root);
    const stack = [{ node: root, edge: 0 }];
    for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
      const next = ahead[top.node]?.[top.edge++];
      if (next === undefined) {
        finished.push(top.node);
        stack.pop();
      } else if (!seen.has(next)) {
        seen.add(next);
        stack.push({ node: next, edge: 0 });
      }
    }
  }
  const component = new Map<number, number>();
  for (const root of finished.reverse()) {
    if (component.has(root)) continue;
    component.set(root, root);
    const todo = [root];
    for (let n = todo.pop(); n !== undefined; n = todo.pop()) {
      for (const m of behind[n] ?? []) {
        if (component.has(m)) continue;
        component.set(m, root);
        todo.push(m);
      }
    }
  }
  const cyclic = new Set(
    deeper.filter(([u, v]) => component.get(u) === component.get(v)).map(([u]) => component.get(u)),
  );
  return new Set(owner.filter((_, n) => cyclic.has(component.get(n))));
});

/** Calls `visit` on `t` and on every type written inside it. */
function eachPart(t: TypeExpr, visit: (part: TypeExpr) => void): void {
  visit(t);
  switch (t.kind) {
    case "TypeApp":
      for (const a of t.args) eachPart(a, visit);
      break;
    case "TypeRecord":
      for (const f of t.fields) eachPart(f.type, visit);
      break;
    case "TypeUnion":
      for (const v of t.variants) for (const x of v.payloads) eachPart(x, visit);
      break;
    case "TypeNominal":
    case "TypeRefinement":
      eachPart(t.inner, visit);
      break;
    default:
      break;
  }
}

export function typeToString(t: TypeExpr): string {
  switch (t.kind) {
    case "TypePrim":
      return t.name;
    case "TypeRef":
      return t.name;
    case "TypeApp":
      if (t.name === ONE_OR_MANY)
        return t.args.map((a) => `${typeToString(a)} or List(${typeToString(a)})`).join();
      return t.args.length === 0 ? t.name : `${t.name}(${t.args.map(typeToString).join(", ")})`;
    case "TypeRecord":
      return `{${t.fields.map((f) => `${f.name}: ${typeToString(f.type)}`).join(", ")}}`;
    case "TypeUnion":
      return t.variants
        .map((v) =>
          v.payloads.length === 0
            ? v.name
            : `${v.name}(${v.payloads.map(typeToString).join(", ")})`,
        )
        .join(" | ");
    case "TypeNominal":
      return `nominal ${typeToString(t.inner)}`;
    case "TypeRefinement":
      return typeToString(t.inner);
  }
}

/** Does `name` name a type at all — a definition, or a built-in constructor? */
export function isKnownTypeName(name: string, env: TypeEnv): boolean {
  return env.types.has(name) || isTypeConstructor(name);
}

export function constructorArity(name: string, env: TypeEnv): number | null {
  const def = env.types.get(name);
  if (def) return def.params.length;
  if (name === ONE_OR_MANY) return 1;
  return BUILTIN_TYPE_CONSTRUCTORS.get(name) ?? null;
}
