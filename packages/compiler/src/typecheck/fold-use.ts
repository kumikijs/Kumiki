import { assignable, typeToString, unaliasType, unknownType } from "../assignable.ts";
import type { Expr, Pattern, Pos, TypeExpr } from "../ast.ts";
import { fragmentArgument, hasMember, UNIVERSAL_MEMBERS } from "../stdlib-members.ts";
import { bindLocal, type Ctx, innerScope, isBuiltinCall, type SymbolTable } from "./context.ts";
import { letInScope } from "./expr.ts";
import { childExprs } from "./expr-walk.ts";
import { emptyBracesIn, type Path, type Placed, typeAt } from "./fold-place.ts";
import { commonType, container, inferType, isKnown, receiverMemberResult } from "./infer.ts";
import { bindFragment, fragmentBody, receiverHolding } from "./members.ts";
import { armScope, matchedType } from "./patterns.ts";

type MethodCall = Expr & { kind: "MethodCall" };

const KINDS = ["Map", "Set"] as const;

/** The type of a Map or a Set of which nothing more is known. */
const open = (kind: (typeof KINDS)[number], pos: Pos) =>
  container(kind, kind === "Map" ? [unknownType(pos), unknownType(pos)] : [unknownType(pos)], pos);

/** What a fragment tells of a part of its accumulator that starts as `{}`. */
type Evidence = {
  /** The members it reads off that part. */
  readonly members: string[];
  /** Those of them that are calls, whose arguments go in it, each with the scope it is read in. */
  readonly calls: { readonly call: MethodCall; readonly scope: Ctx }[];
  /** The types of the `fn` parameters it is passed to. */
  readonly passedTo: TypeExpr[];
  /** The types of the values the fragment answers there that are not that part grown or shrunk. */
  readonly answered: TypeExpr[];
};

/** The part of the accumulator each name in scope holds, by the name. */
type Names = ReadonlyMap<string, Path>;

/** How many times a fragment is read, each time with `$1` typed as the last reading found it. */
const READINGS = 4;

/**
 * `init`'s type with each `{}` in it read as what `fragment` uses that part of `$1` as: the type of
 * the `fn` parameter it is passed to, or a Map where a member only a Map has is called on it and a
 * Set where one only a Set has is, holding what those calls put there, or what the fragment answers
 * in its place. `written` is the type `init` has on its own, and `elem` that of `$2`.
 */
export function initAsUsed(
  init: Expr,
  written: TypeExpr | null,
  { elem, fragment }: { elem: TypeExpr | null; fragment: Expr },
  sym: SymbolTable,
  ctx: Ctx,
): TypeExpr | null {
  const places = emptyBracesIn(init);
  let acc = written;
  for (let reading = 0; reading < READINGS; reading++) {
    const scope = innerScope(ctx);
    bindLocal(scope, "$1", acc);
    bindLocal(scope, "$2", elem);
    const evidence = evidenceIn(fragment, places, scope, sym);
    const read = places.reduce(
      (t, place, i) => withPart(t, place.at, typeOf(place, evidence[i] as Evidence, sym)),
      written,
    );
    if (textOf(read) === textOf(acc)) return read;
    acc = read;
  }
  return acc;
}

const textOf = (t: TypeExpr | null): string | null => (t === null ? null : typeToString(t));

/** `t` with its part that is `at` of the type `part`, where that is known. */
function withPart(t: TypeExpr | null, at: Path, part: TypeExpr | null): TypeExpr | null {
  const [step, ...rest] = at;
  if (part === null) return t;
  if (step === undefined) return part;
  if (t?.kind === "TypeRecord") {
    const fields = t.fields.map((f) =>
      f.name === step ? { ...f, type: withPart(f.type, rest, part) ?? f.type } : f,
    );
    return { ...t, fields };
  }
  if (t?.kind === "TypeApp") {
    return { ...t, args: t.args.map((a, i) => (i === step ? (withPart(a, rest, part) ?? a) : a)) };
  }
  return t;
}

