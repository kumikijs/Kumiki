import { assignable, typeToString } from "../assignable.ts";
import {
  type Expr,
  insideQuotes,
  isTileExpr,
  type Pos,
  type TileArg,
  type TileDef,
  type TileExpr,
  type TileProp,
  type TypeExpr,
  type UiEventKind,
} from "../ast.ts";
import { targetAsWritten } from "../bind-target.ts";
import {
  BUILTIN_TILES,
  contentArg,
  contentReading,
  positionalIsTile,
  shownInPlaceOfPositional,
  tileNamedAt,
} from "../builtins.ts";
import {
  offOriginRedirects,
  type RouteMapEntry,
  redirectCycles,
  staticPaths,
  unboundRedirectNames,
} from "../redirects.ts";
import { shadowingRoute } from "../route-rank.ts";
import { rendersThroughShow } from "../shown-props.ts";
import {
  firesUnheardClauses,
  focusReach,
  HANDLER_NAMES,
  HANDLER_PROP_TILES,
  handlerReducerName,
  liftForHandler,
  mayHoldFocus,
  unfocusableClauses,
  wrappedClause,
  wrapperNeverReceives,
} from "../ui-lifts.ts";
import { duplicateSubRoutes } from "../uniqueness.ts";
import { checkAgainst } from "./against.ts";
import { checkAnimatedRows } from "./animated-rows.ts";
import {
  bindNamesNoPlace,
  checkBindStrictProp,
  checkBindTargetRoot,
  checkBindTargetSteps,
  checkDroppedBind,
  checkErrorField,
  checkFieldBindType,
  checkInputLimits,
  checkRequiredRadio,
  checkSecondSpelling,
  checkToggleBind,
  tileAsErrorField,
} from "./bind.ts";
import { checkBreakpointKeys } from "./breakpoint-keys.ts";
import { checkCallee } from "./callee.ts";
import { checkValueName } from "./capitalised-names.ts";
import {
  bindLocal,
  type Ctx,
  checkArms,
  endScope,
  innerScope,
  type KumikiError,
  propOf,
  type SymbolTable,
  severityOf,
} from "./context.ts";
import {
  checkCondition,
  checkExpr,
  checkIterationTarget,
  elementTypeOf,
  letInScope,
  noteShown,
  readApart,
  refuseRenderedHandle,
} from "./expr.ts";
import { declareFolds } from "./fold-place.ts";
import { inferType, isReported } from "./infer.ts";
import { nestedScopes } from "./nested-scopes.ts";
import { checkLinkTarget } from "./path-params.ts";
import {
  armScope,
  checkArmsAfterNestedMatch,
  checkMatchedType,
  checkPatternAgainstType,
  checkPatternBinds,
  matchedType,
  warnOfMissingArms,
} from "./patterns.ts";
import { checkPropWords } from "./prop-words.ts";
import { checkRedirectTargets } from "./route-targets.ts";
import { checkShorthandTokens } from "./style-token.ts";
import {
  checkA11y,
  checkBuiltinProp,
  checkButtonType,
  checkIconName,
  checkPropIsRead,
  checkRuntimeAttrs,
  checkSelectBind,
  declareBuiltinProp,
} from "./tile-props.ts";
import { resolveType } from "./types.ts";
import { undefinedTile } from "./undefined-name.ts";

export function checkTile(tile: TileDef, sym: SymbolTable, errors: KumikiError[]): void {
  const ctx: Ctx = {
    kind: "tile",
    localBinds: new Set(),
    localTypes: new Map(),
    localBinders: new Map(),
    endedScopes: new Map(),
    nestedScopes: nestedScopes(tile.body),
    callScopes: sym.callScopes,
  };
  if (tile.in) {
    resolveType(tile.in, sym, errors);
    bindLocal(ctx, "$1", tile.in, "input");
  }
  checkTileExpr(tile.body, sym, errors, ctx, { kind: "body" });
  if (tile.errorBoundary !== undefined && !sym.tiles.has(tile.errorBoundary)) {
    const message = `Tile "${tile.name}" declares error-boundary "${tile.errorBoundary}", which is not a tile`;
    const pos = tile.errorBoundaryPos ?? tile.pos;
    errors.push(undefinedTile(tile.errorBoundary, pos, sym, "defined", message));
  }
  checkBoundaryFallback(tile, sym, errors);
  if (tile.subRoutes) checkSubRoutes(tile, sym, errors);
}

function checkBoundaryFallback(tile: TileDef, sym: SymbolTable, errors: KumikiError[]): void {
  if (tile.errorBoundary === undefined) return;
  const fallback = sym.tiles.get(tile.errorBoundary);
  if (fallback === undefined) return; // E0105
  let declared: string;
  if (fallback.in === undefined) {
    if (!readsUndeclaredInput(fallback, sym)) return;
    declared = "declares no in= but reads $1";
  } else {
    const panicInfo: TypeExpr = { kind: "TypeRef", name: "PanicInfo", pos: fallback.pos };
    if (assignable(panicInfo, fallback.in, sym)) return;
    declared = `declares in=${typeToString(fallback.in)}`;
  }
  errors.push({
    code: "E0220",
    kind: "boundary-fallback-input",
    message:
      `Tile "${tile.name}" uses "${fallback.name}" as its error-boundary, which ${declared} — ` +
      `a fallback is applied to the panic, so it receives a PanicInfo as $1 and must declare ` +
      `in=PanicInfo`,
    pos: tile.errorBoundaryPos ?? tile.pos,
  });
}

function readsUndeclaredInput(tile: TileDef, sym: SymbolTable): boolean {
  const seen: Pos[] = [];
  const ctx: Ctx = {
    kind: "tile",
    localBinds: new Set(),
    localTypes: new Map(),
    localBinders: new Map(),
    endedScopes: new Map(),
    // No hint from this table would be read: only the input reads are kept.
    nestedScopes: new Map(),
    undeclaredInputReads: seen,
  };
  checkTileExpr(tile.body, sym, [], ctx, { kind: "body" });
  return seen.length > 0;
}

