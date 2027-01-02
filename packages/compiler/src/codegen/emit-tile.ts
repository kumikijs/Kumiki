import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import { indexPlaceType, unaliasType } from "../assignable.ts";
import type { Expr, TileArg, TileDef, TileExpr, TileProp, TypeExpr } from "../ast.ts";
import { isTileExpr } from "../ast.ts";
import { bindTarget, targetAsWritten } from "../bind-target.ts";
import type { CallProp } from "../builtin-props.ts";
import { BUILTIN_TILES, contentArg, positionalIsTile, tileNamedAt } from "../builtins.ts";
import { type InputBind, inputBindOf, TIME_INPUT_PATTERNS } from "../input-bind.ts";
import { unionAsTagReceiver } from "../typecheck/members.ts";
import { patternBinds } from "../typecheck/nested-scopes.ts";
import {
  addBind,
  bindRef,
  childCtx,
  declareBind,
  type EnclosingTiles,
  type EvalCtx,
  type GenCtx,
  makeEvalCtx,
} from "./context.ts";
import { jsOfExpr, matchValueJs, readingJs, showJs } from "./expr.ts";
import { type PathStep, segmentJs } from "./path-segment.ts";
import {
  callSiteProps,
  explicitHandlers,
  type HandlerWiring,
  keyFor,
  propsFor,
  propValue,
} from "./selector.ts";
import { holdVolatile, readsVolatile } from "./volatile-tiles.ts";
import { callWrittenAs, controlWrittenAs, isLiteral, letStandFor, writtenAs } from "./written.ts";

export function genTile(tile: TileDef, gen: GenCtx): string {
  const ctx = makeEvalCtx(gen, new Set(tile.in ? ["$1"] : []));
  return tileExprJs(tile.body, gen, ctx, [tile.name]);
}

function under(chain: EnclosingTiles | undefined, name: string): EnclosingTiles {
  const outer = chain ?? [];
  return outer.includes(name) ? outer : [...outer, name];
}

/** What a user tile's call shares with the nodes its body may come to, the tile's root. */
type RootSite = {
  /** The handlers the call names, which each of those nodes wires as its own. */
  readonly handlers: HandlerWiring | undefined;
  /** Set once one of those nodes wires a handler, which reads the call's props as its `$el`. */
  wired: boolean;
  /** The number of what the call writes, and the calls around it whose tiles have this root too. */
  readonly written: number | undefined;
};

// Every position a user tile renders in (a call site, a bare child, a route target, another tile's
// fallback) goes through here, so each gets the `tile.mount` marker and, around it, the tile's own
// boundary.
// `around` is what the position puts between the two, inside the boundary. An outer `_named`
// prepends its name to any the node already carries, so every tile of a whole-body chain fires
// `tile.mount` / `tile.unmount`, outermost first.
// `outer` is the call the position is the root of, when it is one.
function placedTileJs(
  def: TileDef,
  tree: string,
  gen: GenCtx,
  enclosingTiles?: EnclosingTiles,
  around: (marked: string) => string = (marked) => marked,
  outer?: RootSite,
): string {
  return boundaryJs(
    def,
    around(`_named(${tree}, ${JSON.stringify(def.name)})`),
    gen,
    enclosingTiles,
    outer,
  );
}

function boundaryJs(
  def: TileDef,
  body: string,
  gen: GenCtx,
  enclosingTiles?: EnclosingTiles,
  outer?: RootSite,
): string {
  if (!def.errorBoundary) return body;
  const fb = gen.tiles.find((x) => x.name === def.errorBoundary);
  if (!fb)
    throw new Error(
      `Tile "${def.name}" declares error-boundary=${def.errorBoundary}, which is not a tile`,
    );
  const fbCtx = makeEvalCtx(gen, ["$1"]);
  // The fallback takes the place of the tile's root, so a call around the tile merges its props
  // into the fallback as well, while the handlers that call names stay the tile's own.
  const root: RootSite | undefined = outer && {
    handlers: undefined,
    wired: false,
    written: undefined,
  };
  const fbBody = tileExprJs(fb.body, gen, fbCtx, under(enclosingTiles, fb.name), undefined, root);
  const placed = placedTileJs(fb, fbBody, gen, enclosingTiles, undefined, root);
  if (outer && root?.wired) outer.wired = true;
  return `((() => { try { return ${body}; } catch (_err) { const ${bindRef(fbCtx, "$1")} = _s.boundaryPanic(_err, ${JSON.stringify(def.name)}); return ${placed}; } })())`;
}