function typeOf({ braces: { pos } }: Placed, found: Evidence, sym: SymbolTable): TypeExpr | null {
  const { members, calls, passedTo, answered } = found;
  if (passedTo[0]) return passedTo[0];
  const [kind, ...others] = KINDS.filter((k) => members.every((m) => hasMember(k, m)));
  if (members.length === 0 || kind === undefined || others.length > 0) return joined(answered, sym);
  const empty = open(kind, pos);
  const held = calls.flatMap(({ call, scope }) => {
    const placed = receiverHolding(empty, empty, call, sym, scope);
    const updated = call.method === "update" ? updatedTo(call, sym, scope) : null;
    return updated ? [placed, container(kind, [unknownType(pos), updated], pos)] : [placed];
  });
  const holding = [...held, ...answered].map((t) => argsOf(t, kind, sym));
  const args = empty.args.map((arg, i) =>
    joined([arg, ...holding.flatMap((of) => of[i] ?? [])], sym),
  );
  return container(
    kind,
    args.map((arg) => arg ?? unknownType(pos)),
    pos,
  );
}

const argsOf = (t: TypeExpr | null, kind: string, sym: SymbolTable): readonly TypeExpr[] => {
  const app = unaliasType(t, sym);
  return app?.kind === "TypeApp" && app.name === kind ? app.args : [];
};

/** The type that holds a value of each of `types`, or of the first where none holds them all. */
function joined(types: readonly TypeExpr[], sym: SymbolTable): TypeExpr | null {
  const [first, ...rest] = types;
  if (first === undefined) return null;
  // Two at a time: beside a `?`, which holds anything, the others would not be held to each other.
  return rest.reduce(
    (acc, t) => commonType([acc, t], sym) ?? (assignable(acc, t, sym) ? t : acc),
    first,
  );
}

/** What the fragment of `call`, an `update`, makes of the value a Map holds under its key. */
function updatedTo(call: MethodCall, sym: SymbolTable, ctx: Ctx): TypeExpr | null {
  const fragment = call.args[fragmentArgument(call.method)?.index ?? -1];
  if (fragment === undefined) return null;
  const body = fragmentBody(fragment, sym, ctx);
  const recv = inferType(call.receiver, sym, ctx);
  return inferType(body, sym, bindFragment(recv, call, body, sym, ctx).scope);
}

