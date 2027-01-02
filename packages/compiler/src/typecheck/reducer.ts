import { isKeyChord, type NoKeyChord, readKeyChord } from "@kumikijs/runtime/key-chord";
import { unaliasType } from "../assignable.ts";
import {
  type AppDef,
  assertNever,
  type Expr,
  insideQuotes,
  type Lvalue,
  type Pos,
  type Program,
  type ReducerDef,
  type Statement,
  type TypeExpr,
  type UiEventKind,
} from "../ast.ts";
import { handedOver, namingTrigger } from "../handed-over.ts";
import { RESERVED_BIND_NAMES } from "../reserved-binds.ts";
import { memberArity } from "../stdlib-members.ts";
import { refType } from "../stdlib-types.ts";
import {
  firesUnheardClauses,
  focusReach,
  UI_EVENT_TILE_KINDS,
  unfocusedScrollClause,
  wrappedClause,
  wrappedUnreached,
} from "../ui-lifts.ts";
import { checkAgainst, checkEmitTarget, checkIndexStep, lvalueType } from "./against.ts";
import { capitalisedBindError, checkValueName, isCapitalised } from "./capitalised-names.ts";
import {
  bindLocal,
  boundNames,
  type Ctx,
  type ElReads,
  innerScope,
  type KumikiError,
  type StatementScope,
  type SymbolTable,
} from "./context.ts";
import { effectOutcomeError, handedOverTypes } from "./effect.ts";
import { uiPayload } from "./event-payload.ts";
import {
  checkCondition,
  checkEffectArgs,
  checkExpr,
  checkIterationTarget,
  elementTypeOf,
} from "./expr.ts";
import { walkStatements } from "./expr-walk.ts";
import { declareFolds } from "./fold-place.ts";
import { inferType, isReported, prim } from "./infer.ts";
import { classifyMember, undefMemberError, unplacedMemberMessage } from "./members.ts";
import { nestedScopes } from "./nested-scopes.ts";
import { armPatterns, checkMatchedType } from "./patterns.ts";
import { triggerBinds, unfilledBinds, unfilledValues } from "./payload-binds.ts";
import { refusedLiterals } from "./refused-literal.ts";
import { misleadingLayout } from "./statement-layout.ts";
import { namedByHandler } from "./tile-collect.ts";
import { undefinedSelector } from "./undefined-name.ts";

/** The scope a reducer's statements are checked in. */
type ReducerCtx = Ctx & {
  /** The names a statement nested in the body being checked ended: they end with the body too. */
  endedInBody: Set<string>;
};

