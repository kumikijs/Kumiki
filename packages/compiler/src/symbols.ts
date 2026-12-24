import { paramSubstitution, substituteType, unknownType } from "./assignable.ts";
import type { Def, Program, TypeDef, TypeExpr } from "./ast.ts";
import { assertNever } from "./ast.ts";
import { QUALIFIED_CALL_NAMESPACES } from "./builtin-calls.ts";
import {
  BUILTIN_TYPE_CONSTRUCTORS,
  BUILTIN_UNION_PAYLOADS,
  BUILTIN_UNION_TAGS,
  isReservedTypeName,
  STDLIB_TYPES,
  typeCandidates,
} from "./stdlib-types.ts";

// Codegen builds a variant from any spelling, so this set is the whole difference
// between a constructor and a record nothing reads. The checker and `kumiki fix`
// both read it, so the name a diagnostic suggests is the one `fix` writes.
export function constructorTags(program: Program): string[] {
  const tags = new Set(unionsByTag([...program.defs, ...STDLIB_TYPES]).keys());
  for (const builtin of BUILTIN_UNION_TAGS.values()) for (const tag of builtin) tags.add(tag);
  return [...tags];
}

/** The names that written alone are a value and no type: the tags with no payload that no type shares. */
export function valueNames(program: Program): ReadonlySet<string> {
  const names = new Set<string>();
  for (const payloads of BUILTIN_UNION_PAYLOADS.values()) {
    for (const [tag, payload] of payloads) if (payload === null) names.add(tag);
  }
  forEachVariant([...program.defs, ...STDLIB_TYPES], (variant) => {
    if (variant.payloads.length === 0) names.add(variant.name);
  });
  for (const type of typeCandidates(typeNames(program))) names.delete(type);
  return names;
}

const typeNames = (program: Program): string[] =>
  program.defs.filter((d) => d.kind === "TypeDef").map((d) => d.name);

// The call namespaces are included although the parser reads their members as
// calls: a misspelt one is exactly the name whose closest candidate is that namespace.
export function qualifierCandidates(program: Program): string[] {
  return [
    ...constructorTags(program),
    ...QUALIFIED_CALL_NAMESPACES,
    ...typeCandidates(typeNames(program)),
  ];
}

/** The unions `defs` write, by each tag they declare. */
export function unionsByTag(defs: readonly Def[]): Map<string, TypeExpr[]> {
  const unions = new Map<string, TypeExpr[]>();
  forEachVariant(defs, ({ name }, union) => {
    unions.set(name, [...(unions.get(name) ?? []), union]);
  });
  return unions;
}

type TypeUnion = TypeExpr & { kind: "TypeUnion" };

/**
 * Visits each variant of the unions `defs` write. A union is a union wherever it is written — a
 * `type` body, or the type of a slot, a fn's parameter or result, an effect, a tile's `in=` or a
 * property test's `for-all` — and at any depth inside one. Each is given as the type a value of it
 * is read as: the `type` by name where the union is its whole body, its parameters undecided, and
 * the union itself anywhere else.
 */
function forEachVariant(
  defs: readonly Def[],
  visit: (variant: TypeUnion["variants"][number], union: TypeExpr) => void,
): void {
  const add = (union: TypeExpr, t: TypeUnion): void => {
    for (const v of t.variants) {
      visit(v, union);
      for (const p of v.payloads) walk(p);
    }
  };
  const walk = (t: TypeExpr): void => {
    switch (t.kind) {
      case "TypeUnion":
        add(t, t);
        return;
      case "TypeApp":
        for (const a of t.args) walk(a);
        return;
      case "TypeRecord":
        for (const f of t.fields) walk(f.type);
        return;
      case "TypeNominal":
      case "TypeRefinement":
        walk(t.inner);
        return;
      case "TypePrim":
      case "TypeRef":
        return;
      default:
        assertNever(t);
    }
  };
  for (const def of defs) {
    if (def.kind !== "TypeDef") {
      for (const t of typesWrittenIn(def)) walk(t);
      continue;
    }
    const open = def.params.map(() => unknownType(def.pos));
    const body = substituteType(def.body, paramSubstitution(def.params, open));
    if (body.kind !== "TypeUnion") walk(body);
    else if (open.length === 0) add({ kind: "TypeRef", name: def.name, pos: def.pos }, body);
    else add({ kind: "TypeApp", name: def.name, args: open, pos: def.pos }, body);
  }
}

function typesWrittenIn(def: Def): TypeExpr[] {
  switch (def.kind) {
    case "TypeDef":
      return [def.body];
    case "SlotDef":
      return [def.type];
    case "TileDef":
      return def.in ? [def.in] : [];
    case "FnDef":
      return [...def.params.map((p) => p.type), ...(def.ret ? [def.ret] : [])];
    case "EffectDef":
      return [def.inType, def.outType];
    case "TestDef":
      return (def.forAll ?? []).map((f) => f.type);
    case "ReducerDef":
    case "AppDef":
    case "ThemeDef":
    case "MotionDef":
      return [];
    default:
      assertNever(def);
      return [];
  }
}

function genericUnionTags(name: string): string[] | null {
  const tags = BUILTIN_TYPE_CONSTRUCTORS.has(name) ? BUILTIN_UNION_TAGS.get(name) : undefined;
  return tags ? [...tags] : null;
}

export function collectTimerNames(program: Program): Set<string> {
  const timers = new Set<string>();
  for (const def of program.defs) {
    if (def.kind !== "ReducerDef") continue;
    if (def.on.kind !== "TimerEvent") continue;
    if (def.on.name !== undefined) timers.add(def.on.name);
  }
  return timers;
}

export function variantTagsOf(scrutTypeName: string, program: Program): string[] | null {
  const bare = extractBareName(scrutTypeName);
  if (bare === null) return null;
  return genericUnionTags(bare) ?? collectTagsForTypeName(bare, program, new Set<string>());
}

function extractBareName(s: string): string | null {
  const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)/.exec(s);
  return m ? m[1]! : null;
}

function collectTagsForTypeName(
  name: string,
  program: Program,
  seen: Set<string>,
): string[] | null {
  if (seen.has(name)) return null;
  const named = (d: Def): d is TypeDef => d.kind === "TypeDef" && d.name === name;
  // Under a reserved name the checker reads the standard library's definition, never the
  // program's (E0231); under any other, the program's own comes first.
  const own = isReservedTypeName(name) ? undefined : program.defs.find(named);
  const def = own ?? STDLIB_TYPES.find(named);
  if (!def) return null;
  const next = new Set(seen);
  next.add(name);
  return resolveTags(def.body, program, next);
}

function resolveTags(t: TypeExpr, program: Program, seen: Set<string>): string[] | null {
  switch (t.kind) {
    case "TypeUnion":
      return t.variants.map((v) => v.name);
    case "TypeRef":
    case "TypeApp":
      return genericUnionTags(t.name) ?? collectTagsForTypeName(t.name, program, seen);
    case "TypeNominal":
    case "TypeRefinement":
      return resolveTags(t.inner, program, seen);
    default:
      return null;
  }
}