export function checkRouteTargetArity(
  entry: { path: string; tile: string; tilePos?: Pos; pathPos: Pos },
  where: string,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const target = sym.tiles.get(entry.tile);
  if (!target?.in) return;
  errors.push({
    code: "E0213",
    kind: "call-arity-mismatch",
    message: `${where} targets tile "${entry.tile}", which expects 1 argument(s) — a route target is rendered with none`,
    pos: entry.tilePos ?? entry.pathPos,
  });
}

/** A loop through a parameter or a wildcard is not visible in the table, and is the runtime's to stop. */
export function checkRedirects(
  entries: readonly RouteMapEntry[],
  sym: SymbolTable,
  errors: KumikiError[],
  ownedElsewhere: ReadonlySet<string> = new Set(),
): void {
  for (const { entry, target } of offOriginRedirects(entries)) {
    errors.push({
      code: "E0125",
      kind: "redirect-off-origin",
      message:
        `Redirect "${entry.path}" ->> "${target}" leaves the app: a redirect lands on a path ` +
        `this app serves, and "${target}" names an origin of its own — to send a visitor ` +
        `there, render a link(to="${target}")`,
      pos: entry.pathPos,
    });
  }
  for (const { entry, target, name } of unboundRedirectNames(entries)) {
    errors.push({
      code: "E0125",
      kind: "redirect-unbound-param",
      message: `Redirect "${entry.path}" ->> "${target}" names "${name}", which "${entry.path}" does not bind`,
      pos: entry.pathPos,
    });
  }
  checkRedirectTargets(entries, sym, errors);
  for (const { first, loop } of redirectCycles(entries, ownedElsewhere)) {
    errors.push({
      code: "E0010",
      kind: "redirect-cycle",
      message: `Redirect "${first.path}" comes back to itself (${loop.join(" ->> ")})`,
      pos: first.pathPos,
    });
  }
}

function checkSubRoutes(tile: TileDef, sym: SymbolTable, errors: KumikiError[]): void {
  const subRoutes = tile.subRoutes;
  if (!subRoutes) return;
  for (const sr of subRoutes) {
    if (sr.path === "/404") {
      // The router matches no sub-route against `/404`, so the entry is dead whatever it targets;
      // removing it is the repair, which leaves its target nothing to answer for.
      errors.push({
        code: "E0001",
        kind: "404-in-sub-routes",
        message:
          `Tile "${tile.name}" has a sub-route at "/404", which is reserved for the app's ` +
          `fallback — no sub-route is matched against it. Remove it: a child path that no ` +
          `sub-route matches renders the sub-route tile at the parent's own path if there ` +
          `is one, or else the app's "/404"`,
        pos: sr.pathPos,
      });
      continue;
    }
    if (sr.tile.startsWith(">>")) continue; // a redirect names a path, not a tile
    const where = `Sub-route "${sr.path}" in tile "${tile.name}"`;
    if (!sym.tiles.has(sr.tile)) {
      const message = `${where} targets undefined tile "${sr.tile}"`;
      errors.push(undefinedTile(sr.tile, sr.tilePos ?? tile.pos, sym, "defined", message));
    }
    checkRouteTargetArity(sr, where, sym, errors);
  }
  for (const dup of duplicateSubRoutes(subRoutes)) {
    errors.push({
      code: "E0112",
      kind: "duplicate-sub-route",
      message: `Sub-route path "${dup.name}" is declared more than once in tile "${tile.name}"`,
      pos: dup.pos,
    });
  }
  const app = sym.app;
  const routes = app?.routes ?? [];
  const parents = routes.filter((r) => !r.tile.startsWith(">>") && r.tile === tile.name);
  const shadowed = shadowedSubRoutes(subRoutes, parents, routes);
  // A top-level static route owns its path ahead of the parent's `/*`, and so does an entry that
  // takes every path of a key, so the map never sees those paths.
  checkRedirects(
    subRoutes,
    sym,
    errors,
    new Set([...staticPaths(routes), ...staticPaths([...shadowed.keys()])]),
  );
  if (!app) return;
  if (parents.length === 0) {
    errors.push({
      code: "E0111",
      kind: "orphan-sub-routes",
      message: `Tile "${tile.name}" declares sub-routes but is not the target of any route in app.routes`,
      pos: tile.pos,
    });
    return;
  }
  for (const parent of parents) {
    if (!parent.path.endsWith("/*")) {
      errors.push({
        code: "E0114",
        kind: "sub-routes-without-wildcard-parent",
        message: `Tile "${tile.name}" declares sub-routes but its parent route "${parent.path}" is not a wildcard pattern (must end with "/*")`,
        pos: tile.pos,
      });
    }
  }
  reportShadowedSubRoutes(tile, shadowed, parents, sym, errors);
  // The runtime fills the first outlet anywhere in the tree the tile renders, so an outlet in
  // a layout helper counts, and one a builtin drops does not.
  if (!sym.tileKinds.rendered(tile.name).has("route-outlet")) {
    errors.push({
      code: "E0113",
      kind: "sub-routes-without-outlet",
      message: `Tile "${tile.name}" declares sub-routes but renders no "route-outlet", in its body or in any tile it renders — the matched child would have nowhere to render`,
      pos: tile.pos,
    });
  }
}

/** Each sub-route that an app.routes entry takes every path of ahead of the parent, with that entry. */
function shadowedSubRoutes(
  subRoutes: readonly RouteMapEntry[],
  parents: readonly RouteMapEntry[],
  routes: readonly RouteMapEntry[],
): Map<RouteMapEntry, RouteMapEntry> {
  const out = new Map<RouteMapEntry, RouteMapEntry>();
  for (const sr of subRoutes) {
    const by = shadowingRoute(sr, parents, routes);
    if (by) out.set(sr, by);
  }
  return out;
}