// A route position holds one node: the page's root, or the child an outlet is filled with. A target
// that may come to a list, or to nothing (its body or its `error-boundary` fallback), is placed
// there in a `box`, as `box(T)` would place it.
export function genRouteTile(tile: TileDef, gen: GenCtx, where: string, fill?: string): string {
  if (tile.in) throw new Error(`${where} targets tile "${tile.name}", which declares in=`);
  const tree = placedTileJs(tile, genTile(tile, gen), gen, undefined, (marked) =>
    fill ? `${fill}(${marked})` : marked,
  );
  if (placesOneNode(tile, gen)) return tree;
  gen.usedTiles.add("box");
  const placed: TileArg = {
    kind: "TileArg",
    value: { kind: "Ref", name: tile.name, pos: tile.pos },
  };
  return `({ kind: "box", children: ${childrenJs("box", [placed], tile.name, [tree], gen)}, props: {} })`;
}

/** Whether `def`, its `error-boundary` fallback in its place included, is one node whatever it reads. */
function placesOneNode(def: TileDef, gen: GenCtx, known = new Map<string, boolean>()): boolean {
  const placed = (name: string | undefined): boolean => {
    const target = gen.tiles.find((x) => x.name === name);
    return target === undefined || placesOneNode(target, gen, known);
  };
  const isOne = (t: TileExpr): boolean => {
    switch (t.kind) {
      case "TileFor":
      case "TileWhen":
      case "TileNothing":
        return false;
      case "TileIf":
        return isOne(t.consequent) && isOne(t.alternate);
      case "TileMatch":
        return t.arms.every((arm) => isOne(arm.body));
      case "TileCall":
        return BUILTIN_TILES.has(t.name) || placed(t.name);
    }
  };
  const answer = known.get(def.name) ?? (isOne(def.body) && placed(def.errorBoundary));
  known.set(def.name, answer);
  return answer;
}

/** What a loop or a call is known by at run time: its tile, and which one there it is. */
type SourceName = { readonly name: string; readonly id: number };

type SourceNames = {
  readonly loops: Map<TileExpr, SourceName>;
  readonly calls: Map<TileExpr, SourceName>;
};

const sourceNames = new WeakMap<readonly TileDef[], SourceNames>();

function namesIn(gen: GenCtx): SourceNames {
  const known = sourceNames.get(gen.tiles);
  if (known) return known;
  const names: SourceNames = { loops: new Map(), calls: new Map() };
  for (const def of gen.tiles) {
    let loops = 0;
    let calls = 0;
    forEachTile(def.body, (t) => {
      if (t.kind === "TileFor") {
        names.loops.set(t, { name: `${def.name}_${loops++}`, id: names.loops.size });
      } else if (t.kind === "TileCall") {
        // No tile's name holds a dot, so a call's never spells a tile's.
        names.calls.set(t, { name: `${def.name}.${calls++}`, id: names.calls.size });
      }
    });
  }
  sourceNames.set(gen.tiles, names);
  return names;
}

/** The name `t` has in `names`, or the next free one: a test writes `t`, or a value that calls a tile. */
function nameOf(names: Map<TileExpr, SourceName>, t: TileExpr): SourceName {
  const known = names.get(t);
  if (known) return known;
  const named = { name: `expect_${names.size}`, id: names.size };
  names.set(t, named);
  return named;
}

/** What tells a call with a transition from the others that may stand in its place, or undefined. */
const turnOf = (t: TileExpr & { kind: "TileCall" }, gen: GenCtx): string | undefined =>
  gen.isAnimated(t) ? nameOf(namesIn(gen).calls, t).name : undefined;

/** The key a `for` hands each node in its body, and whether the code for one of them reads it. */
type ImplicitKey = { readonly js: string; read: boolean };

function readKey(key: ImplicitKey): string {
  key.read = true;
  return key.js;
}

/** `t` and every tile expression under it, outer before inner and in source order. */
function forEachTile(t: TileExpr, f: (tile: TileExpr) => void): void {
  f(t);
  switch (t.kind) {
    case "TileFor":
    case "TileWhen":
      forEachTile(t.body, f);
      return;
    case "TileIf":
      forEachTile(t.consequent, f);
      forEachTile(t.alternate, f);
      return;
    case "TileMatch":
      for (const arm of t.arms) forEachTile(arm.body, f);
      return;
    case "TileCall":
      for (const a of t.args) if (isTileExpr(a.value)) forEachTile(a.value, f);
      return;
    case "TileNothing":
      return;
    default: {
      const unhandled: never = t;
      throw new Error(`forEachTile: unhandled tile kind ${(unhandled as TileExpr).kind}`);
    }
  }
}