/** What `fragment` tells of each of `places`, read in `scope`. */
function evidenceIn(
  fragment: Expr,
  places: readonly Placed[],
  scope: Ctx,
  sym: SymbolTable,
): readonly Evidence[] {
  const evidence = places.map(
    (): Evidence => ({ members: [], calls: [], passedTo: [], answered: [] }),
  );
  const names: Names = new Map([["$1", []]]);
  readUses(fragment, names, scope);
  readAnswer(fragment, [], names, scope);
  return evidence;

  /** Tells `of` of each place that is `at`, or in it, with the rest of the way there. */
  function forEachPlaceIn(at: Path, tell: (of: Evidence, rest: Path) => void): void {
    for (const [i, place] of places.entries()) {
      if (at.every((step, n) => step === place.at[n])) {
        tell(evidence[i] as Evidence, place.at.slice(at.length));
      }
    }
  }

  function placeAt(at: Path): Evidence | undefined {
    let found: Evidence | undefined;
    forEachPlaceIn(at, (of, rest) => {
      if (rest.length === 0) found = of;
    });
    return found;
  }

  function leadsToPlace(at: Path): boolean {
    let leads = false;
    forEachPlaceIn(at, () => {
      leads = true;
    });
    return leads;
  }

  /** `at`'s part named `step`, where it is a place or leads to one. */
  function partIn(at: Path | null, step: string | number): Path | null {
    const part = at === null || placeAt(at) ? null : [...at, step];
    return part !== null && leadsToPlace(part) ? part : null;
  }

  /**
   * The part of the accumulator `e` is, as it is or with entries put in it or taken out of it, or
   * `null` where it is none.
   */
  function partOf(e: Expr, names: Names): Path | null {
    switch (e.kind) {
      case "Ref":
        return names.get(e.name) ?? null;
      case "FieldAccess":
        return partIn(partOf(e.base, names), e.field);
      case "LetIn":
        return partOf(e.body, named(names, e.name, partOf(e.value, names)));
      case "IfExpr":
        return partOf(e.consequent, names) ?? partOf(e.alternate, names);
      case "MatchExpr":
        for (const arm of e.arms) {
          const part = partOf(arm.body, matched(names, arm.pattern, e.scrutinee));
          if (part !== null) return part;
        }
        return null;
      case "MethodCall": {
        if (e.method === "fold") return e.args[0] ? partOf(e.args[0], names) : null;
        const part = partOf(e.receiver, names);
        if (part === null) return null;
        return (placeAt(part) ? answersItsReceiver(e, sym) : e.method === "copy") ? part : null;
      }
      default:
        return null;
    }
  }

  function matched(names: Names, pattern: Pattern, of: Expr | Path | null): Names {
    const part = of === null || !("kind" in of) ? of : partOf(of, names);
    switch (pattern.kind) {
      case "PWildcard":
        return names;
      case "PBind":
        return named(names, pattern.name, part);
      case "PVariant":
        return pattern.binds.reduce<Names>((within, name) => named(within, name, null), names);
      case "PTuple": {
        const items = of !== null && "kind" in of && of.kind === "TupleLit" ? of.items : null;
        // Each item is read in the scope of the match, not beside the names the others bind.
        const parts = pattern.items.map((_, i) =>
          items?.[i] ? partOf(items[i], names) : partIn(part, i),
        );
        return pattern.items.reduce(
          (within, item, i) => matched(within, item, parts[i] ?? null),
          names,
        );
      }
    }
  }

  function readUses(e: Expr, names: Names, scope: Ctx): void {
    switch (e.kind) {
      case "LetIn":
        readUses(e.value, names, scope);
        readUses(e.body, named(names, e.name, partOf(e.value, names)), letInScope(e, sym, scope));
        return;
      case "MatchExpr":
        readUses(e.scrutinee, names, scope);
        forEachArm(e, names, scope, readUses);
        return;
      case "FieldAccess":
        readMember(e.base, e.field, names);
        break;
      case "Call": {
        const params = isBuiltinCall(e.callee, sym) ? undefined : sym.fns.get(e.callee)?.params;
        for (const [i, arg] of e.args.entries()) {
          const part = partOf(arg, names);
          const type = params?.[i]?.type;
          if (part === null || !type) continue;
          forEachPlaceIn(part, (of, rest) => tellKnown(of.passedTo, typeAt(type, rest, sym)));
        }
        break;
      }
      case "MethodCall": {
        const of = readMember(e.receiver, e.method, names);
        of?.calls.push({ call: e, scope });
        readUses(e.receiver, names, scope);
        const inner = fragmentOf(e, names, scope);
        for (const arg of e.args) {
          if (arg !== inner?.written) readUses(arg, names, scope);
        }
        if (inner) readUses(inner.body, inner.names, inner.scope);
        return;
      }
    }
    for (const child of childExprs(e)) readUses(child, names, scope);
  }

  function readMember(base: Expr, member: string, names: Names): Evidence | undefined {
    const part = UNIVERSAL_MEMBERS.has(member) ? null : partOf(base, names);
    const of = part === null ? undefined : placeAt(part);
    of?.members.push(member);
    return of;
  }

  /** Reads `e` as the value the accumulator next has at `at`. */
  function readAnswer(e: Expr, at: Path, names: Names, scope: Ctx): void {
    if (e.kind === "IfExpr") {
      readAnswer(e.consequent, at, names, scope);
      readAnswer(e.alternate, at, names, scope);
      return;
    }
    if (e.kind === "LetIn") {
      const inner = named(names, e.name, partOf(e.value, names));
      readAnswer(e.body, at, inner, letInScope(e, sym, scope));
      return;
    }
    if (e.kind === "MatchExpr") {
      forEachArm(e, names, scope, (body, inner, within) => readAnswer(body, at, inner, within));
      return;
    }
    if (!placeAt(at)) {
      const parts = partsAnswered(e);
      if (parts) {
        for (const { step, value } of parts.changed) {
          if (leadsToPlace([...at, step])) readAnswer(value, [...at, step], names, scope);
        }
        if (parts.rest) readAnswer(parts.rest, at, names, scope);
        return;
      }
    }
    const part = partOf(e, names);
    const same = part?.length === at.length && part.every((step, i) => step === at[i]);
    if (same && e.kind === "MethodCall" && e.method === "fold") {
      const inner = fragmentOf(e, names, scope);
      if (inner) readAnswer(inner.body, at, inner.names, inner.scope);
    }
    if (same) return;
    const type = inferType(e, sym, scope);
    forEachPlaceIn(at, (of, rest) => tellKnown(of.answered, typeAt(type, rest, sym)));
  }

  function tellKnown(told: TypeExpr[], type: TypeExpr | null): void {
    if (type !== null && isKnown(type, sym)) told.push(type);
  }

  function forEachArm(
    e: Expr & { kind: "MatchExpr" },
    names: Names,
    scope: Ctx,
    read: (body: Expr, names: Names, scope: Ctx) => void,
  ): void {
    const type = matchedType(inferType(e.scrutinee, sym, scope), e.arms, sym);
    for (const arm of e.arms) {
      read(arm.body, matched(names, arm.pattern, e.scrutinee), armScope(arm, type, sym, scope));
    }
  }

  /** The body `e`'s fragment argument stands for, with what its own `$1` and `$2` are there. */
  function fragmentOf(e: MethodCall, names: Names, scope: Ctx) {
    const fragment = fragmentArgument(e.method);
    const written = fragment && e.args[fragment.index];
    if (written === undefined) return null;
    const body = fragmentBody(written, sym, scope);
    const { scope: inner } = bindFragment(inferType(e.receiver, sym, scope), e, body, sym, scope);
    const init = e.method === "fold" ? e.args[0] : undefined;
    return {
      written,
      body,
      scope: inner,
      names: named(names, "$1", init ? partOf(init, names) : null),
    };
  }
}