/** A sub-route whose every path an app.routes entry takes ahead of the parent is never reached. */
function reportShadowedSubRoutes(
  tile: TileDef,
  shadowed: ReadonlyMap<RouteMapEntry, RouteMapEntry>,
  parents: readonly RouteMapEntry[],
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const parentText =
    parents.length === 1
      ? `its parent "${parents[0]?.path}"`
      : `its parents ${parents.map((p) => `"${p.path}"`).join(", ")}`;
  for (const [sr, by] of shadowed) {
    const taken = by.tile.startsWith(">>")
      ? "follows that redirect there instead"
      : "renders that route there, without the parent";
    errors.push({
      code: "W0218",
      kind: "shadowed-sub-route",
      severity: "warning",
      message:
        `Sub-route "${sr.path}" in tile "${tile.name}" is never matched: every path it matches is ` +
        `matched by "${by.path}" in app.routes, which ranks ahead of ${parentText}, so the router ` +
        `${taken}${idleSubscribers(sr, tile, sym)}`,
      pos: sr.pathPos,
    });
  }
}

/**
 * The route events on a shadowed sub-route's key never fire, unless another entry declares the
 * same key: that one may be reached, and the reducers are named only when none does.
 */
function idleSubscribers(sr: RouteMapEntry, tile: TileDef, sym: SymbolTable): string {
  if (sr.tile.startsWith(">>")) return "";
  const sameKey = (e: RouteMapEntry) => e !== sr && e.path === sr.path && !e.tile.startsWith(">>");
  const elsewhere = [
    ...(sym.app?.routes ?? []),
    ...[...sym.tiles.values()].flatMap((t) => (t === tile ? [] : (t.subRoutes ?? []))),
  ];
  if (elsewhere.some(sameKey)) return "";
  const names = [...sym.reducers.values()]
    .filter((r) => r.on.kind === "LifecycleEvent" && r.on.routePattern?.pattern === sr.path)
    .map((r) => `"${r.name}"`);
  if (names.length === 0) return "";
  return names.length === 1
    ? `. Reducer ${names[0]} subscribes to it and never runs`
    : `. Reducers ${names.join(", ")} subscribe to it and never run`;
}

// `child` is a positional argument of a builtin that renders it only when it is a tile. The others
// hold a whole tile-expr, where the parser reads any name as a tile call.
type TilePlace =
  | { readonly kind: "child"; readonly of: string }
  | { readonly kind: "arm"; readonly of: "when" | "if" | "for" | "match" }
  | { readonly kind: "body" }
  | { readonly kind: "expect" };

type Occupant =
  | { readonly kind: "tile" }
  | ValueName
  | { readonly kind: "uncalled"; readonly name: string }
  | { readonly kind: "unknown"; readonly name: string };

// `out-of-scope` is a value read after the scope that declares it ends or before it begins: its
// E0103 says which scope it is.
type ValueName =
  | { readonly kind: "value" }
  | { readonly kind: "out-of-scope"; readonly error: KumikiError };

type NotATile = Exclude<Occupant, { readonly kind: "tile" }>;

// A variant tag no tile has, bare or applied, is resolved as the constructor it is wherever a value
// is read, though the parser made it a tile call, and so is one written where a value of its name is
// out of scope, as a builtin's name written alone is the builtin there.
//
// The parser reads every name in an arm or a body as a tile call, so a call of a name no tile has
// is resolved as a value, and so is a builtin's name written alone, which is the builtin's call when
// no value in scope has the name. In a container it reads a lower-cased name as an expression when
// it is written alone, or called and no builtin tile has it, and a program's tile of that name is
// taken before this (`tileNamedAt`), so a `Ref` here is a value or nothing; in both places a value of
// the same name, written alone, wins over a builtin.
function occupantOf(v: TileExpr, sym: SymbolTable, ctx: Ctx): Occupant;
function occupantOf(v: Expr, sym: SymbolTable, ctx: Ctx): NotATile;
function occupantOf(v: Expr | TileExpr, sym: SymbolTable, ctx: Ctx): Occupant {
  if (isTileExpr(v)) {
    if (v.kind !== "TileCall" || sym.tiles.has(v.name)) return { kind: "tile" };
    const builtin = BUILTIN_TILES.has(v.name);
    if (builtin && v.bare === undefined) return { kind: "tile" };
    const tag = sym.constructorTags.has(v.name);
    const value = valueNamed(v.name, v.pos, sym, ctx);
    if (value && !((builtin || tag) && value.kind === "out-of-scope")) return value;
    if (builtin) return { kind: "tile" };
    return tag ? { kind: "value" } : { kind: "unknown", name: v.name };
  }
  if (v.kind !== "Ref") return { kind: "value" };
  const value = valueNamed(v.name, v.pos, sym, ctx);
  if (value) return value;
  if (BUILTIN_TILES.has(v.name)) return { kind: "uncalled", name: v.name };
  return { kind: "unknown", name: v.name };
}

function namesTile(name: string, sym: SymbolTable): boolean {
  return BUILTIN_TILES.has(name) || sym.tiles.has(name);
}

// Resolved as an expression resolves it, with the diagnostics discarded: E0103 and E0116 are how
// those say a name names nothing, and null is that answer. The probe drops the collectors a probe
// further out may have set, so none of them hears of it.
function valueNamed(name: string, pos: Pos, sym: SymbolTable, ctx: Ctx): ValueName | null {
  if (name.startsWith("$")) return { kind: "value" };
  const { routeReadsSeen, fragmentFnCallsSeen, undeclaredInputReads, ...scope } = ctx;
  const asName: KumikiError[] = [];
  checkExpr({ kind: "Ref", name, pos }, sym, asName, scope);
  const undefinedName = asName.find((e) => e.code === "E0103");
  if (undefinedName === undefined) return { kind: "value" };
  if (undefinedName.endedScope !== undefined || undefinedName.laterScope !== undefined) {
    return { kind: "out-of-scope", error: undefinedName };
  }
  return callsValue(name, pos, sym, scope) ? { kind: "value" } : null;
}