export function checkReducer(r: ReducerDef, sym: SymbolTable, errors: KumikiError[]): void {
  const emptyValues = unfilledValues(r, sym);
  const ctx: ReducerCtx = {
    kind: "reducer",
    localBinds: new Set(),
    localTypes: new Map(),
    localBinders: new Map(),
    capsAvailable: new Set(sym.app?.caps ?? []),
    unfilledBinds: new Map([...unfilledBinds(r, sym), ...emptyValues]),
    endedScopes: new Map(),
    nestedScopes: nestedScopes(r.do),
    endedInBody: new Set(),
  };
  const handed = handedOver(r.on);
  if (handed) {
    ctx.namingTrigger = namingTrigger(handed);
    const boundAt = new Map<string, number>();
    const types = handedOverTypes(r, sym);
    handed.binds.forEach((b, i) => {
      if (b.name === "_") return;
      // A bind refused here is untyped, so a read of it is not a second report.
      let type = types[i] ?? null;
      if (isCapitalised(b.name)) {
        type = null;
        if (!boundAt.has(b.name)) {
          const names = handed.binds.map((bind) => bind.name);
          errors.push(capitalisedBindError(b.name, handed.head, names, b.pos));
        }
        boundAt.set(b.name, i + 1);
      } else if (RESERVED_BIND_NAMES.has(b.name)) {
        type = null;
        errors.push({
          code: "E0121",
          kind: "reserved-bind-name",
          message:
            `"${b.name}" is a positional binding the compiler declares in every reducer ` +
            `body, so a bind of the trigger cannot also take the name — the two declarations ` +
            `collide and the module does not load. Rename the bind`,
          pos: b.pos,
        });
      } else {
        const first = boundAt.get(b.name);
        if (first === undefined) boundAt.set(b.name, i + 1);
        else {
          type = null;
          errors.push({
            code: "E0123",
            kind: "duplicate-effect-bind",
            message:
              `"${b.name}" is bound twice in this trigger: it names $${first} and then ` +
              `$${i + 1}, so the two binds are peers — nothing nests them, the second does ` +
              `not shadow the first, and $${first} has no name left to read it by. Rename ` +
              `one, or write "_" for a positional the reducer does not read`,
            pos: b.pos,
          });
        }
      }
      if (!emptyValues.has(b.name)) bindLocal(ctx, b.name, type);
    });
  }
  if (r.on.kind === "EffectEvent") {
    const { effect: name, outcome, effectPos: pos } = r.on;
    const unresolved = effectOutcomeError({ name, outcome, pos }, sym);
    if (unresolved) errors.push(unresolved);
  }
  const lifecycleTile = r.on.kind === "LifecycleEvent" ? r.on.tileTarget : undefined;
  if (lifecycleTile && !sym.tiles.has(lifecycleTile.name)) {
    const { event, name: tile, pos: tilePos } = lifecycleTile;
    errors.push(undefinedSelector(r.name, event, { tile, tilePos, takesId: false }, sym));
  }
  checkRoutePattern(r, sym, errors);
  if (r.on.kind === "UiEvent" && r.on.selector.tile !== "_" && !sym.tiles.has(r.on.selector.tile)) {
    errors.push(
      undefinedSelector(r.name, `ui.${r.on.ev}`, { ...r.on.selector, takesId: true }, sym),
    );
  }
  if (r.on.kind === "UiEvent") {
    for (const key of r.on.keys ?? []) {
      const read = readKeyChord(key.text);
      if (!isKeyChord(read)) errors.push(unknownKey(read, key.pos));
    }
  }
  if (r.on.kind === "UiEvent" && r.on.selector.tile !== "_" && r.on.selector.id !== undefined) {
    const def = sym.tiles.get(r.on.selector.tile);
    if (def !== undefined && !namedByHandler(r.name, sym)) {
      const wired = sym.elements.ids(def.name, r.on.ev);
      if (wired.known && wired.ids.size > 0 && !wired.ids.has(r.on.selector.id)) {
        const actual = [...wired.ids]
          .sort()
          .map((v) => `"${v}"`)
          .join(" | ");
        errors.push({
          code: "E0212",
          kind: "selector-id-mismatch",
          message:
            `Reducer "${r.name}" subscribes to ui.${r.on.ev}(${r.on.selector.tile}#${r.on.selector.id}) ` +
            `but every element of tile "${r.on.selector.tile}" that hands "${r.on.ev}" to a reducer has id ${actual} ` +
            `— this selector can never match`,
          pos: r.on.pos,
        });
      }
    }
  }
  if (r.on.kind === "UiEvent" && r.on.selector.tile !== "_") {
    const { ev, selector } = r.on;
    const allowed = UI_EVENT_TILE_KINDS[ev];
    if (allowed != null) {
      const descendants = sym.tileKinds.subscribed(selector.tile);
      // A scroll counts only where one may take focus, which a scroll holding a control never does.
      const unfocusedScroll =
        allowed.has("scroll") &&
        descendants.has("scroll") &&
        !sym.tileKinds.focusableScroll(selector.tile);
      const takesFocus = focusReach(ev) !== undefined;
      const hasMatch =
        (takesFocus && sym.tileKinds.stops.subscribed(selector.tile)) ||
        [...descendants].some((k) => allowed.has(k) && !(k === "scroll" && unfocusedScroll));
      if (descendants.size > 0 && !hasMatch) {
        const outlet = descendants.has(OUTLET) && sym.elements.outletFilled(selector.tile);
        const reason = uiEventMismatchReason(ev, selector.tile, descendants, {
          outlet,
          unfocusedScroll,
        });
        errors.push({
          code: "W0212",
          kind: "ui-event-tile-mismatch",
          severity: "warning",
          message:
            `Reducer "${r.name}" subscribes to ui.${ev}(${selector.tile}) but ${reason} ` +
            `(DOM-allowed: ${[...allowed, ...(takesFocus ? ["any tile with a tab-stop"] : [])].join(", ")}; observed in body: ${[...descendants].sort().join(", ")}). ` +
            `The handler is silently dropped.`,
          pos: r.on.pos,
        });
      }
    }
  }
  // A prefetch target fired by its own trigger is handed no route, so its `$route` is typed only
  // when that trigger is a route one too.
  const payload = uiPayload(r, sym);
  if (payload !== null) ctx.uiEvent = { on: r.on, payload };
  const types = {
    $el: payload?.type ?? null,
    $event: payload?.type ?? eventPayloadType(r.on),
    $route: triggerBinds(r.on).has("$route") ? refType("Route") : null,
  };
  for (const [name, type] of Object.entries(types)) {
    if (!ctx.unfilledBinds?.has(name)) bindLocal(ctx, name, type);
  }

  const writtenRoots = new Set<string>();
  for (const stmt of r.do) checkStmt(stmt, sym, errors, ctx, writtenRoots);
  for (const past of r.laidOutPast ?? []) errors.push(misleadingLayout(past));
}