function named(names: Names, name: string, part: Path | null): Names {
  const within = new Map(names);
  if (part === null) within.delete(name);
  else within.set(name, part);
  return within;
}

type Part = { readonly step: string | number; readonly value: Expr };

/** The parts `e` writes out, and the value it takes the rest from; `null` where it writes none. */
function partsAnswered(e: Expr): { changed: readonly Part[]; rest?: Expr } | null {
  if (e.kind === "TupleLit") {
    return { changed: e.items.map((value, step) => ({ step, value })) };
  }
  if (e.kind === "RecordLit") return { changed: fieldsOf(e) };
  const patch = e.kind === "MethodCall" && e.method === "copy" ? e.args[0] : undefined;
  if (e.kind !== "MethodCall" || patch?.kind !== "RecordLit") return null;
  return { changed: fieldsOf(patch), rest: e.receiver };
}

const fieldsOf = (e: Expr & { kind: "RecordLit" }): readonly Part[] =>
  e.fields.map(({ name, value }) => ({ step: name, value }));

/** Whether `call`'s member answers a value of its receiver's type, as `insert` and `filter` do. */
function answersItsReceiver({ method, args, pos }: MethodCall, sym: SymbolTable): boolean {
  return KINDS.map((kind) => open(kind, pos)).some(
    (recv) => receiverMemberResult(recv, method, args.length, sym, pos) === recv,
  );
}
