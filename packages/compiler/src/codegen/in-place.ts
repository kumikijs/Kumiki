import { assertNever, type Expr, type Lvalue, type Statement } from "../ast.ts";
import { walkExpr } from "../typecheck/expr-walk.ts";
import { bindRef, type EvalCtx } from "./context.ts";
import { lvalueRootName } from "./lvalue.ts";
import { isUnwrapStep } from "./path-segment.ts";

/**
 * A place whose value a write replaces, and `own`, the variable that knows which containers in it
 * are copies the run made. An update of what the place holds, on its way back there, writes into
 * such a copy, so a loop that fills a Map copies it once.
 */
export type Place = {
  readonly own: string;
  /** Whether `name` is the slot or the accumulator the place is in. */
  readonly isIn: IsRoot;
  /** Whether `e` reads what the place holds, and nothing else. */
  readonly isReadBy: (e: Expr, ctx: EvalCtx) => boolean;
};

type IsRoot = (name: string) => boolean;
type MethodCall = Expr & { kind: "MethodCall" };

/** The methods that answer their receiver with one entry changed. */
const UPDATES: ReadonlySet<string> = new Set([
  "add",
  "insert",
  "push",
  "remove",
  "toggle",
  "update",
]);

/** The members that answer a number or a Bool, so what they are read on goes no further. */
const ASKS: ReadonlySet<string> = new Set([
  "contains",
  "has",
  "is-empty",
  "is-err",
  "is-none",
  "is-ok",
  "is-some",
  "length",
  "size",
]);

const isUpdate = (e: Expr): e is MethodCall => e.kind === "MethodCall" && UPDATES.has(e.method);

/** Whether `e` updates what `place` holds itself, with no other update before it. */
export function updatesPlace(e: Expr, ctx: EvalCtx, place: Place): e is MethodCall {
  return isUpdate(e) && place.isReadBy(e.receiver, ctx);
}

/**
 * Whether `e` updates the answer of an update of `place`. The first is made by the time the
 * arguments of the second are read, so they must not read the place.
 */
export function updatesAgain(e: Expr, ctx: EvalCtx, place: Place): e is MethodCall {
  return (
    isUpdate(e) &&
    (updatesPlace(e.receiver, ctx, place) || updatesAgain(e.receiver, ctx, place)) &&
    !e.args.some((a) => names(a, place.isIn))
  );
}

function names(e: Expr, isRoot: IsRoot): boolean {
  let found = false;
  walkExpr(e, (n) => {
    found ||= n.kind === "Ref" && isRoot(n.name);
  });
  return found;
}

/** Whether a branch of `e` ends in an update of a root or of something in it. */
export function endsInUpdate(e: Expr, isRoot: IsRoot): boolean {
  switch (e.kind) {
    case "IfExpr":
      return endsInUpdate(e.consequent, isRoot) || endsInUpdate(e.alternate, isRoot);
    case "LetIn":
      return endsInUpdate(e.body, isRoot);
    case "MatchExpr":
      return e.arms.some((arm) => endsInUpdate(arm.body, isRoot));
    default:
      return isUpdate(e) && names(e.receiver, isRoot);
  }
}

/** The slots `body` writes an entry or a field of, or updates, in a loop. */
export function slotsFilledInLoops(
  body: readonly Statement[],
  inLoop = false,
  filled = new Set<string>(),
): Set<string> {
  for (const s of body) {
    switch (s.kind) {
      case "SlotAssign": {
        const root = lvalueRootName(s.lvalue);
        const updates = (): boolean => endsInUpdate(s.rhs, (name) => name === root);
        if (inLoop && (s.lvalue.kind !== "LSlot" || updates())) filled.add(root);
        break;
      }
      case "ForStmt":
        slotsFilledInLoops(s.body, true, filled);
        break;
      case "IfStmt":
        slotsFilledInLoops(s.consequent, inLoop, filled);
        slotsFilledInLoops(s.alternate, inLoop, filled);
        break;
      case "MatchStmt":
        for (const arm of s.arms) slotsFilledInLoops(arm.body, inLoop, filled);
        break;
      case "BlockStmt":
        slotsFilledInLoops(s.body, inLoop, filled);
        break;
      case "LetStmt":
      case "Emit":
      case "StopTimer":
      case "PanicStmt":
      case "NoopStmt":
        break;
      default:
        assertNever(s);
    }
  }
  return filled;
}