export function tileExprJs(
  t: TileExpr,
  gen: GenCtx,
  ctx: EvalCtx,
  enclosingTiles?: EnclosingTiles,
  implicitKey?: ImplicitKey,
  root?: RootSite,
): string {
  if (t.kind !== "TileCall") gen.drawsOther = true;
  switch (t.kind) {
    case "TileFor": {
      const iter = jsOfExpr(t.iter, ctx);
      const inner = childCtx(ctx);
      const bind = declareBind(inner, t.bind);
      if (readsVolatile(t.iter, ctx)) holdVolatile(inner, [t.bind]);
      letStandFor(inner, t.bind, writtenAs(["each", writtenAs(t.iter, ctx)], ctx));
      const { name, id } = nameOf(namesIn(gen).loops, t);
      const key: ImplicitKey = { js: `__fk${id}`, read: false };
      const body = tileExprJs(t.body, gen, inner, enclosingTiles, key, root);
      const list = key.read
        ? `_loop(${JSON.stringify(name)}, (${iter}) || [], (${bind}, ${key.js}) => (${body}))`
        : `((${iter}) || []).map((${bind}) => (${body}))`;
      return implicitKey ? `_lk(${list}, ${readKey(implicitKey)})` : list;
    }
    case "TileWhen":
      // Returns a Node or null. Caller flattens nulls away.
      return `((${jsOfExpr(t.cond, ctx)}) ? (${tileExprJs(t.body, gen, ctx, enclosingTiles, implicitKey, root)}) : null)`;
    case "TileIf":
      return `((${jsOfExpr(t.cond, ctx)}) ? (${tileExprJs(t.consequent, gen, ctx, enclosingTiles, implicitKey, root)}) : (${tileExprJs(t.alternate, gen, ctx, enclosingTiles, implicitKey, root)}))`;
    case "TileMatch": {
      gen.usedTiles.add("text");
      const ofVolatile = readsVolatile(t.scrutinee, ctx);
      const matched = writtenAs(t.scrutinee, ctx);
      return matchValueJs(
        jsOfExpr(t.scrutinee, ctx),
        t.arms,
        ctx,
        (arm, inner) => {
          const binds = patternBinds(arm.pattern).map((b) => b.name);
          if (ofVolatile) holdVolatile(inner, binds);
          for (const bind of binds) {
            letStandFor(inner, bind, writtenAs([matched, arm.pattern, bind], ctx));
          }
          return tileExprJs(arm.body, gen, inner, enclosingTiles, implicitKey, root);
        },
        `{ kind: "text", text: "" }`,
      );
    }
    case "TileNothing":
      return "null";
    case "TileCall":
      return tileCallJs(
        t as TileExpr & { kind: "TileCall" },
        gen,
        ctx,
        enclosingTiles,
        implicitKey,
        root,
      );
  }
}

export type BindInfo = { root: string; path: PathStep[]; pathJs: string; read: string };

export function extractBindPath(bind: Expr | undefined, ctx: EvalCtx): BindInfo | null {
  if (!bind) return null;
  const target = bindTarget(bind);
  if (target.root.kind !== "Ref" || target.path === null) return null;
  const root = target.root.name;
  const path = target.path;
  const keyJs = (key: Expr): string => jsOfExpr(key, ctx);
  // `.get` and an index read as they do in `rows[i].title`, so an empty Option
  // or an index that names no element panics here as it does there.
  let readRaw = `_live[${JSON.stringify(root)}]`;
  for (const seg of path) {
    if (typeof seg === "string") readRaw = `((${readRaw}) ?? {})[${JSON.stringify(seg)}]`;
    else if ("at" in seg) readRaw = `_s.index(${readRaw}, ${keyJs(seg.at)})`;
    else readRaw = `_s.unwrap(${readRaw})`;
  }
  return { root, path, pathJs: pathJs(path, ctx), read: readRaw };
}

function pathJs(path: readonly PathStep[], ctx: EvalCtx): string {
  return `[${path.map((seg) => segmentJs(seg, (key) => jsOfExpr(key, ctx))).join(",")}]`;
}

