import type { Expr, Lvalue, ReducerDef, Statement } from "../ast.ts";
import { assertNever } from "../ast.ts";
import { BUILTIN_EFFECTS } from "../capabilities.ts";
import { RESERVED_BIND_NAMES } from "../reserved-binds.ts";
import { walkStatements } from "../typecheck/expr-walk.ts";
import {
  bindRef,
  childCtx,
  declareBind,
  type EvalCtx,
  fieldKey,
  type GenCtx,
  makeEvalCtx,
} from "./context.ts";
import { slotGate } from "./emit-slot.ts";
import { backToPlaceJs, jsOfExpr, matchStmtJs, reducerEmitJs, slotReadJs } from "./expr.ts";
import { placeOfLvalue, slotsFilledInLoops, updatesPlace } from "./in-place.ts";
import { lvalueRootName } from "./lvalue.ts";
import { isUnwrapStep, type PathStep, segmentJs, UNWRAP_SEGMENT } from "./path-segment.ts";
import { takesVolatile } from "./volatile-tiles.ts";

/** The variable that knows which containers in the slots it fills are copies a reducer's run made. */
const OWN = "_own";

function gateOf(slot: string, gen: GenCtx): ReturnType<typeof slotGate> {
  const def = gen.slots.find((s) => s.name === slot);
  return def ? slotGate(def.type, gen) : "none";
}

function slotWriteJs(slot: string, valueJs: string, gen: GenCtx, inPlace: string[] = []): string {
  if (gateOf(slot, gen) === "none") return valueJs;
  const args = [JSON.stringify(slot), valueJs, ...inPlace];
  return `_s.slotWrite(_slots, _rejected, ${args.join(", ")})`;
}

/** All effect names emitted anywhere in a reducer body (descends into control flow). */
export function collectEmits(stmts: Statement[]): string[] {
  const out: string[] = [];
  const visitExpr = (e: Expr | undefined): void => {
    if (!e) return;
    switch (e.kind) {
      case "BinOp":
        visitExpr(e.lhs);
        visitExpr(e.rhs);
        return;
      case "UnaryOp":
        visitExpr(e.rhs);
        return;
      case "FieldAccess":
        visitExpr(e.base);
        return;
      case "Index":
        visitExpr(e.base);
        visitExpr(e.index);
        return;
      case "Call":
        for (const a of e.args) visitExpr(a);
        return;
      case "MethodCall":
        visitExpr(e.receiver);
        for (const a of e.args) visitExpr(a);
        return;
      case "RecordLit":
        for (const f of e.fields) visitExpr(f.value);
        return;
      case "ListLit":
        for (const it of e.items) visitExpr(it);
        return;
      case "MapLit":
        for (const en of e.entries) {
          visitExpr(en.key);
          visitExpr(en.value);
        }
        return;
      case "MatchExpr":
        visitExpr(e.scrutinee);
        for (const a of e.arms) visitExpr(a.body);
        return;
      case "IfExpr":
        visitExpr(e.cond);
        visitExpr(e.consequent);
        visitExpr(e.alternate);
        return;
      case "LetIn":
        visitExpr(e.value);
        visitExpr(e.body);
        return;
      case "Variant":
        for (const p of e.payload) visitExpr(p);
        return;
      case "EmitExpr":
        out.push(e.effect);
        for (const a of e.args) visitExpr(a);
        return;
      case "TupleLit":
        for (const it of e.items) visitExpr(it);
        return;
      // Leaves: nothing inside to reach an emit through.
      case "Num":
      case "Str":
      case "Bool":
      case "Unit":
      case "Null":
      case "Ref":
      case "Wildcard":
      case "TokenRef":
        return;
      default:
        assertNever(e);
        return;
    }
  };
  const walk = (ss: Statement[]): void => {
    for (const s of ss) {
      if (s.kind === "Emit") {
        out.push(s.effect);
        for (const a of s.args) visitExpr(a);
      } else if (s.kind === "LetStmt") visitExpr(s.rhs);
      else if (s.kind === "SlotAssign") {
        for (let to = s.lvalue; to.kind !== "LSlot"; to = to.base) {
          if (to.kind === "LIndex") visitExpr(to.index);
        }
        visitExpr(s.rhs);
      } else if (s.kind === "ForStmt") {
        visitExpr(s.iter);
        walk(s.body);
      } else if (s.kind === "IfStmt") {
        visitExpr(s.cond);
        walk(s.consequent);
        walk(s.alternate);
      } else if (s.kind === "MatchStmt") {
        visitExpr(s.scrutinee);
        for (const a of s.arms) walk(a.body);
      } else if (s.kind === "PanicStmt") {
        visitExpr(s.message);
      } else if (s.kind !== "StopTimer" && s.kind !== "NoopStmt") {
        assertNever(s);
      }
    }
  };
  walk(stmts);
  return out;
}