// Whether a call of `name` calls what an expression calls, a `fn`: E0116 is how the callee check
// says nothing of that name is called.
function callsValue(name: string, pos: Pos, sym: SymbolTable, ctx: Ctx): boolean {
  const asCall: KumikiError[] = [];
  checkCallee(name, [], pos, sym, asCall, ctx);
  return !asCall.some((e) => e.code === "E0116");
}

function notATile(
  found: NotATile,
  place: TilePlace,
  written: Expr | TileExpr,
  sym: SymbolTable,
): KumikiError {
  const { pos } = written;
  if (found.kind === "unknown") {
    const bare = written.kind !== "TileCall" || written.bare === true;
    const of = place.kind === "child" && bare ? "builtin-called" : "any";
    return undefinedTile(found.name, pos, sym, of);
  }
  if (found.kind === "out-of-scope") return found.error;
  const rule =
    place.kind === "child"
      ? `${place.of} renders a positional argument only when it is a tile, so this one renders nothing`
      : `${placeName(place)} has to be a tile`;
  // A `let` is a value only as a child: where a whole tile-expr stands, the parser refuses one. A
  // positional argument is a `child` place only under a container, so the calls suggested here
  // render there.
  const message =
    found.kind === "uncalled"
      ? `\`${found.name}\` is a builtin tile named without its call: ${rule}. ` +
        `Call it — \`${found.name}()\``
      : `A value is not a tile: ${rule}. Show the value with a tile — \`text(…)\`` +
        (place.kind === "child" && isCallOrLet(written, sym)
          ? " — or write it where it is used, a `fn` call as `Card(f())` and a `let`'s value in place of its name"
          : "");
  return { code: "E0128", kind: "value-as-child", message, pos };
}

// The advice to write the value where it is used names the two values it is for, so it follows only
// those: a constructor, a literal or a slot is not written "as `Card(f())`".
function isCallOrLet(written: Expr | TileExpr, sym: SymbolTable): boolean {
  switch (written.kind) {
    case "Call":
    case "LetIn":
      return true;
    case "TileCall":
      return sym.fns.has(written.name);
    default:
      return false;
  }
}

function placeName(place: Exclude<TilePlace, { kind: "child" }>): string {
  switch (place.kind) {
    case "arm":
      return `${place.of === "if" ? "an" : "a"} \`${place.of}\` arm`;
    case "body":
      return "a tile's body";
    case "expect":
      return "a tile-test's `expect`";
  }
}

/** `place` is `null` for an argument no tile is rendered from, where a name is looked up as a tile only. */
export function checkTileExpr(
  t: TileExpr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  place: TilePlace | null,
): void {
  switch (t.kind) {
    case "TileFor": {
      checkValueName(t.bind, "`for` variable", t.bindPos, errors);
      checkIterationTarget(t.iter, sym, errors, ctx);
      const inner = innerScope(ctx);
      const element = elementTypeOf(t.iter, sym, ctx);
      checkAnimatedRows(t, element, sym, errors, ctx);
      bindLocal(inner, t.bind, element, "for", isReported(t.iter, sym, ctx));
      checkTileExpr(t.body, sym, errors, inner, { kind: "arm", of: "for" });
      endScope("for-expr", inner, ctx);
      return;
    }
    case "TileWhen":
      checkExpr(t.cond, sym, errors, ctx);
      checkCondition(t.cond, inferType(t.cond, sym, ctx), sym, errors, '"when"');
      checkTileExpr(t.body, sym, errors, ctx, { kind: "arm", of: "when" });
      return;
    case "TileIf":
      checkExpr(t.cond, sym, errors, ctx);
      checkCondition(t.cond, inferType(t.cond, sym, ctx), sym, errors, '"if"');
      checkTileExpr(t.consequent, sym, errors, ctx, { kind: "arm", of: "if" });
      checkTileExpr(t.alternate, sym, errors, ctx, { kind: "arm", of: "if" });
      return;
    case "TileMatch": {
      checkExpr(t.scrutinee, sym, errors, ctx);
      const scrutType = checkMatchedType(t, sym, errors, ctx);
      let patternsFit = true;
      checkArms(t.arms, ctx, (arm, inner) => {
        checkPatternBinds(arm.pattern, errors);
        const before = errors.length;
        checkPatternAgainstType(arm.pattern, scrutType, sym, errors, inner);
        if (errors.length > before) patternsFit = false;
        checkTileExpr(arm.body, sym, errors, inner, { kind: "arm", of: "match" });
      });
      if (patternsFit) {
        warnOfMissingArms(t, "tile", scrutType, sym, errors);
        checkArmsAfterNestedMatch(t, "tile", scrutType, sym, errors);
      }
      return;
    }
    case "TileNothing":
      return;
    case "TileCall":
      checkTileCall(t, sym, errors, ctx, place);
      return;
  }
}

function checkTileInput(
  t: TileExpr & { kind: "TileCall" },
  def: TileDef,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const positional = t.args.filter((a) => a.name === undefined);
  const wants = def.in ? 1 : 0;
  if (positional.length !== wants) {
    errors.push({
      code: "E0213",
      kind: "call-arity-mismatch",
      message: `Tile "${t.name}" expects ${wants} argument(s) but got ${positional.length}`,
      pos: t.pos,
    });
    return;
  }
  const arg = positional[0];
  if (!def.in || !arg) return;
  const value = arg.value;
  if (isTileExpr(value)) {
    errors.push({
      code: "E0201",
      kind: "type-mismatch",
      message: `Tile "${t.name}" expects a value of type ${typeToString(def.in)} but got a tile`,
      pos: value.pos,
    });
    return;
  }
  declareFolds(value, def.in, sym);
  checkAgainst(value, def.in, sym, errors, ctx);
}

