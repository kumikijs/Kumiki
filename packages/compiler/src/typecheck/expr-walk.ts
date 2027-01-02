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

/** The expressions `s` evaluates, but for those of {@link nestedBodies}. */
export function ownExprs(s: Statement): readonly Expr[] {
  switch (s.kind) {
    case "SlotAssign":
      return [...indexExprs(s.lvalue), s.rhs];
    case "LetStmt":
      return [s.rhs];
    case "Emit":
      return s.args;
    case "PanicStmt":
      return [s.message];
    case "ForStmt":
      return [s.iter];
    case "IfStmt":
      return [s.cond];
    case "MatchStmt":
      return [s.scrutinee];
    case "BlockStmt":
    case "StopTimer":
    case "NoopStmt":
      return [];
    default:
      assertNever(s);
      return [];
  }
}

/** The bodies written in `s`, in order. */
export function nestedBodies(s: Statement): readonly (readonly Statement[])[] {
  switch (s.kind) {
    case "ForStmt":
    case "BlockStmt":
      return [s.body];
    case "IfStmt":
      return [s.consequent, s.alternate];
    case "MatchStmt":
      return s.arms.map((arm) => arm.body);
    default:
      return [];
  }
}

/** Each of `stmts` to `visit`, then those of the bodies nested in it. */
export function eachStatement(stmts: readonly Statement[], visit: (s: Statement) => void): void {
  for (const s of stmts) {
    visit(s);
    for (const body of nestedBodies(s)) eachStatement(body, visit);
  }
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
  eachStatement(stmts, (s) => {
    enter?.(s);
    for (const e of ownExprs(s)) walkExpr(e, visit);
  });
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

function indexExprs(lv: Lvalue): readonly Expr[] {
  if (lv.kind === "LSlot") return [];
  return lv.kind === "LIndex" ? [...indexExprs(lv.base), lv.index] : indexExprs(lv.base);
}