/** E0251 for a key that there is none of, or that has to be written another way. */
function unknownKey({ problem, meant }: NoKeyChord, pos: Pos): KumikiError {
  const error = { code: "E0251", kind: "unknown-key", message: problem, pos };
  return meant.length > 0 ? { ...error, didYouMean: meant, namePos: insideQuotes({ pos }) } : error;
}

// The routed tile is lowered as its own route target, outside the tile that holds the outlet,
// so no subscription on that tile reaches whatever the route puts there.
const OUTLET = "route-outlet";

/** What the tree says beyond its kinds: a route fills its outlet; no scroll in it takes focus. */
type TreeFacts = { readonly outlet: boolean; readonly unfocusedScroll: boolean };

function uiEventMismatchReason(
  ev: UiEventKind,
  tile: string,
  kinds: ReadonlySet<string>,
  facts: TreeFacts,
): string {
  const outlet = facts.outlet ? [outletClause(ev, tile)] : [];
  const unheard = firesUnheardClauses(ev, kinds);
  const unreached = [
    ...wrappedUnreached(ev, kinds).map((g) => wrappedClause(ev, g)),
    ...(facts.unfocusedScroll ? [unfocusedScrollClause(ev)] : []),
  ];
  const clauses = [...outlet, ...unheard, ...unreached];
  if (clauses.length === 0) return `tile "${tile}" has no descendant that fires "${ev}"`;
  // The heading names what the event misses. A listener's clause and a renderer's never stand
  // together: only key, focus and blur leave a listener unreached, and no row records a kind that
  // fires unheard under them. The outlet's clause stands under either heading.
  const missed = unreached.length > 0 ? "listener" : "reducer";
  return `"${ev}" never reaches a ${missed} in tile "${tile}": ${clauses.join("; ")}`;
}

function outletClause(ev: UiEventKind, tile: string): string {
  return (
    `the tile its route-outlet shows is picked by the route at runtime and compiled as its own ` +
    `route target, so ui.${ev}(${tile}) is not lifted onto it — subscribe to that tile instead`
  );
}

function declaredRoutePatterns(
  app: AppDef,
  sym: SymbolTable,
): { renders: string[]; redirects: Set<string> } {
  const renders: string[] = [];
  const redirects = new Set<string>();
  const subRoutes = [...sym.tiles.values()].flatMap((t) => t.subRoutes ?? []);
  for (const { path, tile } of [...app.routes, ...subRoutes]) {
    if (tile.startsWith(">>")) redirects.add(path);
    else if (!renders.includes(path)) renders.push(path);
  }
  return { renders, redirects };
}

// With no `app` there are no routes to compare against, and E0003 is the report.
function checkRoutePattern(r: ReducerDef, sym: SymbolTable, errors: KumikiError[]): void {
  const target = r.on.kind === "LifecycleEvent" ? r.on.routePattern : undefined;
  if (!target || !sym.app) return;
  const { renders, redirects } = declaredRoutePatterns(sym.app, sym);
  // The router shows `/404` whether the app declares one or leaves it to the built-in page.
  if (target.pattern === "/404" || renders.includes(target.pattern)) return;
  const quoted = JSON.stringify(target.pattern);
  const why = redirects.has(target.pattern)
    ? `${quoted} is a redirect (->>), which the router follows before any route is shown, so the subscription never fires`
    : `no route is declared at ${quoted}, so the subscription never fires: the argument is compared to the keys of app.routes and of every sub-routes map character for character`;
  const declared =
    renders.length > 0
      ? `Declared routes: ${renders.map((p) => JSON.stringify(p)).join(", ")}`
      : "The app declares no routes";
  errors.push({
    code: "E0228",
    kind: "undef-route-pattern",
    message: `Reducer "${r.name}" subscribes to ${target.event}(${quoted}), but ${why}. ${declared}`,
    pos: target.pos,
  });
}

/** The type a panic's trigger hands `$event`, or `null` for any other trigger. */
export function eventPayloadType(on: ReducerDef["on"]): TypeExpr | null {
  if (on.kind !== "LifecycleEvent") return null;
  if (on.name === "app.error") return refType("PanicInfo");
  if (on.name.startsWith("route.error(")) return refType("RouteErrorInfo");
  return null;
}