/** `a`, `a or b`, `a, b or c`: the items as a choice of one. */
function alternatives(items: readonly string[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(", ")} or ${items.at(-1)}` : items.join("");
}

/** The content `t` writes and its `bind=` replaces, each reported and removed whole. */
function checkBoundContent(
  t: TileExpr & { kind: "TileCall" },
  errors: KumikiError[],
  ctx: Ctx,
): ReadonlySet<TileArg | TileProp> {
  if (t.name !== "editable" || propOf(t, "bind", ctx) === undefined) return new Set();
  const report = (said: string, pos: Pos, unrendered?: KumikiError["unrendered"]): void => {
    errors.push({
      code: "E0129",
      kind: "unrendered-arg",
      message:
        `${t.name} renders the value its \`bind=\` names, so ${said} is never rendered. ` +
        `Remove it, or make it the slot's initial value`,
      pos,
      ...(unrendered ? { unrendered } : {}),
    });
  };
  const args = t.args.filter((a) => a.name === undefined || a.name === "text");
  for (const a of args) {
    if (a.name === undefined) report("this argument", a.value.pos, "positional-bound");
    else report("`text=`", a.namePos, "text-bound");
  }
  const block = t.props.filter((p) => p.name === "text");
  for (const p of block) report("the block's `text`", p.pos);
  return new Set([...args, ...block]);
}

// Returns the `text=` argument it reports, which is moved or removed whole.
function checkUnrenderedArgs(
  t: TileExpr & { kind: "TileCall" },
  errors: KumikiError[],
): TileArg | undefined {
  const positional = t.args.filter((a) => a.name === undefined);
  const shown = shownInPlaceOfPositional(t.name);
  if (shown) {
    for (const a of positional) {
      errors.push({
        code: "E0129",
        kind: "unrendered-arg",
        message:
          `${t.name} renders no positional argument, so this one is never rendered. ` +
          (shown.length > 0
            ? `Write it as ${alternatives(shown.map((n) => `\`${n}=\``))}, or show it beside the ${t.name}`
            : `Show it beside the ${t.name}`),
        pos: a.value.pos,
        unrendered: "positional",
      });
    }
    return undefined;
  }
  const reading = contentReading(t.name);
  if (!reading) return undefined;
  positional.slice(1).forEach((a, i) => {
    errors.push({
      code: "E0129",
      kind: "unrendered-arg",
      message:
        `${t.name} renders its first positional argument only — positional argument ` +
        `${i + 2} is never rendered. Join the values (\`a + b\`, \`fmt(…)\`) or give ` +
        `each its own ${t.name}`,
      pos: a.value.pos,
      unrendered: "positional",
    });
  });
  const shadowed = reading.named === "text" && positional.length > 0;
  const aProp = reading.named === undefined && positional.length === 0;
  if (!shadowed && !aProp) return undefined;
  // `text=` and the block's `text` are one argument, each reported in the spelling written. Only
  // `text=` names a shape, since `kumiki fix` rewrites that spelling alone.
  const named = t.args.find((a) => a.name === "text");
  const spellings = [
    { said: "`text=`", pos: named?.namePos, tagged: true },
    { said: "the block's `text`", pos: t.props.find((p) => p.name === "text")?.pos, tagged: false },
  ];
  for (const { said, pos, tagged } of spellings) {
    if (!pos) continue;
    errors.push(
      shadowed
        ? {
            code: "E0129",
            kind: "unrendered-arg",
            message:
              `${t.name} renders its positional argument, so ${said} is never rendered — it is ` +
              `read only when no positional argument is written. Remove ${said} or the ` +
              `positional argument`,
            pos,
            ...(tagged ? { unrendered: "text-shadowed" as const } : {}),
          }
        : {
            code: "E0129",
            kind: "unrendered-arg",
            message:
              `content is positional: write \`${t.name}("…")\` — ${said} is a prop on ${t.name} ` +
              `and never renders (it is the label argument of button, link, label and editable)`,
            pos,
            ...(tagged ? { unrendered: "text-prop" as const } : {}),
          },
    );
  }
  return named;
}

// Returns the content when it holds a tile: it is moved whole, so nothing else in it is checked.
function checkTileAsContent(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): TileArg | TileProp | undefined {
  const content = contentArg(t);
  if (!content) return undefined;
  const tiles = tilesInContent(content.value, sym, ctx);
  const shown =
    content.kind === "TileProp"
      ? `${t.name} {${content.name}: x.show}`
      : content.name === undefined
        ? `${t.name}(x.show)`
        : `${t.name}(${content.name}=x.show)`;
  for (const tile of tiles) {
    errors.push({
      code: "E0236",
      kind: "tile-as-content",
      message:
        `A tile is not a value: ${t.name} shows a value as its content, so this tile is never ` +
        `rendered. Write the tile as a child of a container — \`column(when(c, …))\` — or show a ` +
        `value — \`${shown}\``,
      pos: tile.pos,
    });
  }
  return tiles.length > 0 ? content : undefined;
}

// The parser reads the content as an expression (but for a `when` or a `for`), so a tile there is
// told from a value by its name, as an expression resolves it: a call of a builtin or a program
// tile is a tile unless a `fn` has that name, and a program tile's bare name is a tile unless a
// value has it. A builtin's bare name stays the undefined name it is. A capitalised name is a
// variant tag to the parser, and a value when it is a constructor tag.
function tilesInContent(v: Expr | TileExpr, sym: SymbolTable, ctx: Ctx): (Expr | TileExpr)[] {
  if (isTileExpr(v)) return [v];
  switch (v.kind) {
    case "IfExpr":
      return [...tilesInContent(v.consequent, sym, ctx), ...tilesInContent(v.alternate, sym, ctx)];
    case "MatchExpr": {
      const scrutType = matchedType(inferType(v.scrutinee, sym, ctx), v.arms, sym);
      return v.arms.flatMap((arm) =>
        tilesInContent(arm.body, sym, armScope(arm, scrutType, sym, ctx)),
      );
    }
    case "LetIn":
      return tilesInContent(v.body, sym, letInScope(v, sym, ctx));
    case "Call":
      return namesTile(v.callee, sym) && !callsValue(v.callee, v.pos, sym, ctx) ? [v] : [];
    case "Ref":
      return sym.tiles.has(v.name) && valueNamed(v.name, v.pos, sym, ctx) === null ? [v] : [];
    case "Variant":
      return sym.tiles.has(v.name) && !sym.constructorTags.has(v.name) ? [v] : [];
    default:
      return [];
  }
}

