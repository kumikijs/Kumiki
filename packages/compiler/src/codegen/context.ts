import type { EffectDef, FnDef, ReducerDef, SlotDef, TileDef, TileExpr, TypeDef } from "../ast.ts";
import {
  CORE_PARTS,
  HANDLER_MODULES,
  isPerTileFamily,
  TILE_FAMILY,
  type TileFamily,
} from "../builtins.ts";
import type { KeyedByPlace } from "../def-graph.ts";
import { fnScope } from "../fn-scope.ts";
import type { HoldsKeys, IsAnimated } from "../loop-places.ts";
import type { Decoders } from "./decoders.ts";
import type { Encoders } from "./encoders.ts";
import type { NestedRefinements } from "./nested-refinements.ts";
import type { ShowShapes } from "./show-shapes.ts";
import type { WrittenPlaces } from "./written-places.ts";

export type GenCtx = {
  slots: SlotDef[];
  fns: FnDef[];
  tiles: TileDef[];
  reducers: ReducerDef[];
  effects: EffectDef[];
  types: Map<string, TypeDef>;
  /** Built-in tile kinds the generated code emits (filled during generation). */
  usedTiles: Set<string>;
  /** The tile props the generated code writes, by {@link jsProperty} (filled during generation). */
  usedProps: Set<string>;
  /** The calls of elements that a `tab-stop` alone has take the focus. */
  tabStops: ReadonlySet<TileExpr>;
  /** Whether one of them takes the keys of its own that a reducer waits for (set during generation). */
  takesOwnKeys: boolean;
  /** Whether a tile the generated code makes may be styled by the width of the window (set during generation). */
  followsWidth: boolean;
  usedIcons: Set<string>;
  /** Whether the generated code reads the `route` slot (set during generation). */
  readsRoute: boolean;
  /** Whether one render can draw another tile where the one before drew one (set during generation). */
  drawsOther: boolean;
  /** The slots a control binds, whole or in part (filled as the tiles are generated). */
  boundSlots: Set<string>;
  /** Whether the generated code fills a link's target when it renders (set during generation). */
  buildsLinkTarget: boolean;
  /** Set when the program calls `T.from-json`. */
  readsJson: boolean;
  refinements: NestedRefinements;
  decoders: Decoders;
  /** The checks that the program computes outside a `map-request` (filled during generation). */
  heldDecoders: Set<string>;
  encoders: Encoders;
  /** What the bound inputs read their text with, by the names it is declared under. */
  usedReaders: Map<string, string>;
  showShapes: ShowShapes;
  /** The fns a `fold` takes as its step, each emitted once as one (filled during generation). */
  foldSteps: Set<FnDef>;
  keyedByPlace: KeyedByPlace;
  holdsKeys: HoldsKeys;
  isAnimated: IsAnimated;
  /** The number of each thing the program writes that one was asked for (filled during generation). */
  written: Map<string, number>;
  expectedTree?: boolean;
};

export type BindScope = Map<string, string>;

export type EvalCtx = {
  gen: GenCtx;
  localBinds: BindScope;
  /**
   * Every identifier declared so far in the body this belongs to, shadowed ones included, with the
   * suffix its next declaration tries first.
   */
  issued: Map<string, number>;
  /**
   * Inside a reducer, the slots it writes: a read of one takes the write pending in `_next` over
   * the value in `_live`.
   */
  pendingWrites?: PendingWrites;
  /** Of the names in scope, those that hold something of a `volatile` slot. */
  volatileBinds?: ReadonlySet<string>;
  owners?: Owners;
  /** Inside a reducer, the places its assignments give a value of their own. */
  written?: WrittenPlaces;
  /** In `app.init`, whose arguments are computed as the app is made, with nothing running yet. */
  beforeStart?: boolean;
  /** In a `map-request`, whose value goes to a capability where it is computed. */
  ofRequest?: true;
  /** In a tile, the number of what each name in scope stands for. */
  standsFor?: ReadonlyMap<string, number>;
};

/**
 * The variables that know which containers are copies a run has made, for each slot a reducer
 * writes into in place, by its name, and each accumulator a `fold` does, by the JS it is bound to.
 */
export type Owners = {
  readonly slots: ReadonlyMap<string, string>;
  readonly binds: ReadonlyMap<string, string>;
};