function bindFields(bindInfo: Pick<BindInfo, "root" | "path" | "pathJs">, gen: GenCtx): string[] {
  gen.boundSlots.add(bindInfo.root);
  const fields = [`bind: ${JSON.stringify(bindInfo.root)}`];
  if (bindInfo.path.length > 0) fields.push(`bindPath: ${bindInfo.pathJs}`);
  return fields;
}

function toggleJs(
  t: TileExpr & { kind: "TileCall" },
  ctx: EvalCtx,
  propsObj: string,
  fields: string[],
): string {
  const bindInfo = extractBindPath(propValue(t, "bind", ctx), ctx);
  if (bindInfo) {
    fields.push(...bindFields(bindInfo, ctx.gen), `checked: !!(${bindInfo.read})`);
  } else {
    const value = propValue(t, "value", ctx);
    if (value) fields.push(`checked: !!(${jsOfExpr(value, ctx)})`, "oneWay: true");
  }
  fields.push(`props: ${propsObj}`);
  return `({ ${fields.join(", ")} })`;
}

function boundReading(bindInfo: { root: string; path: PathStep[] }, gen: GenCtx): InputBind | null {
  let t: TypeExpr | null = gen.slots.find((s) => s.name === bindInfo.root)?.type ?? null;
  for (const seg of bindInfo.path) {
    const u = unaliasType(t, gen);
    if (typeof seg === "string") {
      t = u?.kind === "TypeRecord" ? (u.fields.find((f) => f.name === seg)?.type ?? null) : null;
    } else if ("at" in seg) {
      t = indexPlaceType(u);
    } else {
      const read = unionAsTagReceiver(u, gen) ?? u;
      t =
        read?.kind === "TypeApp" && (read.name === "Option" || read.name === "Result")
          ? (read.args[0] ?? null)
          : null;
    }
  }
  return inputBindOf(t, gen);
}

/** The name of what reads the text of a field bound as `bind`, which it has declared. */
function readerOf({ base, isOptional }: InputBind, gen: GenCtx): string | null {
  if (base === "Text") return null;
  const name = `_read${isOptional ? "Any" : ""}${base}`;
  const read = readingJs(base, "_t");
  const body = isOptional
    ? `_t === "" ? _s.Some(_s.None) : ((_v) => _v.${VARIANT_TAG_FIELD} === "Some" ? _s.Some(_v) : _v)(${read})`
    : read;
  gen.usedReaders.set(name, `{ as: ${JSON.stringify(base)}, read: (_t) => ${body} }`);
  return name;
}

export function bindReaderDecls(readers: ReadonlyMap<string, string>): string[] {
  return [...readers.keys()].sort().map((name) => `const ${name} = ${readers.get(name)};`);
}

/** The text a field bound as `reading` shows, where `readJs` is the value it is bound to. */
function boundInputValueJs(
  reading: InputBind | null,
  bind: Expr,
  type: Expr | undefined,
  readJs: string,
  gen: GenCtx,
): string {
  if (reading?.isOptional) {
    const shown = boundInputValueJs({ ...reading, isOptional: false }, bind, type, "_v._0", gen);
    return `((_v) => _v.${VARIANT_TAG_FIELD} === "Some" ? ${shown} : "")(${readJs})`;
  }
  if (reading?.base === "Time" && type?.kind === "Str") {
    const pattern = TIME_INPUT_PATTERNS.get(type.value);
    if (pattern) {
      const field = `input(bind=${targetAsWritten(bind)}, type=${JSON.stringify(type.value)})`;
      return `_s.formatTime(${readJs}, ${JSON.stringify(pattern)}, ${JSON.stringify(field)})`;
    }
  }
  return showJs(readJs, undefined, gen);
}

/** The props that say which element a tile is, which is drawn again as they change. */
const REBUILDS = ["as", "ordered", "header"] as const;

const isComputed = (e: Expr | undefined): boolean => e !== undefined && !isLiteral(e);

