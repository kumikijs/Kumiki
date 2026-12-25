import { assertNever, type Expr, type Lvalue, type Program, type Statement } from "../ast.ts";
import type { ElReads } from "./context.ts";

export function walkExpr(e: Expr | undefined, visit: (n: Expr) => void): void {
  if (!e) return;
  visit(e);
  switch (e.kind) {
    case "BinOp":
      walkExpr(e.lhs, visit);
      walkExpr(e.rhs, visit);
      return;
    case "UnaryOp":
      walkExpr(e.rhs, visit);
      return;
    case "FieldAccess":
      walkExpr(e.base, visit);
      return;
    case "Index":
      walkExpr(e.base, visit);
      walkExpr(e.index, visit);
      return;
    case "Call":
      for (const a of e.args) walkExpr(a, visit);
      return;
    case "MethodCall":
      walkExpr(e.receiver, visit);
      for (const a of e.args) walkExpr(a, visit);
      return;
    case "RecordLit":
      for (const f of e.fields) walkExpr(f.value, visit);
      return;
    case "ListLit":
    case "TupleLit":
      for (const it of e.items) walkExpr(it, visit);
      return;
    case "MapLit":
      for (const en of e.entries) {
        walkExpr(en.key, visit);
        walkExpr(en.value, visit);
      }
      return;
    case "MatchExpr":
      walkExpr(e.scrutinee, visit);
      for (const arm of e.arms) walkExpr(arm.body, visit);
      return;
    case "IfExpr":
      walkExpr(e.cond, visit);
      walkExpr(e.consequent, visit);
      walkExpr(e.alternate, visit);
      return;
    case "LetIn":
      walkExpr(e.value, visit);
      walkExpr(e.body, visit);
      return;
    case "Variant":
      for (const p of e.payload) walkExpr(p, visit);
      return;
    case "EmitExpr":
      for (const a of e.args) walkExpr(a, visit);
      return;
  }
}

/** Every expression `stmts` evaluate, through the bodies nested in them. */
export function walkStatements(stmts: readonly Statement[], visit: (n: Expr) => void): void {
  for (const s of stmts) {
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
        walkStatements(s.body, visit);
        break;
      case "IfStmt":
        walkExpr(s.cond, visit);
        walkStatements(s.consequent, visit);
        walkStatements(s.alternate, visit);
        break;
      case "MatchStmt":
        walkExpr(s.scrutinee, visit);
        for (const arm of s.arms) walkStatements(arm.body, visit);
        break;
      default:
        assertNever(s);
    }
  }
}

/** The props the reducers of `program` read off `$el`, as `$el.name` or `$el["name"]`. */
export function elReads(program: Program): ElReads {
  const names = new Set<string>();
  const readByName = new Set<Expr>();
  let whole = false;
  const visit = (e: Expr): void => {
    if (e.kind === "FieldAccess" && isEl(e.base)) {
      names.add(e.field);
      readByName.add(e.base);
    } else if (e.kind === "Index" && isEl(e.base) && e.index.kind === "Str") {
      names.add(e.index.value);
      readByName.add(e.base);
    } else if (isEl(e) && !readByName.has(e)) {
      whole = true;
    }
  };
  for (const def of program.defs) if (def.kind === "ReducerDef") walkStatements(def.do, visit);
  return { names, whole };
}

const isEl = (e: Expr): boolean => e.kind === "Ref" && e.name === "$el";

function walkLvalue(lv: Lvalue, visit: (n: Expr) => void): void {
  if (lv.kind === "LSlot") return;
  walkLvalue(lv.base, visit);
  if (lv.kind === "LIndex") walkExpr(lv.index, visit);
}