/** The variable that knows the copies in what `e` reads by steps alone, where there is one. */
export function ownerOf(e: Expr, ctx: EvalCtx): string | undefined {
  switch (e.kind) {
    case "Ref":
      return ctx.localBinds.has(e.name)
        ? ctx.owners?.binds.get(bindRef(ctx, e.name))
        : ctx.owners?.slots.get(e.name);
    case "FieldAccess":
      return stepsIn(e) ? ownerOf(e.base, ctx) : undefined;
    case "Index":
      return ownerOf(e.base, ctx);
    case "MethodCall":
      return stepsIn(e) ? ownerOf(e.receiver, ctx) : undefined;
    default:
      return undefined;
  }
}

/** Whether `e` answers what its receiver holds at one place, as it is held. */
function stepsIn(e: Expr & { kind: "FieldAccess" | "MethodCall" }): boolean {
  if (e.kind === "FieldAccess") return e.accessKind === "field" || e.field === "get";
  return e.method === "get-or" || (e.method === "get" && e.args.length === 0);
}

/** Whether `member` hands on nothing of its receiver but, at most, what it holds at one place. */
export function readsWithin(member: string): boolean {
  return member === "get" || member === "get-or" || ASKS.has(member);
}

/** What `acc`, the JS a `fold`'s accumulator is bound to in `at`, holds. */
export function placeOfAccumulator(acc: string, at: EvalCtx, own: string): Place {
  return {
    own,
    isIn: (name) => bindRef(at, name) === acc,
    isReadBy: (e, ctx) => e.kind === "Ref" && bindRef(ctx, e.name) === acc,
  };
}

/** What `lv`, written in `at`, holds, with `own` for the copies in its slot. */
export function placeOfLvalue(lv: Lvalue, at: EvalCtx, own: string): Place {
  const root = lvalueRootName(lv);
  return {
    own,
    isIn: (name) => name === root,
    isReadBy: (e, ctx) => readsLvalue(e, ctx, lv, at),
  };
}

function readsLvalue(e: Expr, ctx: EvalCtx, lv: Lvalue, at: EvalCtx): boolean {
  switch (lv.kind) {
    case "LSlot":
      return e.kind === "Ref" && e.name === lv.name && !ctx.localBinds.has(e.name);
    case "LField":
      return (
        e.kind === "FieldAccess" &&
        e.field === lv.field &&
        stepsIn(e) &&
        isUnwrapStep(e.field, e.accessKind) === isUnwrapStep(lv.field, lv.accessKind) &&
        readsLvalue(e.base, ctx, lv.base, at)
      );
    case "LIndex":
      if (e.kind === "Index") {
        return sameKey(e.index, ctx, lv.index, at) && readsLvalue(e.base, ctx, lv.base, at);
      }
      // `m.get-or(k, [])` reads the entry a write of `m[k]` replaces, or a default it adds.
      return (
        e.kind === "MethodCall" &&
        e.method === "get-or" &&
        e.args.length === 2 &&
        sameKey(e.args[0] as Expr, ctx, lv.index, at) &&
        readsLvalue(e.receiver, ctx, lv.base, at)
      );
    default:
      assertNever(lv);
      return false;
  }
}

/** Whether `a` and `b` are the same key, by names and literals: a call may answer anew each time. */
function sameKey(a: Expr, inA: EvalCtx, b: Expr, inB: EvalCtx): boolean {
  if ((a.kind === "Num" || a.kind === "Str" || a.kind === "Bool") && a.kind === b.kind) {
    return a.value === b.value;
  }
  if (a.kind === "Ref" && b.kind === "Ref") {
    if (a.name !== b.name || inA.localBinds.has(a.name) !== inB.localBinds.has(b.name))
      return false;
    return inA.localBinds.has(a.name)
      ? bindRef(inA, a.name) === bindRef(inB, b.name)
      : inA.gen.slots.some((s) => s.name === a.name);
  }
  return (
    a.kind === "FieldAccess" &&
    b.kind === "FieldAccess" &&
    a.field === b.field &&
    a.accessKind === "field" &&
    b.accessKind === "field" &&
    sameKey(a.base, inA, b.base, inB)
  );
}