export function genReducer(r: ReducerDef, gen: GenCtx): string {
  const locals = new Set<string>(RESERVED_BIND_NAMES.keys());
  if (r.on.kind === "EffectEvent")
    for (const b of r.on.binds) if (b.name !== "_") locals.add(b.name);
  const ctx = makeEvalCtx(gen, locals, writtenSlots(r.do));
  const filled = slotsFilledInLoops(r.do);
  if (filled.size > 0) {
    ctx.owners = { slots: new Map([...filled].map((name) => [name, OWN])), binds: new Map() };
  }

  let eventJs: string;
  let selectorJs = "undefined";
  if (r.on.kind === "UiEvent") {
    eventJs = `{ kind: "ui", ev: ${JSON.stringify(r.on.ev)} }`;
    selectorJs = `{ tile: ${JSON.stringify(r.on.selector.tile)}${r.on.selector.id ? `, id: ${JSON.stringify(r.on.selector.id)}` : ""} }`;
  } else if (r.on.kind === "EffectEvent") {
    eventJs = `{ kind: "effect", effect: ${JSON.stringify(r.on.effect)}, outcome: ${JSON.stringify(r.on.outcome)} }`;
  } else if (r.on.kind === "TimerEvent") {
    const nameJs = r.on.name !== undefined ? `, name: ${JSON.stringify(r.on.name)}` : "";
    eventJs = `{ kind: "timer", intervalMs: ${r.on.intervalMs}${nameJs} }`;
  } else {
    eventJs = `{ kind: "lifecycle", name: ${JSON.stringify(r.on.name)} }`;
  }

  const stmtLines: string[] = [];
  stmtLines.push(`const _next = {};`);
  stmtLines.push(`const _emits = [];`);
  stmtLines.push(`const _stops = [];`);
  stmtLines.push(`const _rejected = [];`);
  if (ctx.owners) stmtLines.push(`const ${OWN} = _s.owned();`);
  // bind payload positional args. For effect events, $1, $2, etc. are payload props.
  if (r.on.kind === "EffectEvent") {
    for (let i = 0; i < r.on.binds.length; i++) {
      const name = r.on.binds[i]!.name;
      if (name === "_") continue;
      const read = `_payload[${JSON.stringify(`$${i + 1}`)}]`;
      const value = i === 1 ? wholeInputJs(r.on.effect, read) : read;
      stmtLines.push(`const ${bindRef(ctx, name)} = ${value};`);
    }
  }
  const read = reservedReads(r.do);
  for (const [name, seed] of RESERVED_BIND_NAMES) {
    if (read.has(name)) stmtLines.push(`const ${bindRef(ctx, name)} = ${seed};`);
  }

  for (const st of r.do) stmtLines.push(genStatement(st, ctx));

  stmtLines.push(
    `return { slots: _next, emits: _emits, stopTimers: _stops, rejected: _rejected };`,
  );

  return `  {
    name: ${JSON.stringify(r.name)},
    selector: ${selectorJs},
    event: ${eventJs},
${takesVolatile(r, gen) ? "    takesVolatile: true,\n" : ""}    apply: (_slotsLive, _payload) => {
      ${stmtLines.join("\n      ")}
    },
  },`;
}

