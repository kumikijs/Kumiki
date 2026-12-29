import { assertNever, type Expr, type Lvalue, type Statement } from "../ast.ts";

/** The expressions `e` is directly made of, in the order they are written. */
export function childExprs(e: Expr): readonly Expr[] {
  switch (e.kind) {
    case "BinOp":
      return [e.lhs, e.rhs];
    case "UnaryOp":
      return [e.rhs];
    case "FieldAccess":
      return [e.base];
    case "Index":
      return [e.base, e.index];
    case "Call":
    case "EmitExpr":
      return e.args;
    case "MethodCall":
      return [e.receiver, ...e.args];
    case "RecordLit":
      return e.fields.map((f) => f.value);
    case "ListLit":
    case "TupleLit":
      return e.items;
    case "MapLit":
      return e.entries.flatMap((en) => [en.key, en.value]);
    case "MatchExpr":
      return [e.scrutinee, ...e.arms.map((arm) => arm.body)];
    case "IfExpr":
      return [e.cond, e.consequent, e.alternate];
    case "LetIn":
      return [e.value, e.body];
    case "Variant":
      return e.payload;
    default:
      return [];
  }
}

export function walkExpr(e: Expr | undefined, visit: (n: Expr) => void): void {
  if (!e) return;
  visit(e);
  for (const child of childExprs(e)) walkExpr(child, visit);
}

/**
 * Every expression `stmts` evaluate, through the bodies nested in them, and each statement itself,
 * before what is in it, to `enter`.
 */
export function walkStatements(
  stmts: readonly Statement[],
  visit: (n: Expr) => void,
  enter?: (s: Statement) => void,
): void {
  for (const s of stmts) {
    enter?.(s);
    switch (s.kind) {
      case "SlotAssign":
        walkLvalue(s.lvalue, visit);
        walkExpr(s.rhs, visit);
        break;
      case "LetStmt":
        walkExpr(s.rhs, visit);
        break;
      case "Emit":
        for (const a of s.args) walkExpr(a, visit);
        break;
      case "PanicStmt":
        walkExpr(s.message, visit);
        break;
      case "StopTimer":
      case "NoopStmt":
        break;
      case "ForStmt":
        walkExpr(s.iter, visit);
        walkStatements(s.body, visit, enter);
        break;
      case "IfStmt":
        walkExpr(s.cond, visit);
        walkStatements(s.consequent, visit, enter);
        walkStatements(s.alternate, visit, enter);
        break;
      case "MatchStmt":
        walkExpr(s.scrutinee, visit);
        for (const arm of s.arms) walkStatements(arm.body, visit, enter);
        break;
      default:
        assertNever(s);
    }
  }
}

/** The effects `stmts` emit, as a statement or for the id of the emit. */
export function emittedEffects(stmts: readonly Statement[]): ReadonlySet<string> {
  const emitted = new Set<string>();
  walkStatements(
    stmts,
    (e) => {
      if (e.kind === "EmitExpr") emitted.add(e.effect);
    },
    (s) => {
      if (s.kind === "Emit") emitted.add(s.effect);
    },
  );
  return emitted;
}

function walkLvalue(lv: Lvalue, visit: (n: Expr) => void): void {
  if (lv.kind === "LSlot") return;
  walkLvalue(lv.base, visit);
  if (lv.kind === "LIndex") walkExpr(lv.index, visit);
}