/**
 * The props the reducers of `program` read off the element that fired their event, as `$el.name` or
 * `$el["name"]`. The runtime hands that element over as `$event` too.
 */
export function elReads(program: Program): ElReads {
  const names = new Set<string>();
  let whole = false;
  for (const def of program.defs) {
    if (def.kind !== "ReducerDef") continue;
    if (def.on.kind !== "UiEvent") continue;
    const isEl = (e: Expr): boolean =>
      e.kind === "Ref" && (e.name === "$el" || e.name === "$event");
    const readByName = new Set<Expr>();
    walkStatements(def.do, (e) => {
      // Neither name is typed, so a member that takes no argument is read of the element itself.
      if (e.kind === "FieldAccess" && isEl(e.base) && memberArity(e.field)?.min !== 0) {
        names.add(e.field);
        readByName.add(e.base);
      } else if (e.kind === "Index" && isEl(e.base) && e.index.kind === "Str") {
        names.add(e.index.value);
        readByName.add(e.base);
      } else if (isEl(e) && !readByName.has(e)) {
        whole = true;
      }
    });
  }
  return { names, whole };
}

function checkStmt(
  s: Statement,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: ReducerCtx,
  writtenRoots: Set<string>,
): void {
  if (s.kind === "ForStmt") {
    checkIterationTarget(s.iter, sym, errors, ctx);
    checkValueName(s.bind, "`for` variable", s.bindPos, errors);
    const reported = isReported(s.iter, sym, ctx);
    const bind = (inner: Ctx) =>
      bindLocal(inner, s.bind, elementTypeOf(s.iter, sym, ctx), undefined, reported);
    checkBodies("for", [{ stmts: s.body, bind }], sym, errors, ctx, writtenRoots);
    return;
  }
  if (s.kind === "IfStmt") {
    checkExpr(s.cond, sym, errors, ctx);
    checkCondition(s.cond, inferType(s.cond, sym, ctx), sym, errors, '"if"');
    const branches = [{ stmts: s.consequent }, { stmts: s.alternate }];
    checkBodies("if", branches, sym, errors, ctx, writtenRoots);
    return;
  }
  if (s.kind === "MatchStmt") {
    checkExpr(s.scrutinee, sym, errors, ctx);
    const scrutType = checkMatchedType(s, sym, errors, ctx);
    const patterns = armPatterns(s, scrutType, sym, errors);
    const arms = s.arms.map((arm) => ({
      stmts: arm.body,
      bind: (inner: Ctx) => patterns.check(arm.pattern, inner),
    }));
    checkBodies("match", arms, sym, errors, ctx, writtenRoots);
    patterns.finish();
    return;
  }
  if (s.kind === "BlockStmt") {
    checkBodies("block", [{ stmts: s.body }], sym, errors, ctx, writtenRoots);
    return;
  }
  if (s.kind === "NoopStmt") return;
  if (s.kind === "LetStmt") {
    checkValueName(s.name, "`let`", s.namePos, errors);
    checkExpr(s.rhs, sym, errors, ctx);
    bindLocal(ctx, s.name, inferType(s.rhs, sym, ctx), undefined, isReported(s.rhs, sym, ctx));
    return;
  }
  if (s.kind === "Emit") {
    checkEmitTarget(s, sym, errors, ctx);
    checkEffectArgs(s.effect, s.args, sym, errors, ctx, { emitted: true });
    return;
  }
  if (s.kind === "StopTimer") {
    if (!sym.timerNames.has(s.name)) {
      errors.push({
        code: "E0106",
        kind: "undef-timer",
        message: `stop-timer refers to undefined timer name "${s.name}"`,
        pos: s.namePos,
      });
    }
    return;
  }
  if (s.kind === "PanicStmt") {
    checkExpr(s.message, sym, errors, ctx);
    checkAgainst(s.message, prim("Text", s.pos), sym, errors, ctx);
    return;
  }
  const root = lvalueRoot(s.lvalue);
  if (!sym.slots.has(root)) {
    errors.push({
      code: "E0103",
      kind: "undef-slot",
      message: `Assignment to undefined slot "${root}"`,
      pos: s.pos,
      ...boundNames(ctx),
    });
  }
  const shape = lvalueShape(s.lvalue);
  if (writtenRoots.has(shape)) {
    errors.push({
      code: "E0601",
      kind: "duplicate-write",
      message: `Slot path "${shape}" is written more than once in this reducer`,
      pos: s.pos,
    });
  }
  writtenRoots.add(shape);
  checkLvalue(s.lvalue, sym, errors, ctx);
  const declared = lvalueType(s.lvalue, sym);
  declareFolds(s.rhs, declared, sym);
  checkExpr(s.rhs, sym, errors, ctx);
  const before = errors.length;
  checkAgainst(s.rhs, declared, sym, errors, ctx);
  if (errors.length === before) errors.push(...refusedLiterals(s.lvalue, s.rhs, sym));
}