function tileCallJs(
  t: TileExpr & { kind: "TileCall" },
  gen: GenCtx,
  ctx: EvalCtx,
  enclosingTiles?: EnclosingTiles,
  implicitKey?: ImplicitKey,
  root?: RootSite,
): string {
  const name = t.name;
  if (REBUILDS.some((prop) => isComputed(propValue(t, prop, ctx)))) gen.drawsOther = true;
  const keyJs = keyFor(t, ctx);
  const loopKeyJs = keyJs === null && implicitKey ? readKey(implicitKey) : null;
  if (keyJs !== null || loopKeyJs !== null) gen.usedProps.add("key");
  const wrap = (lit: string): string => {
    if (keyJs !== null) return `_wk(${lit}, ${keyJs})`;
    return loopKeyJs === null ? lit : `_lk(${lit}, ${loopKeyJs})`;
  };

  if (!BUILTIN_TILES.has(name)) {
    const def = gen.tiles.find((x) => x.name === name);
    if (!def) throw new Error(`Tile "${name}" not found`);
    return wrap(userTileCallJs(t, def, gen, ctx, enclosingTiles, root));
  }

  gen.usedTiles.add(name);
  const props = propsFor(
    t,
    ctx,
    enclosingTiles,
    explicitHandlers(t, root?.handlers),
    turnOf(t, gen),
  );
  if (root && props.wired) root.wired = true;
  const propsObj = props.js;
  // Read off the set the checker reads, so what `check` accepts as a child is what renders.
  const children = positionalIsTile(name) ? collectChildren(t, gen, ctx, enclosingTiles) : "[]";
  const prop = (propName: CallProp): Expr | undefined => propValue(t, propName, ctx);
  const propJs = (propName: CallProp): string | undefined => {
    const v = prop(propName);
    return v === undefined ? undefined : jsOfExpr(v, ctx);
  };
  const field = (
    fields: string[],
    propName: CallProp,
    key: string = propName,
    wrapJs: (js: string, e: Expr) => string = (js) => js,
  ): void => {
    const e = prop(propName);
    if (e !== undefined) fields.push(`${key}: ${wrapJs(jsOfExpr(e, ctx), e)}`);
  };
  const show = (js: string, e: Expr): string => showJs(js, e, gen);
  const shownProp = (propName: CallProp): string | undefined => {
    const e = prop(propName);
    return e === undefined ? undefined : show(jsOfExpr(e, ctx), e);
  };
  const truthy = (js: string): string => `!!(${js})`;
  /** The fields of a link that say where it leads. */
  const linkTargetJs = (to: string, params?: string, query?: string): string => {
    if (params === undefined && query === undefined) return `to: ${to}`;
    gen.buildsLinkTarget = true;
    return `...linkTarget(${to}, ${params ?? "{}"}, ${query ?? "{}"})`;
  };
  const controlFields = (): string[] => [
    `kind: ${JSON.stringify(name)}`,
    `written: ${controlWrittenAs(t, ctx, root?.written)}`,
  ];
  const emitBuiltin = (): string => {
    switch (name) {
      case "page":
      case "row":
      case "column":
      case "card":
      case "box":
      case "grid":
      case "stack":
      case "overlay":
      case "region":
      case "scroll":
      case "fieldset":
      case "list-item":
      case "table":
      case "table-body":
      case "table-row":
      case "panel":
        return `({ kind: ${JSON.stringify(name)}, children: ${children}, props: ${propsObj} })`;
      case "table-head":
        return `({ kind: "table-head", children: headRows(${children}), props: ${propsObj} })`;
      case "divider":
        return `({ kind: "divider", props: ${propsObj} })`;
      case "heading": {
        const text = contentJs(t, ctx);
        return `({ kind: "heading", text: ${text}, props: ${propsObj} })`;
      }
      case "text": {
        const text = contentJs(t, ctx);
        return `({ kind: "text", text: ${text}, props: ${propsObj} })`;
      }
      case "button": {
        const textJs = shownProp("text") ?? '""';
        const fields = [...controlFields(), `text: ${textJs}`];
        field(fields, "type");
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "input": {
        const fields = controlFields();
        const bindExpr = prop("bind");
        const bindInfo = extractBindPath(bindExpr, ctx);
        field(fields, "placeholder");
        field(fields, "type");
        field(fields, "id");
        field(fields, "accept");
        const limitJs = (js: string, e: Expr): string =>
          e.timePattern === undefined
            ? show(js, e)
            : `_s.formatTime(${js}, ${JSON.stringify(e.timePattern)})`;
        for (const limit of ["min", "max", "step", "pattern"] as const) {
          field(fields, limit, limit, limitJs);
        }
        field(fields, "multiple");
        if (bindInfo && bindExpr) {
          fields.push(...bindFields(bindInfo, gen));
          const reading = boundReading(bindInfo, gen);
          const reader = reading && readerOf(reading, gen);
          if (reader) fields.push(`parse: ${reader}`);
          // HTML counts the steps of 1 a field has by default from its `min`, which few Floats are on.
          if (reading?.base === "Float" && !prop("step")) fields.push(`step: "any"`);
          const value = boundInputValueJs(reading, bindExpr, prop("type"), bindInfo.read, gen);
          fields.push(`value: ${value}`);
        } else {
          field(fields, "value", "value", show);
        }
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "textarea": {
        const fields = controlFields();
        const bindInfo = extractBindPath(prop("bind"), ctx);
        field(fields, "placeholder");
        field(fields, "id");
        field(fields, "rows");
        if (bindInfo) {
          fields.push(
            ...bindFields(bindInfo, gen),
            `value: ${showJs(bindInfo.read, undefined, gen)}`,
          );
        } else {
          field(fields, "value", "value", show);
        }
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "check":
      case "switch":
        return toggleJs(t, ctx, propsObj, controlFields());
      case "select": {
        const fields = controlFields();
        const bindInfo = extractBindPath(prop("bind"), ctx);
        if (bindInfo) {
          fields.push(...bindFields(bindInfo, gen), `value: ${bindInfo.read}`);
        } else {
          // No bind; allow a `value` for read-only / dispatch-via-reducer selects.
          field(fields, "value");
        }
        fields.push(`options: ${propJs("options") ?? "[]"}`);
        field(fields, "placeholder");
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "radio": {
        const fields = controlFields();
        const bindInfo = extractBindPath(prop("bind"), ctx);
        // The group is the `<input>`'s `name`, so `name` spells it too; `group` wins when both are written (W0217).
        const group = propJs("group") ?? propJs("name");
        if (group !== undefined) fields.push(`group: ${group}`);
        if (!bindInfo) field(fields, "selected", "selected", truthy);
        const valueJs = propJs("value");
        if (valueJs !== undefined) {
          fields.push(`value: ${valueJs}`);
          if (bindInfo) {
            fields.push(
              ...bindFields(bindInfo, gen),
              `selected: _s.eq(${bindInfo.read}, ${valueJs})`,
            );
          }
        }
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "spinner":
        return `({ kind: "spinner", props: ${propsObj} })`;
      case "form":
        return `({ kind: "form", children: ${children}, props: ${propsObj} })`;
      case "label": {
        const text = contentJs(t, ctx);
        return `({ kind: "label", text: ${text}, props: ${propsObj} })`;
      }
      case "link": {
        const target = linkTargetJs(shownProp("to") ?? '""', propJs("params"), propJs("query"));
        const fields = [...controlFields(), `text: ${contentJs(t, ctx)}`, target];
        const prefetch = prop("prefetch");
        if (prefetch?.kind === "Ref") {
          fields.push(`prefetch: ${JSON.stringify(prefetch.name)}`);
        } else if (prefetch?.kind === "Str") {
          fields.push(`prefetch: ${JSON.stringify(prefetch.value)}`);
        } else if (prefetch) {
          fields.push(`prefetch: ${jsOfExpr(prefetch, ctx)}`);
        }
        const prefetchArgs = prop("prefetch-args");
        if (prefetchArgs) fields.push(`prefetchArgs: ${jsOfExpr(prefetchArgs, ctx)}`);
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "markdown": {
        const text = contentJs(t, ctx);
        return `({ kind: "markdown", text: ${text}, props: ${propsObj} })`;
      }
      case "skeleton":
        return `({ kind: "skeleton", props: ${propsObj} })`;
      case "image": {
        return `({ kind: "image", src: ${contentJs(t, ctx)}, props: ${propsObj} })`;
      }
      case "icon": {
        const name = contentArg(t);
        const nameExpr = name ? asExpr(name.value) : null;
        if (nameExpr && nameExpr.kind === "Str") {
          const literal = (nameExpr as Expr & { value: string }).value;
          if (literal) ctx.gen.usedIcons.add(literal);
        }
        return `({ kind: "icon", name: ${contentJs(t, ctx)}, props: ${propsObj} })`;
      }
      case "code": {
        const text = contentJs(t, ctx);
        const lang = shownProp("lang") ?? "undefined";
        return `({ kind: "code", text: ${text}, lang: ${lang}, props: ${propsObj} })`;
      }
      case "video": {
        const fields: string[] = [`kind: "video"`];
        field(fields, "src", "src", show);
        field(fields, "controls", "controls", truthy);
        field(fields, "autoplay", "autoplay", truthy);
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "list": {
        const orderedJs = propJs("ordered");
        const ord = orderedJs === undefined ? "false" : truthy(orderedJs);
        return `({ kind: "list", ordered: ${ord}, children: ${children}, props: ${propsObj} })`;
      }
      case "table-cell": {
        const fields: string[] = [`kind: "table-cell"`, `children: ${children}`];
        field(fields, "header", "header", (js) => `((${js}) ? "row" : "")`);
        field(fields, "colspan");
        field(fields, "rowspan");
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "modal":
      case "drawer":
      case "popover": {
        const fields: string[] = [`kind: ${JSON.stringify(name)}`, `children: ${children}`];
        const openJs = propJs("open");
        fields.push(`open: ${openJs === undefined ? "true" : truthy(openJs)}`);
        for (const key of ["title", "side", "placement"] as const) field(fields, key, key, show);
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "tooltip": {
        const fields: string[] = [`kind: "tooltip"`, `children: ${children}`];
        field(fields, "text", "text", show);
        field(fields, "placement", "placement", show);
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "toast": {
        const fields: string[] = [`kind: "toast"`];
        field(fields, "kind", "level", show);
        field(fields, "text", "text", show);
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "progress": {
        const fields: string[] = [`kind: "progress"`];
        field(fields, "value");
        field(fields, "max");
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "slider": {
        const fields = controlFields();
        const bindInfo = extractBindPath(prop("bind"), ctx);
        field(fields, "min");
        field(fields, "max");
        field(fields, "step");
        if (bindInfo) fields.push(...bindFields(bindInfo, gen), `value: ${bindInfo.read}`);
        else field(fields, "value");
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "error": {
        const fieldExpr = prop("field");
        const target = fieldExpr ? bindTarget(fieldExpr) : null;
        // Only a program lowered without `check` gets here with no path, since E0230 refuses it;
        // a field that names no slot renders nothing.
        const [slot, path] =
          target?.root.kind === "Ref" && target.path
            ? [target.root.name, pathJs(target.path, ctx)]
            : ["", "[]"];
        const fields = [`kind: "error"`, `field: ${JSON.stringify(slot)}`, `path: ${path}`];
        field(fields, "when", "when", show);
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "route-outlet":
        return `({ kind: "route-outlet", children: [], props: ${propsObj} })`;
      case "details": {
        const summary = shownProp("summary") ?? '""';
        const fields: string[] = [
          `kind: "details"`,
          `summary: ${summary}`,
          `children: ${children}`,
        ];
        field(fields, "open", "open", truthy);
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
      case "editable": {
        const fields = controlFields();
        const bindInfo = extractBindPath(prop("bind"), ctx);
        if (bindInfo) {
          fields.push(
            ...bindFields(bindInfo, gen),
            `text: ${showJs(bindInfo.read, undefined, gen)}`,
          );
        } else if (contentArg(t)) {
          fields.push(`text: ${contentJs(t, ctx)}`, "oneWay: true");
        }
        field(fields, "id");
        fields.push(`props: ${propsObj}`);
        return `({ ${fields.join(", ")} })`;
      }
    }
    throw new Error(`Unsupported builtin tile "${name}"`);
  };
  return wrap(emitBuiltin());
}

/** The call `t` of the user tile `def`, lowered where it is written; the caller applies its key. */
function userTileCallJs(
  t: TileExpr & { kind: "TileCall" },
  def: TileDef,
  gen: GenCtx,
  ctx: EvalCtx,
  enclosingTiles?: EnclosingTiles,
  outer?: RootSite,
): string {
  const inner = makeEvalCtx(gen, new Set<string>());
  const arg1 = firstPositional(t);
  const handlers = explicitHandlers(t, outer?.handlers);
  const isBare = t.args.length === 0 && t.props.length === 0;
  const root: RootSite = {
    handlers: handlers.size > 0 ? handlers : undefined,
    wired: false,
    written: isBare ? outer?.written : callWrittenAs(t, ctx, outer?.written),
  };
  /** The body, lowered in `bodyCtx`; after it, `root` knows whether a handler reads the call's props. */
  const lowerBody = (bodyCtx: EvalCtx): string => {
    const js = tileExprJs(def.body, gen, bodyCtx, under(enclosingTiles, def.name), undefined, root);
    if (root.wired && outer) outer.wired = true;
    return js;
  };
  if (arg1) {
    const v = arg1.value;
    if (isTileExpr(v)) {
      throw new Error(`Tile "${t.name}" called with a tile as its positional argument`);
    }
    const oneJs = jsOfExpr(v as Expr, ctx);
    const written = callSiteProps(t, ctx, turnOf(t, gen));
    const bodyCtx = addBind(inner, "$1");
    if (readsVolatile(v as Expr, ctx)) holdVolatile(bodyCtx, ["$1"]);
    letStandFor(bodyCtx, "$1", writtenAs(v, ctx));
    const bodyJs = lowerBody(bodyCtx);
    const propsJs = written(root.wired);
    const bind = `const ${bindRef(bodyCtx, "$1")} = _arg;`;
    // The props are read out here, where the body's own `$1` does not hide the caller's.
    return propsJs === null
      ? placedTileJs(
          def,
          bodyJs,
          gen,
          enclosingTiles,
          (marked) => `((_arg) => { ${bind} return ${marked}; })(${oneJs})`,
          outer,
        )
      : placedTileJs(
          def,
          `_attachProps(${bodyJs}, _propsOuter)`,
          gen,
          enclosingTiles,
          (marked) =>
            `((_arg, _propsOuter) => { ${bind} return ${marked}; })(${oneJs}, ${propsJs})`,
          outer,
        );
  }
  const written = callSiteProps(t, ctx, turnOf(t, gen));
  const bodyJs = lowerBody(inner);
  const propsJs = written(root.wired);
  const tree = propsJs === null ? bodyJs : `_attachProps(${bodyJs}, ${propsJs})`;
  return placedTileJs(def, tree, gen, enclosingTiles, undefined, outer);
}

function firstPositional(t: TileExpr & { kind: "TileCall" }): TileArg | undefined {
  return t.args.find((a) => a.name === undefined);
}

function contentJs(t: TileExpr & { kind: "TileCall" }, ctx: EvalCtx): string {
  const arg = contentArg(t);
  return arg ? argShownJs(arg, ctx) : '""';
}

/** A tile argument, or a `{…}` entry, as the text it renders (`showJs`). */
function argShownJs(arg: TileArg | TileProp, ctx: EvalCtx): string {
  const e = asExpr(arg.value);
  return showJs(jsOfExpr(e, ctx), e, ctx.gen);
}

function asExpr(v: Expr | TileExpr): Expr {
  return v as Expr;
}

// The parser reads a lower-cased name as a name, since a slot may share it, so `column(leaf)` arrives
// as a `Ref` and `column(leaf())` as a `fn` call where `column(Leaf)` arrives as a tile call; a
// program's tile of that name is lowered as that tile call, so it is marked, bounded and scoped as
// the call is.
function collectChildren(
  t: TileExpr & { kind: "TileCall" },
  gen: GenCtx,
  ctx: EvalCtx,
  enclosingTiles?: EnclosingTiles,
): string {
  const { name: container, args } = t;
  const parts: string[] = [];
  const placed = gen.keyedByPlace(container, args);
  const push = (a: TileArg, js: string): void => {
    parts.push(placed.has(a) ? `_place(${js}, ${parts.length})` : js);
  };
  for (const a of args) {
    if (a.name) continue; // skip named args at container level
    const v = a.value;
    if (isTileExpr(v)) {
      push(a, tileExprJs(v, gen, ctx, enclosingTiles));
      continue;
    }
    // The program's tile, never a builtin of its name, as the checker reads it.
    const named = tileNamedAt(container, a, (name) => gen.tiles.find((x) => x.name === name));
    if (named) push(a, userTileCallJs(named.call, named.def, gen, ctx, enclosingTiles));
    else if (v.kind === "Ref") parts.push("null");
  }
  return childrenJs(container, args, nameOf(namesIn(gen).calls, t).name, parts, gen);
}

/** The list of a container's children, the ones beside a node that has a key known by their place. */
function childrenJs(
  container: string,
  args: readonly TileArg[],
  scope: string,
  parts: readonly string[],
  gen: GenCtx,
): string {
  if (!gen.holdsKeys(container, args)) return `_children(${parts.join(", ")})`;
  gen.usedProps.add("key");
  return `_childrenByPlace(${[JSON.stringify(scope), ...parts].join(", ")})`;
}