/**
 * The values a builtin renders as text, as its lowering reads them: its content in either spelling
 * (on an `editable` that has a `bind=`, the value it binds in place of it), and `button`'s `text`
 * in either spelling.
 */
function renderedText(t: TileExpr & { kind: "TileCall" }, ctx: Ctx): Expr[] {
  const bound = t.name === "editable" ? propOf(t, "bind", ctx)?.value : undefined;
  const values = [
    bound ?? contentArg(t)?.value,
    t.name === "button" ? propOf(t, "text", ctx)?.value : undefined,
  ];
  return values.filter((v): v is Expr => v !== undefined && !isTileExpr(v));
}

function checkTileCall(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  place: TilePlace | null,
): void {
  ctx.callScopes?.set(t, ctx);
  const unknown = !namesTile(t.name, sym);
  if (place === null) {
    if (unknown) errors.push(undefinedTile(t.name, t.pos, sym));
  } else {
    const found = occupantOf(t, sym, ctx);
    if (found.kind !== "tile") errors.push(notATile(found, place, t, sym));
    // A value is reported whole, and an argument or a prop on it is moved with it.
    if (found.kind === "value" || found.kind === "out-of-scope") return;
  }
  const userTile = sym.tiles.get(t.name);
  if (userTile) checkTileInput(t, userTile, sym, errors, ctx);
  checkA11y(t, sym, errors, ctx);
  const boundContent = checkBoundContent(t, errors, ctx);
  const replaced = boundContent.size > 0;
  const unrenderedText = replaced ? undefined : checkUnrenderedArgs(t, errors);
  const tileContent = replaced ? undefined : checkTileAsContent(t, sym, errors, ctx);
  const errorFieldTile = tileAsErrorField(t, ctx);
  for (const value of renderedText(t, ctx)) {
    refuseRenderedHandle(value, `${t.name}(...)`, sym, errors, ctx);
  }
  checkIconName(t, sym, errors);
  checkButtonType(t, errors, ctx);
  checkRuntimeAttrs(t, errors);
  checkLinkTarget(t, sym, errors);
  checkBindStrictProp(t, errors);
  checkBindTargetSteps(t, sym, errors, ctx);
  checkBindTargetRoot(t, sym, errors, ctx);
  const dropsBind = checkDroppedBind(t, sym, errors, ctx);
  checkToggleBind(t, sym, errors, ctx);
  checkSelectBind(t, sym, errors, ctx);
  checkSecondSpelling(t, errors, ctx);
  checkRequiredRadio(t, errors, ctx);
  checkFieldBindType(t, sym, errors, ctx);
  checkInputLimits(t, sym, errors, ctx);
  if (t.name === "input") {
    const bindVal = propOf(t, "bind", ctx)?.value;
    const typeVal = propOf(t, "type", ctx)?.value;
    const isFileType = typeVal?.kind === "Str" && typeVal.value === "file";
    if (bindVal && isFileType) {
      errors.push({
        code: "E0205",
        kind: "bind-on-file-input",
        message: `input(type="file") does not support bind=${targetAsWritten(bindVal)}; receive files via a ui.change reducer with $event.files.head (see docs/spec/forms.md)`,
        pos: bindVal.pos,
      });
    }
    const isKnownNonFile =
      typeVal === undefined || (typeVal.kind === "Str" && typeVal.value !== "file");
    if (isKnownNonFile) {
      const observedType =
        typeVal === undefined
          ? `no type, defaults to "text"`
          : `type="${(typeVal as Expr & { kind: "Str" }).value}"`;
      for (const name of ["accept", "multiple"]) {
        const written = propOf(t, name, ctx);
        if (!written) continue;
        errors.push({
          code: "E0206",
          kind: "file-only-prop",
          message: `input prop "${name}" requires type="file" (got ${observedType}); accept/multiple are only valid on file inputs (see docs/spec/forms.md)`,
          pos: written.value.pos,
        });
      }
    }
  }

  for (const arg of t.args) {
    const v = arg.value;
    // Whether a positional argument is a tile or a value depends on the tile it is passed to,
    // so an undefined one leaves nothing to check it as.
    if (unknown && arg.name === undefined) continue;
    if (arg.name !== undefined && HANDLER_NAMES.has(arg.name)) {
      checkHandlerBinding(t, arg.name, "arg", v, sym, errors);
      continue;
    }
    // checkUnrenderedArgs reports this as E0129, tile or value; it is moved or removed whole, so
    // nothing inside it is checked.
    if (arg.name === undefined && shownInPlaceOfPositional(t.name)) continue;
    // checkBoundContent reports this as E0129; it is removed whole, so nothing inside it is checked.
    if (boundContent.has(arg)) continue;
    // checkUnrenderedArgs reports this `text=` as E0129; a tile in it is moved or removed whole, so
    // nothing inside it is checked.
    if (arg === unrenderedText && isTileExpr(v)) continue;
    // checkTileAsContent reports this as E0236; it is moved whole, so nothing inside it is checked.
    if (arg === tileContent) continue;
    // checkDroppedBind reports this as E0243; it is moved or removed whole, so nothing inside it is
    // checked.
    if (arg.name === "bind" && dropsBind) continue;
    // checkErrorField reports this as E0230, whose message says field= names a slot; it is replaced
    // whole, so nothing inside it is checked.
    if (v === errorFieldTile) continue;
    // Past the handler branch, only a `when` or a `for` parses as a tile in a named argument, and a
    // named argument is a prop.
    if (arg.name !== undefined && isTileExpr(v)) {
      errors.push(tileAsProp(t.name, arg.name, v.pos));
      continue;
    }
    const place: TilePlace | null =
      arg.name === undefined && positionalIsTile(t.name) ? { kind: "child", of: t.name } : null;
    if (isTileExpr(v)) {
      checkTileExpr(v, sym, errors, ctx, place);
      continue;
    }
    if (place !== null) {
      const named = tileNamedAt(t.name, arg, (name) => sym.tiles.get(name));
      if (named) {
        checkNamedChild(named.call, named.def, sym, errors, ctx);
        continue;
      }
      errors.push(notATile(occupantOf(v, sym, ctx), place, v, sym));
      continue;
    }
    if (arg.name !== undefined && checkNamingProp(t.name, arg.name, v, sym, errors)) continue;
    if (arg.name !== undefined) declareBuiltinProp(t.name, arg.name, v, sym);
    else if (!userTile) readApart(v, sym);
    checkPropValue(arg.name, v, sym, errors, ctx);
    if (shownWhereWritten(t.name, arg.name)) noteShown(v, sym, ctx);
    if (arg.name !== undefined) {
      checkBuiltinProp(t.name, arg.name, v, sym, errors, ctx);
      checkPropIsRead(t.name, arg.name, v, arg.namePos, sym, errors);
      checkShorthandTokens(t.name, arg.name, v, sym, errors, ctx);
      checkPropWords(t.name, arg.name, v, sym, errors, ctx);
      checkBreakpointKeys(t.name, arg.name, v, sym, errors, ctx);
    }
  }
  for (const prop of t.props) {
    if (boundContent.has(prop)) continue;
    // checkTileAsContent reports this as E0236; it is moved whole, so nothing inside it is checked.
    if (prop === tileContent) continue;
    // checkDroppedBind reports this as E0243; it is moved or removed whole, so nothing inside it is
    // checked.
    if (prop.name === "bind" && dropsBind) continue;
    if (HANDLER_NAMES.has(prop.name)) {
      checkHandlerBinding(t, prop.name, "prop", prop.value, sym, errors);
    } else if (!checkNamingProp(t.name, prop.name, prop.value, sym, errors)) {
      declareBuiltinProp(t.name, prop.name, prop.value, sym);
      checkPropValue(prop.name, prop.value, sym, errors, ctx);
      if (shownWhereWritten(t.name, prop.name)) noteShown(prop.value, sym, ctx);
      checkBuiltinProp(t.name, prop.name, prop.value, sym, errors, ctx);
      checkPropIsRead(t.name, prop.name, prop.value, prop.pos, sym, errors);
      checkShorthandTokens(t.name, prop.name, prop.value, sym, errors, ctx);
      checkPropWords(t.name, prop.name, prop.value, sym, errors, ctx);
      checkBreakpointKeys(t.name, prop.name, prop.value, sym, errors, ctx);
    }
  }
  checkErrorField(t, sym, errors, ctx);
}

