import { assertNever, type Expr, type ReducerDef, type Statement } from "./ast.ts";
import { lvalueRootName } from "./codegen/lvalue.ts";
import { handedOver } from "./handed-over.ts";
import { RESERVED_BIND_NAMES } from "./reserved-binds.ts";
import { walkExpr } from "./typecheck/expr-walk.ts";
import { patternBinds } from "./typecheck/nested-scopes.ts";

/** Whether `e` names one of those `isOne` answers for. */
export function namesAny(e: Expr, isOne: (name: string) => boolean): boolean {
  let found = false;
  walkExpr(e, (n) => {
    found ||= n.kind === "Ref" && isOne(n.name);
  });
  return found;
}

/** Whether `r` writes something of what it runs on, its event or an effect's answer, to a `volatile` slot. */
export function takesVolatile(r: ReducerDef, isVolatile: (slot: string) => boolean): boolean {
  const given = new Set<string>(RESERVED_BIND_NAMES.keys());
  for (const { name } of handedOver(r.on)?.binds ?? []) given.add(name);
  const isGiven = (e: Expr): boolean => namesAny(e, (name) => given.has(name));
  const takes = (body: readonly Statement[]): boolean => body.some(takesIn);
  const takesIn = (s: Statement): boolean => {
    switch (s.kind) {
      case "SlotAssign":
        return isVolatile(lvalueRootName(s.lvalue)) && isGiven(s.rhs);
      case "LetStmt":
        if (isGiven(s.rhs)) given.add(s.name);
        return false;
      case "ForStmt":
        if (isGiven(s.iter)) given.add(s.bind);
        return takes(s.body);
      case "IfStmt":
        return takes(s.consequent) || takes(s.alternate);
      case "MatchStmt":
        if (isGiven(s.scrutinee)) {
          for (const arm of s.arms) for (const b of patternBinds(arm.pattern)) given.add(b.name);
        }
        return s.arms.some((arm) => takes(arm.body));
      case "BlockStmt":
        return takes(s.body);
      case "Emit":
      case "StopTimer":
      case "PanicStmt":
      case "NoopStmt":
        return false;
      default:
        assertNever(s);
        return false;
    }
  };
  return takes(r.do);
}