export type PendingWrites = ReadonlySet<string> | undefined;

export function makeEvalCtx(
  gen: GenCtx,
  locals: Iterable<string> | BindScope,
  pendingWrites?: PendingWrites,
): EvalCtx {
  const localBinds: BindScope =
    locals instanceof Map ? new Map(locals) : new Map([...locals].map((n) => [n, jsBinding(n)]));
  return {
    gen,
    localBinds,
    issued: new Map([...localBinds.values()].map((js) => [js, 1])),
    pendingWrites,
  };
}

/** Where `fn`'s body is evaluated. */
export function fnEvalCtx(fn: FnDef, gen: GenCtx): EvalCtx {
  return makeEvalCtx(gen, new Map(fnScope(fn).map((b) => [b.name, jsBinding(b.param)])));
}

export function childCtx(ctx: EvalCtx): EvalCtx {
  const child: EvalCtx = {
    gen: ctx.gen,
    localBinds: new Map(ctx.localBinds),
    issued: ctx.issued,
    pendingWrites: ctx.pendingWrites,
  };
  if (ctx.volatileBinds) child.volatileBinds = ctx.volatileBinds;
  if (ctx.owners) child.owners = ctx.owners;
  if (ctx.written) child.written = ctx.written;
  if (ctx.standsFor) child.standsFor = ctx.standsFor;
  if (ctx.beforeStart) child.beforeStart = true;
  if (ctx.ofRequest) child.ofRequest = true;
  return child;
}

/** A copy of `ctx` with `name` declared in it — see {@link declareBind}. */
export function addBind(ctx: EvalCtx, name: string): EvalCtx {
  const out = childCtx(ctx);
  declareBind(out, name);
  return out;
}

export function declareBind(ctx: EvalCtx, name: string): string {
  const js = freshBinding(ctx.issued, name);
  ctx.localBinds.set(name, js);
  if (ctx.volatileBinds?.has(name)) {
    ctx.volatileBinds = new Set([...ctx.volatileBinds].filter((held) => held !== name));
  }
  return js;
}

/** The identifier a read of an in-scope `name` resolves to. */
export function bindRef(ctx: EvalCtx, name: string): string {
  return ctx.localBinds.get(name) ?? jsBinding(name);
}

/**
 * An identifier nothing in the body has declared. A shadowed one stays taken: the declaration that
 * shadows it may sit in the same block, and may read it.
 */
function freshBinding(issued: Map<string, number>, name: string): string {
  const base = jsBinding(name);
  let n = issued.get(base) ?? 0;
  let js = n === 0 ? base : `${base}$${n}`;
  while (issued.has(js)) js = `${base}$${++n}`;
  issued.set(js, 1);
  issued.set(base, n + 1);
  return js;
}

function mapSpecialChars(name: string): string {
  return name.replace(/^\$/, "_d_").replace(/-/g, "_").replace(/\./g, "_");
}

export function jsProperty(name: string): string {
  return mapSpecialChars(name);
}

export function fieldKey(name: string): string {
  return JSON.stringify(name);
}

/**
 * `name` as an object literal's key. In an object literal a plain `"__proto__":` sets the
 * prototype; a computed key is a field.
 */
export function propertyKey(name: string): string {
  return name === "__proto__" ? `[${fieldKey(name)}]` : fieldKey(name);
}

/**
 * `name` as a props object's key, spelled as {@link jsProperty} spells it. A `__proto__` key is
 * computed, as {@link propertyKey} writes it, so it is a prop rather than the prototype.
 */
export function propsKey(name: string): string {
  const key = jsProperty(name);
  return key === "__proto__" ? propertyKey(key) : key;
}

export function tileFamilyVar(f: TileFamily): string {
  return `${f}Tiles`;
}

export function tilePatcherFamilyVar(f: TileFamily): string {
  return `${f}Patchers`;
}

export function tileVar(kind: string): string {
  return `${camelKind(kind)}Tile`;
}

/** The patcher companion to {@link tileVar}. */
export function tilePatcherVar(kind: string): string {
  return `${camelKind(kind)}Patcher`;
}

function camelKind(kind: string): string {
  return kind.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
}

