import {
  type Expr,
  isBlock,
  isStateStyle,
  isTileExpr,
  propId,
  type TileExpr,
  type TileProp,
  type UiEventKind,
  writtenProp,
} from "../ast.ts";
import { isDataAttr } from "../data-attrs.ts";
import { rendersThroughShow } from "../shown-props.ts";
import { HANDLER_NAMES, handlerReducerName, UI_LIFTS } from "../ui-lifts.ts";
import { mayFollowWidth } from "./breakpoint-maps.ts";
import {
  type EnclosingTiles,
  type EvalCtx,
  handlerRef,
  jsProperty,
  propertyKey,
  propsKey,
} from "./context.ts";
import { jsOfExpr, showAttrJs, showEachJs, showJs } from "./expr.ts";
import { isVolatileTile } from "./volatile-tiles.ts";

export function keyFor(t: TileExpr & { kind: "TileCall" }, ctx: EvalCtx): string | null {
  const key = propValue(t, "key", ctx);
  if (!key) return null;
  return showJs(jsOfExpr(key, ctx), key, ctx.gen);
}

function isNotPropData(tile: string, name: string, forEl = false): boolean {
  if (HANDLER_NAMES.has(name)) return true;
  if (name === "key") return true;
  if (tile === "link" && (name === "prefetch" || name === "prefetch-args")) return true;
  if (forEl && name === "style") return true;
  // On every tile, in either spelling: a control's own `bind` field carries the lvalue, and as data
  // it would read the slot for nothing, here or in a user tile's call-site props.
  if (name === "bind") return true;
  // An `error` tile walks its `field` path itself and renders nothing where a step reaches no
  // value (`.get` on a `None`, an index past a List's end), which a read of it would panic on.
  // Only the path's index keys are evaluated, and a key's own read can still panic.
  if (tile === "error" && name === "field") return true;
  return false;
}

// A tile-test's expected tree states what it compares with named arguments only.
function blockOf(t: TileExpr & { kind: "TileCall" }, ctx: EvalCtx): readonly TileProp[] {
  return ctx.gen.expectedTree ? [] : t.props;
}

export function propValue(
  t: TileExpr & { kind: "TileCall" },
  name: string,
  ctx: EvalCtx,
): Expr | undefined {
  return writtenProp(t, name, blockOf(t, ctx))?.value;
}

/** The ARIA a tile asked for: the `aria` map, plus each `aria-*` written on its own. */
type AriaParts = { map: Expr | null; direct: Array<[attr: string, value: Expr]> };

function collectAria(name: string, value: Expr, into: AriaParts): boolean {
  if (name === "aria") {
    into.map = value;
    return true;
  }
  if (!name.startsWith("aria-")) return false;
  into.direct.push([name, value]);
  return true;
}

/**
 * The single `aria` value for a tile, or `null` when it asked for none: each value as the text it
 * shows for the renderer, which writes it as an attribute, and as written for `$el`. A nullish
 * value stays nullish either way, whichever of the two spellings writes it.
 */
function mergedAria(parts: AriaParts, ctx: EvalCtx, shown: boolean): string | null {
  if (parts.map === null && parts.direct.length === 0) return null;
  const valueJs = (e: Expr): string =>
    shown ? showAttrJs(jsOfExpr(e, ctx), e, ctx.gen) : jsOfExpr(e, ctx);
  const mapJs = (e: Expr): string =>
    shown ? showEachJs(jsOfExpr(e, ctx), e, ctx.gen) : `(${jsOfExpr(e, ctx)})`;
  // The map first: a name written on its own is the more specific of the two.
  const fields = [
    ...(parts.map === null ? [] : [`...${mapJs(parts.map)}`]),
    ...parts.direct.map(([attr, e]) => `${JSON.stringify(attr)}: ${valueJs(e)}`),
  ];
  return `{ ${fields.join(", ")} }`;
}