// A program's tile at a child position, under any name, a builtin's included: only its input is
// checked, since every other check `checkTileCall` runs is a builtin's, keyed on its name, where
// the build renders the program's tile.
function checkNamedChild(
  call: TileExpr & { kind: "TileCall" },
  def: TileDef,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  checkTileInput(call, def, sym, errors, ctx);
  for (const { value } of call.args) {
    if (!isTileExpr(value)) checkExpr(value, sym, errors, ctx);
  }
}

/**
 * Reads a named argument's or a prop's value. A `bind=` target that names no place already has its
 * E0602 at its start, and an error the read reports there (E0213, for a member written without its
 * arguments) is the same step reported again.
 */
function checkPropValue(
  name: string | undefined,
  v: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const before = errors.length;
  checkExpr(v, sym, errors, ctx);
  if (name !== "bind" || !bindNamesNoPlace(v, errors.slice(0, before))) return;
  const atTarget = (e: KumikiError) =>
    severityOf(e) === "error" && e.pos.line === v.pos.line && e.pos.col === v.pos.col;
  errors.push(...errors.splice(before).filter((e) => !atTarget(e)));
}

// Every argument of a builtin is noted: codegen decides where it emits each kind which of them
// (`text`, `to`, `title`, `summary`, …) render as text, besides the captions and ARIA values
// `rendersThroughShow` names. A user tile's call site is shown where its key is, and where a prop
// replaces one of those its root renders.
function shownWhereWritten(tile: string, name: string | undefined): boolean {
  if (name === "key" || BUILTIN_TILES.has(tile)) return true;
  return name !== undefined && rendersThroughShow(tile, name);
}

function tileAsProp(tile: string, name: string, pos: Pos): KumikiError {
  return {
    code: "E0201",
    kind: "type-mismatch",
    message:
      `Named argument "${name}" on tile "${tile}" is a prop, and a prop's value cannot be a ` +
      `tile — nothing renders it. Write the tile as a positional child of a container — ` +
      `\`column(when(c, …))\` — or pass a value — \`${tile}(${name}=…)\``,
    pos,
  };
}

/**
 * Checks a prop whose value names a motion or a link's prefetch target, in either spelling; false
 * for any other prop.
 */
function checkNamingProp(
  tile: string,
  name: string,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
): boolean {
  if (name === "motion" && value.kind === "Str") {
    if (!sym.motions.has(value.value)) {
      errors.push({
        code: "E0107",
        kind: "undef-motion",
        message: `Reference to undefined motion "${value.value}"`,
        pos: insideQuotes(value),
      });
    }
    return true;
  }
  if (tile === "link" && name === "prefetch") {
    const reducer = value.kind === "Ref" ? value.name : value.kind === "Str" ? value.value : null;
    if (reducer === null) {
      errors.push({
        code: "E0201",
        kind: "type-mismatch",
        message: `link prefetch must be a reducer name`,
        pos: value.pos,
      });
    } else if (!sym.reducers.has(reducer)) {
      errors.push({
        code: "E0102",
        kind: "undef-reducer",
        message: `Reference to undefined reducer "${reducer}"`,
        pos: value.kind === "Str" ? insideQuotes(value) : value.pos,
      });
    }
    return true;
  }
  return false;
}