/** The slots `body` writes, whole or through a path into one, at any depth. */
function writtenSlots(body: readonly Statement[], written = new Set<string>()): Set<string> {
  for (const s of body) {
    switch (s.kind) {
      case "SlotAssign":
        written.add(lvalueRootName(s.lvalue));
        break;
      case "ForStmt":
        writtenSlots(s.body, written);
        break;
      case "IfStmt":
        writtenSlots(s.consequent, written);
        writtenSlots(s.alternate, written);
        break;
      case "MatchStmt":
        for (const arm of s.arms) writtenSlots(arm.body, written);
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
  return written;
}

/** The reserved names `body` names, each of which its reducer takes off the payload it is run with. */
function reservedReads(body: readonly Statement[]): Set<string> {
  const read = new Set<string>();
  walkStatements(body, (e) => {
    if (e.kind === "Ref" && RESERVED_BIND_NAMES.has(e.name)) read.add(e.name);
  });
  return read;
}

/** The input `effect` was emitted with, with its default for each field the emit left out. */
function wholeInputJs(effect: string, input: string): string {
  const defaults = Object.entries(BUILTIN_EFFECTS.get(effect)?.defaults ?? {});
  if (defaults.length === 0) return input;
  const fields = defaults.map(([name, js]) => `${name}: ${js}`).join(", ");
  // A reducer called by its name has no input, and a read of one it lacks is still its error.
  return `((_in) => _in && { ${fields}, ..._in })(${input})`;
}

export function genStatement(s: Statement, ctx: EvalCtx, matchDepth = 0): string {
  if (s.kind === "ForStmt") {
    const iter = jsOfExpr(s.iter, ctx);
    const inner = childCtx(ctx);
    const bind = declareBind(inner, s.bind);
    const body = s.body.map((b) => genStatement(b, inner, matchDepth)).join("\n  ");
    return `for (const ${bind} of ((${iter}) || [])) {\n  ${body}\n}`;
  }
  if (s.kind === "IfStmt") {
    const cond = jsOfExpr(s.cond, ctx);
    const thenCtx = childCtx(ctx);
    const elseCtx = childCtx(ctx);
    const thenBody = s.consequent.map((b) => genStatement(b, thenCtx, matchDepth)).join("\n  ");
    const elseBody = s.alternate.map((b) => genStatement(b, elseCtx, matchDepth)).join("\n  ");
    return `if (${cond}) {\n  ${thenBody}\n} else {\n  ${elseBody}\n}`;
  }
  if (s.kind === "MatchStmt") {
    // JS rejects a label reused inside its own statement, so a match anywhere within an arm takes
    // the next depth's label; matches side by side share one.
    return matchStmtJs(
      jsOfExpr(s.scrutinee, ctx),
      s.arms,
      ctx,
      (arm, inner) => arm.body.map((b) => genStatement(b, inner, matchDepth + 1)).join("\n  "),
      `_m${matchDepth}`,
    );
  }
  if (s.kind === "NoopStmt") {
    return `/* no-op */`;
  }
  if (s.kind === "LetStmt") {
    const rhs = jsOfExpr(s.rhs, ctx);
    return `const ${declareBind(ctx, s.name)} = ${rhs};`;
  }
  if (s.kind === "Emit") {
    const { binds, record } = reducerEmitJs(s.effect, s.args, ctx);
    return `{ ${binds}_emits.push(${record}); }`;
  }
  if (s.kind === "StopTimer") {
    return `_stops.push(${JSON.stringify(s.name)});`;
  }
  if (s.kind === "PanicStmt") {
    return `_s.panic(${jsOfExpr(s.message, ctx)});`;
  }
  return genSlotAssign(s.lvalue, s.rhs, ctx);
}

/**
 * Assigning `_next.__proto__` would reach the inherited setter, which keeps no entry, so a slot of
 * that name is defined as an own entry instead.
 */
function nextWriteJs(slot: string, value: string): string {
  return slot === "__proto__"
    ? `Object.defineProperty(_next, ${fieldKey(slot)}, { value: ${value}, writable: true, enumerable: true, configurable: true });`
    : `_next[${fieldKey(slot)}] = ${value};`;
}

export function genSlotAssign(lv: Lvalue, rhs: Expr, ctx: EvalCtx): string {
  const root = lvalueRootName(lv);
  if (ctx.owners?.slots.has(root)) return genInPlaceAssign(lv, rhs, ctx);
  const rhsJs = jsOfExpr(rhs, ctx);
  if (lv.kind === "LSlot") return nextWriteJs(root, slotWriteJs(root, rhsJs, ctx.gen));
  const pathExpr = pathJs(lv, ctx);
  // The runtime's setter, which `bind=` write-back also calls.
  const updated = `_s.setPath(${pathBaseJs(root, ctx)}, ${pathExpr}, ${rhsJs})`;
  return nextWriteJs(root, slotWriteJs(root, updated, ctx.gen));
}

/** A write to a slot the reducer fills in a loop, made in the copy an earlier one made. */
function genInPlaceAssign(lv: Lvalue, rhs: Expr, ctx: EvalCtx): string {
  const root = lvalueRootName(lv);
  const place = placeOfLvalue(lv, ctx, OWN);
  const rhsJs = backToPlaceJs(rhs, ctx, place);
  const writtenAt = (at: string): string =>
    lv.kind === "LSlot" ? rhsJs : `_s.setPath(${pathBaseJs(root, ctx)}, ${at}, ${rhsJs}, ${OWN})`;
  if (gateOf(root, ctx.gen) !== "walk") {
    return nextWriteJs(root, slotWriteJs(root, writtenAt(pathJs(lv, ctx)), ctx.gen, [OWN]));
  }
  // With the path, only what this write put there is checked again.
  const updates = updatesPlace(rhs, ctx, place);
  if (lv.kind === "LSlot" && !updates) {
    return nextWriteJs(root, slotWriteJs(root, rhsJs, ctx.gen, [OWN]));
  }
  const how = [OWN, "_at", ...(updates ? ["true"] : [])];
  const write = nextWriteJs(root, slotWriteJs(root, writtenAt("_at"), ctx.gen, how));
  return `{ const _at = ${pathJs(lv, ctx, true)}; ${write} }`;
}

function pathBaseJs(root: string, ctx: EvalCtx): string {
  return `(${slotReadJs(root, ctx.pendingWrites)} ?? {})`;
}

/** The steps from its slot to what `lv` writes, as the runtime's setter takes them. */
function pathJs(lv: Lvalue, ctx: EvalCtx, put = false): string {
  const path: PathStep[] = [];
  let cur: Lvalue = lv;
  while (cur.kind !== "LSlot") {
    if (cur.kind === "LField") {
      path.unshift(isUnwrapStep(cur.field, cur.accessKind) ? UNWRAP_SEGMENT : cur.field);
    } else path.unshift({ at: cur.index });
    cur = cur.base;
  }
  return `[${path.map((step) => segmentJs(step, (key) => jsOfExpr(key, ctx), put)).join(", ")}]`;
}
