import { assertNever, type Expr, type Lvalue, type Statement } from "../ast.ts";
import { walkExpr } from "../typecheck/expr-walk.ts";
import { patternBinds } from "../typecheck/nested-scopes.ts";
import { lvalueRootName, lvalueSteps } from "./lvalue.ts";
import type { PathStep } from "./path-segment.ts";

/** The places an assignment gives a value of its own, each as the steps to it from the slot. */
export type WrittenPlaces = ReadonlyMap<Lvalue, readonly PathStep[][]>;

/**
 * For each assignment in `body` to a slot in `slots`, the places it gives a value that is not read
 * from that slot: `{name: "", email: ""}` and `$el.value` are, `draft.copy(name = "")` is at
 * `name` alone, and `draft.email.trim` is nowhere, since it may hand on what the slot held.
 */
export function writtenPlaces(
  body: readonly Statement[],
  slots: ReadonlySet<string>,
): WrittenPlaces {
  const places = new Map<Lvalue, PathStep[][]>();
  if (slots.size === 0) return places;
  const readBy = slotsReadBy(body);
  eachStatement(body, (s) => {
    if (s.kind !== "SlotAssign") return;
    const root = lvalueRootName(s.lvalue);
    if (!slots.has(root)) return;
    const own = ownPlaces(s.rhs, lvalueSteps(s.lvalue), (e) => readBy(e).has(root));
    if (own.length > 0) places.set(s.lvalue, own);
  });
  return places;
}

function ownPlaces(e: Expr, at: PathStep[], readsSlot: (e: Expr) => boolean): PathStep[][] {
  const inFields = (record: Expr | undefined): PathStep[][] =>
    record?.kind === "RecordLit"
      ? record.fields.flatMap((f) => ownPlaces(f.value, [...at, f.name], readsSlot))
      : [];
  if (!readsSlot(e)) return [at];
  if (e.kind !== "MethodCall" || e.method !== "copy") return inFields(e);
  // A copy of another value writes every field, and which ones it leaves unnamed takes its type.
  const before = readsSlot(e.receiver) ? ownPlaces(e.receiver, at, readsSlot) : [];
  return [...before, ...inFields(e.args[0])];
}

/** What an expression in `body` reads of the slots, itself or through a name `body` declares. */
function slotsReadBy(body: readonly Statement[]): (e: Expr) => ReadonlySet<string> {
  const sources = new Map<string, Expr[]>();
  const declare = (name: string, from: Expr): void => {
    sources.set(name, [...(sources.get(name) ?? []), from]);
  };
  eachStatement(body, (s) => {
    if (s.kind === "LetStmt") declare(s.name, s.rhs);
    else if (s.kind === "ForStmt") declare(s.bind, s.iter);
    else if (s.kind === "MatchStmt") {
      for (const arm of s.arms) {
        for (const bind of patternBinds(arm.pattern)) declare(bind.name, s.scrutinee);
      }
    }
  });
  return (e) => {
    const names = new Set<string>();
    const read = (from: Expr): void =>
      walkExpr(from, (n) => {
        if (n.kind !== "Ref" || names.has(n.name)) return;
        names.add(n.name);
        for (const source of sources.get(n.name) ?? []) read(source);
      });
    read(e);
    return names;
  };
}

function eachStatement(body: readonly Statement[], visit: (s: Statement) => void): void {
  for (const s of body) {
    visit(s);
    switch (s.kind) {
      case "ForStmt":
        eachStatement(s.body, visit);
        break;
      case "IfStmt":
        eachStatement(s.consequent, visit);
        eachStatement(s.alternate, visit);
        break;
      case "MatchStmt":
        for (const arm of s.arms) eachStatement(arm.body, visit);
        break;
      case "SlotAssign":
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
}