function checkHandlerBinding(
  call: TileExpr & { kind: "TileCall" },
  handler: string,
  form: "arg" | "prop",
  value: Expr | TileExpr,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  checkHandlerTarget(call, handler, value.pos, sym, errors);
  const name = handlerReducerName(value);
  if (name === null) {
    errors.push({
      code: "E0201",
      kind: "type-mismatch",
      message: `Event handler ${form} "${handler}" must be a reducer name`,
      pos: value.pos,
    });
    return;
  }
  if (!sym.reducers.has(name)) {
    errors.push({
      code: "E0102",
      kind: "undef-reducer",
      message: `Reference to undefined reducer "${name}"`,
      pos: value.pos,
    });
  }
}

function checkHandlerTarget(
  call: TileExpr & { kind: "TileCall" },
  handler: string,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const reach = handlerReach(handler);
  if (reach === null) return;
  if (reach.via === "renderer") {
    const because = notCalled(call.name, reach, sym);
    if (because === null) return;
    const fix = `Put it on ${tilesPhrase(reach.allowed)}, or subscribe with a reducer's on=ui.<event>(<Tile>)`;
    errors.push(inertHandler(call.name, handler, because, fix, pos));
    return;
  }
  const because =
    reach.via === "bubbling" ? notFocusedInside(call, sym) : notReceived(call.name, reach, sym);
  if (because === null) return;
  // A subscription on the same tile is W0212: the event reaches it no more than the handler.
  const fix =
    `Put it on ${tilesPhrase(reach.tiles)}, or subscribe with a reducer's ` +
    `on=ui.${reach.ev}(<Tile>) on a tile that takes focus itself`;
  errors.push(inertHandler(call.name, handler, because, fix, pos));
}

/**
 * Where a handler prop runs. A `renderer` one runs only on the kinds whose renderer calls it. The
 * others are attached to whatever element the tile produced, so what decides is whether `ev`
 * reaches that element: `at-target` where the element itself takes focus, `bubbling` where
 * anything in it does.
 */
type HandlerReach =
  | {
      readonly via: "renderer";
      readonly allowed: ReadonlySet<string>;
      readonly ev: UiEventKind | undefined;
    }
  | {
      readonly via: "at-target" | "bubbling";
      readonly ev: UiEventKind;
      readonly tiles: ReadonlySet<string>;
    };

function handlerReach(handler: string): HandlerReach | null {
  const allowed = HANDLER_PROP_TILES[handler];
  const lift = liftForHandler(handler);
  if (allowed != null) return { via: "renderer", allowed, ev: lift?.ev };
  if (lift === undefined || lift.tiles === null) return null;
  const via = focusReach(lift.ev);
  return via === undefined ? null : { via, ev: lift.ev, tiles: lift.tiles };
}

/** Why `tileName` drops a handler no renderer it renders calls, or `null` where one does. */
function notCalled(
  tileName: string,
  reach: HandlerReach & { via: "renderer" },
  sym: SymbolTable,
): string | null {
  const unheard = (kinds: Iterable<string>): string[] =>
    reach.ev === undefined ? [] : firesUnheardClauses(reach.ev, kinds);
  if (BUILTIN_TILES.has(tileName)) {
    if (reach.allowed.has(tileName)) return null;
    const [because = `${tileName} does not fire it`] = unheard([tileName]);
    return because;
  }
  if (!sym.tiles.has(tileName)) return null;
  const kinds = sym.tileKinds.handled(tileName);
  if (!kinds?.size || [...kinds].some((k) => reach.allowed.has(k))) return null;
  const observed = `(observed in body: ${[...kinds].sort().join(", ")})`;
  const clauses = unheard(kinds);
  return clauses.length === 0
    ? `${tileName} renders nothing that fires it ${observed}`
    : `${tileName} renders nothing that calls it: ${clauses.join("; ")} ${observed}`;
}

/**
 * Why `tileName` drops a handler its event never reaches, or `null` where it may. The event
 * does not bubble, so of a user tile only the elements the handler is merged onto are asked.
 */
function notReceived(
  tileName: string,
  { ev }: HandlerReach & { via: "at-target" | "bubbling" },
  sym: SymbolTable,
): string | null {
  const clauses = (kinds: Iterable<string>): string[] => [
    ...wrapperNeverReceives(ev, kinds).map((g) => wrappedClause(ev, g)),
    ...unfocusableClauses(ev, kinds),
  ];
  if (BUILTIN_TILES.has(tileName)) return clauses([tileName])[0] ?? null;
  if (!sym.tiles.has(tileName)) return null;
  const kinds = sym.tileKinds.root(tileName);
  if (!kinds?.size || [...kinds].some((k) => clauses([k]).length === 0)) return null;
  return (
    `${tileName} renders nothing at its root where "${ev}" reaches it: ` +
    `${clauses(kinds).join("; ")} (observed at its root: ${[...kinds].sort().join(", ")})`
  );
}

/** Why no key is pressed in what `call` renders, or `null` where something in it may take focus. */
function notFocusedInside(call: TileExpr & { kind: "TileCall" }, sym: SymbolTable): string | null {
  const kinds = sym.tileKinds.inCall(call);
  if (!kinds?.size || mayHoldFocus(kinds)) return null;
  const observed = [...kinds].sort().join(", ");
  return `${call.name} renders nothing that takes focus, so no key is pressed in it (observed in it: ${observed})`;
}

function tilesPhrase(tiles: ReadonlySet<string>): string {
  return [...tiles].sort().join(" / ");
}

/** One W0213, whichever side — builtin or user tile — asked for it. */
function inertHandler(
  tileName: string,
  handler: string,
  because: string,
  fix: string,
  pos: Pos,
): KumikiError {
  return {
    code: "W0213",
    kind: "handler-on-inert-tile",
    severity: "warning",
    message: `"${handler}" on ${tileName}() is dropped — ${because}. ${fix}`,
    pos,
  };
}