// A read moved into the body would still be after an expression that ended the name last.
function endedByStatement(ctx: Ctx, name: string): boolean {
  const kind = ctx.endedScopes.get(name)?.kind;
  return kind === "if" || kind === "for" || kind === "match" || kind === "block";
}

/**
 * The bodies of one `if`, `for` or `match`, or of one block, checked in order. They are mutually
 * exclusive, so each starts from the slots written before the statement.
 *
 * A name the body declares and `ctx` does not bind ends with the body, as does a name a statement
 * nested in it ended, unless an expression later in the body ended it again; `ctx.endedScopes`
 * records it under `kind`. A read of it in a later body of the same statement is in a sibling of
 * the body that declared it.
 */
function checkBodies(
  kind: StatementScope,
  bodies: readonly { stmts: Statement[]; bind?: (inner: Ctx) => void }[],
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: ReducerCtx,
  writtenRoots: Set<string>,
): void {
  const ended = new Set<string>();
  const writes: Set<string>[] = [];
  for (const { stmts, bind } of bodies) {
    const inner: ReducerCtx = { ...innerScope(ctx), endedInBody: new Set() };
    const bodyWrites = new Set(writtenRoots);
    bind?.(inner);
    for (const st of stmts) checkStmt(st, sym, errors, inner, bodyWrites);
    for (const name of [...inner.localBinds, ...inner.endedInBody]) {
      if (ctx.localBinds.has(name)) continue;
      if (!inner.localBinds.has(name) && !endedByStatement(ctx, name)) continue;
      ctx.endedScopes.set(name, { kind, sibling: true });
      ended.add(name);
    }
    writes.push(bodyWrites);
  }
  for (const name of ended) {
    ctx.endedScopes.set(name, { kind, sibling: false });
    ctx.endedInBody.add(name);
  }
  for (const set of writes) for (const r of set) writtenRoots.add(r);
}

function lvalueShape(lv: Lvalue): string {
  if (lv.kind === "LSlot") return lv.name;
  const parts: string[] = [];
  let cur: Lvalue = lv;
  while (cur.kind !== "LSlot") {
    if (cur.kind === "LField") parts.unshift(`.${cur.field}`);
    else parts.unshift("[]");
    cur = cur.base;
  }
  return cur.name + parts.join("");
}

function lvalueRoot(lv: Lvalue): string {
  while (lv.kind !== "LSlot") {
    lv = lv.base;
  }
  return lv.name;
}

function checkLvalue(lv: Lvalue, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): void {
  if (lv.kind === "LSlot") return;
  // The base is written first, so its diagnostics come first, as in a read.
  checkLvalue(lv.base, sym, errors, ctx);
  if (lv.kind === "LIndex") {
    checkExpr(lv.index, sym, errors, ctx);
    checkIndexStep(lvalueType(lv.base, sym), lv.index, "write", lv.pos, sym, errors, ctx);
  } else {
    const raw = lvalueType(lv.base, sym);
    const base = unaliasType(raw, sym);
    if (base) {
      lv.accessKind = "shortcut";
      checkMemberLvalue(lv, raw, base, sym, errors);
    }
  }
}

function checkMemberLvalue(
  lv: Lvalue & { kind: "LField" },
  raw: TypeExpr | null,
  base: TypeExpr,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const member = classifyMember(raw, lv.field, sym);
  switch (member) {
    case "field":
      lv.accessKind = "field";
      return;

    case "member":
    case "union-member": {
      const message = unplacedMemberMessage(member, raw, base, lv.field, "assign", sym);
      if (message !== null) {
        errors.push({ code: "E0602", kind: "unassignable-member", message, pos: lv.pos });
      }
      return;
    }

    case "unknown":
      errors.push(undefMemberError(raw, base, lv.field, lv.pos, sym, {}));
      return;

    case "undecidable":
      // A receiver we do not fully understand. Silent, exactly as on the read
      // side: a false error on a dynamic receiver is worse than the silence.
      return;

    default:
      assertNever(member);
  }
}