/** The `data-*` attributes a tile asked for, each with the text it shows. The renderer reads them under `"data-*"`, which no prop of a program can be named. */
function dataAttrsJs(attrs: ReadonlyArray<[attr: string, value: Expr]>, ctx: EvalCtx): string {
  const fields = attrs.map(
    ([attr, e]) => `${JSON.stringify(attr)}: ${showAttrJs(jsOfExpr(e, ctx), e, ctx.gen)}`,
  );
  return `{ ${fields.join(", ")} }`;
}

/** A prop's value as the renderer reads it: as its text where it renders as text. */
function propJs(tile: string, name: string, e: Expr, ctx: EvalCtx): string {
  const js = jsOfExpr(e, ctx);
  return rendersThroughShow(tile, name) ? showJs(js, e, ctx.gen) : js;
}

export type HandlerWiring = ReadonlyMap<string, readonly string[]>;

export function explicitHandlers(
  t: TileExpr & { kind: "TileCall" },
  inherited?: HandlerWiring,
): Map<string, string[]> {
  const byHandler = new Map<string, string[]>();
  const record = (handlerName: string, reducerName: string | null): void => {
    if (reducerName === null) return;
    const list = byHandler.get(handlerName) ?? [];
    list.push(reducerName);
    byHandler.set(handlerName, list);
  };
  for (const a of t.args) {
    if (a.name && HANDLER_NAMES.has(a.name)) record(a.name, handlerReducerName(a.value));
  }
  for (const p of t.props) {
    if (HANDLER_NAMES.has(p.name)) record(p.name, handlerReducerName(p.value));
  }
  for (const [handlerName, names] of inherited ?? []) {
    for (const n of names) record(handlerName, n);
  }
  return byHandler;
}

function inDefinitionOrder(names: readonly string[], ctx: EvalCtx): string[] {
  const rank = new Map<string, number>();
  ctx.gen.reducers.forEach((r, i) => {
    if (!rank.has(r.name)) rank.set(r.name, i);
  });
  const at = (n: string): number => rank.get(n) ?? Number.MAX_SAFE_INTEGER;
  return [...new Set(names)].sort((a, b) => at(a) - at(b));
}

/** A built-in tile's props, and whether they wire a handler. */
export type NodeProps = { js: string; wired: boolean };

/**
 * The props of the node a built-in tile lowers to. They carry `el`, what the tile is written with,
 * only beside a handler: a handler's reducers are all that read it, as their `$el`.
 */
export function propsFor(
  t: TileExpr & { kind: "TileCall" },
  ctx: EvalCtx,
  enclosingTiles?: EnclosingTiles,
  explicitByHandler: HandlerWiring = explicitHandlers(t),
  at?: string,
): NodeProps {
  const written = writtenProps(t, ctx, enclosingTiles, explicitByHandler, at);
  const { entries, payload, reducers } = written;
  const wired = reducers.length > 0;
  if (isVolatileTile(t, reducers, ctx)) entries.push("_volatile: true");
  return { js: propsJs(entries, wired ? payload : []), wired };
}

/**
 * The props a user tile's call adds to those of the tile's root, or `null` when it writes none,
 * once it is known whether a handler on that root reads them.
 */
export type CallSiteProps = (readByHandler: boolean) => string | null;

/** A call's handlers are wired on the tile's root as that node's own, so its props name none. */
export function callSiteProps(
  t: TileExpr & { kind: "TileCall" },
  ctx: EvalCtx,
  at?: string,
): CallSiteProps {
  const { entries, payload } = writtenProps(t, ctx, undefined, new Map(), at);
  return (readByHandler) =>
    entries.length === 0 ? null : propsJs(entries, readByHandler ? payload : []);
}

function propsJs(entries: readonly string[], payload: readonly string[]): string {
  const all = payload.length > 0 ? [...entries, `el: { ${payload.join(", ")} }`] : entries;
  return `{ ${all.join(", ")} }`;
}