export const EMITTED_MODULE_BINDINGS: readonly string[] = [
  "App",
  "createApp",
  "mountCore",
  "routing",
  ...Object.keys(CORE_PARTS),
  "showMeta",
  "titlePages",
  "describePages",
  "httpRenewal",
  "linkTarget",
  "headRows",
  "readJson",
  "holdAnswer",
  "installAnnouncer",
  "installToast",
  "installConfirm",
  ...Object.keys(HANDLER_MODULES),
  "socketError",
  ...new Set(
    Object.values(TILE_FAMILY).flatMap((f) => [tileFamilyVar(f), tilePatcherFamilyVar(f)]),
  ),
  ...Object.keys(TILE_FAMILY)
    .filter((k) => isPerTileFamily(TILE_FAMILY[k]))
    .flatMap((k) => [tileVar(k), tilePatcherVar(k)]),
];

const JS_RESERVED_WORDS: readonly string[] = [
  "arguments",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "eval",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "let",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
];

const JS_GLOBALS: readonly string[] = [
  "AbortController",
  "Array",
  "Boolean",
  "Date",
  "Error",
  "Function",
  "Infinity",
  "Intl",
  "JSON",
  "Map",
  "Math",
  "NaN",
  "Number",
  "Object",
  "Promise",
  "RangeError",
  "RegExp",
  "Set",
  "String",
  "Symbol",
  "TypeError",
  "URL",
  "WeakMap",
  "WeakSet",
  "clearInterval",
  "clearTimeout",
  "console",
  "document",
  "fetch",
  "globalThis",
  "isFinite",
  "isNaN",
  "parseFloat",
  "parseInt",
  "queueMicrotask",
  "setInterval",
  "setTimeout",
  "structuredClone",
  "undefined",
  "window",
];

/** Every name a user binding must not become. */
const JS_UNSAFE_BINDINGS: ReadonlySet<string> = new Set([
  ...JS_RESERVED_WORDS,
  ...JS_GLOBALS,
  ...EMITTED_MODULE_BINDINGS,
]);

/** Before the name of a reducer that takes no key which an element inside this one has run it for. */
export const OWN_KEYS = "@";

export function handlerMemoPreamble(gen: GenCtx): string {
  const run = "App._dispatch(n, el, press)";
  const handler = gen.takesOwnKeys
    ? [
        "    fn = (el, press, e) => {",
        "      const ran = (e && _ranFor.get(e)) ?? new Set();",
        "      if (e) _ranFor.set(e, ran);",
        "      return names.reduce((taken, name) => {",
        `        const n = name.replace("${OWN_KEYS}", "");`,
        "        if (n !== name && ran.has(n)) return taken;",
        "        ran.add(n);",
        `        return ${run} || taken;`,
        "      }, false);",
        "    };",
      ]
    : [`    fn = (el, press) => names.reduce((taken, n) => ${run} || taken, false);`];
  return [
    "const _handlerCache = new Map();",
    ...(gen.takesOwnKeys ? ["const _ranFor = new WeakMap();"] : []),
    "function _h(...names) {",
    '  const key = names.join("|");',
    "  let fn = _handlerCache.get(key);",
    "  if (fn === undefined) {",
    ...handler,
    "    _handlerCache.set(key, fn);",
    "  }",
    "  return fn;",
    "}",
  ].join("\n");
}

/** A reference to the memoised handler for `names`, as emitted in tile props. */
export function handlerRef(names: readonly string[]): string {
  return `_h(${names.map((n) => JSON.stringify(n)).join(", ")})`;
}

export function jsBinding(name: string): string {
  // The `$…` namespace is the compiler's own and already lands in `_d_…`.
  if (name.startsWith("$")) return mapSpecialChars(name);
  const mapped = name.replace(/_/g, "_$").replace(/[-.]/g, "_");
  return JS_UNSAFE_BINDINGS.has(mapped) ? `${mapped}$` : mapped;
}

/**
 * The JS function a program's fn is emitted as. A call that names a fn reaches it whatever else is in
 * scope, so it is spelled where no {@link jsBinding} can land: a local of the same name would shadow
 * it.
 */
export function fnVar(name: string): string {
  return `_fn_${jsBinding(name)}`;
}

/** The JS function the fn `name` is emitted as for a `fold` to step by: see `foldStepOfFn`. */
export function foldStepVar(name: string): string {
  return `_step_${jsBinding(name)}`;
}

export type EnclosingTiles = readonly string[];