function writtenProps(
  t: TileExpr & { kind: "TileCall" },
  ctx: EvalCtx,
  enclosingTiles: EnclosingTiles | undefined,
  explicitByHandler: HandlerWiring,
  at: string | undefined,
): { entries: string[]; payload: string[]; reducers: string[] } {
  const entries: string[] = at === undefined ? [] : [`_at: ${JSON.stringify(at)}`];
  const aria: AriaParts = { map: null, direct: [] };
  const data: Array<[attr: string, value: Expr]> = [];
  const push = (name: string, value: Expr): void => {
    if (isDataAttr(name)) {
      data.push([name, value]);
      return;
    }
    const id = propId(name, value);
    ctx.gen.usedProps.add(jsProperty(id));
    ctx.gen.followsWidth ||= mayFollowWidth(name, value, ctx);
    const key = id === name ? propsKey(name) : JSON.stringify(id);
    entries.push(`${key}: ${propJs(t.name, name, value, ctx)}`);
  };

  const block = blockOf(t, ctx);
  for (const p of block) {
    if (HANDLER_NAMES.has(p.name)) continue;
    if (isNotPropData(t.name, p.name)) continue;
    if (collectAria(p.name, p.value, aria)) continue;
    push(p.name, p.value);
  }

  const emittedHandlers = new Set<string>();
  const reducers: string[] = [];
  const wire = (handlerName: string, names: string[]): void => {
    entries.push(`${handlerName}: ${handlerRef(names)}`);
    emittedHandlers.add(handlerName);
    reducers.push(...names);
  };
  const pushHandler = (ev: UiEventKind | null, handlerName: string): void => {
    const explicit = explicitByHandler.get(handlerName) ?? [];
    const implicit: string[] =
      ev !== null && enclosingTiles !== undefined && enclosingTiles.length > 0
        ? ctx.gen.reducers
            .filter(
              (rr) =>
                rr.on.kind === "UiEvent" &&
                rr.on.ev === ev &&
                enclosingTiles.includes(rr.on.selector.tile),
            )
            .map((r) => r.name)
        : [];
    const names = inDefinitionOrder([...explicit, ...implicit], ctx);
    if (names.length === 0) return;
    wire(handlerName, names);
  };
  for (const lift of UI_LIFTS) {
    if (lift.tiles !== null && !lift.tiles.has(t.name)) continue;
    pushHandler(lift.ev, lift.handler);
  }
  for (const [handlerName, names] of explicitByHandler) {
    if (!emittedHandlers.has(handlerName)) wire(handlerName, inDefinitionOrder(names, ctx));
  }
  const payload: string[] = [];
  // Style, as the `style` block is, and no data for a reducer.
  const isStyle = (name: string, value: Expr): boolean =>
    isStateStyle(name, value) && isBlock(value);
  for (const p of block) {
    if (isNotPropData(t.name, p.name, true) || isStyle(p.name, p.value)) continue;
    if (p.name === "aria" || p.name.startsWith("aria-")) continue;
    payload.push(`${propertyKey(p.name)}: ${jsOfExpr(p.value, ctx)}`);
  }
  for (const a of t.args) {
    if (a.name === undefined || isTileExpr(a.value) || isNotPropData(t.name, a.name, true))
      continue;
    // Not when the block writes the same prop: it wins.
    if (writtenProp(t, propId(a.name, a.value), block)?.value !== a.value) continue;
    if (collectAria(a.name, a.value, aria)) continue;
    push(a.name, a.value);
    if (isStyle(a.name, a.value)) continue;
    payload.push(`${propertyKey(a.name)}: ${jsOfExpr(a.value, ctx)}`);
  }
  const ariaJs = mergedAria(aria, ctx, true);
  if (ariaJs) {
    entries.push(`aria: ${ariaJs}`);
    payload.push(`aria: ${mergedAria(aria, ctx, false)}`);
  }
  if (data.length > 0) entries.push(`"data-*": ${dataAttrsJs(data, ctx)}`);
  return { entries, payload, reducers };
}
