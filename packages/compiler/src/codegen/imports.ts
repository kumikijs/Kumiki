import { type AppDef, isStateStyleId, type ReducerDef } from "../ast.ts";
import {
  CORE_PARTS,
  type CorePart,
  HANDLER_MODULES,
  type Handler,
  INPUT_ELEMENTS,
  isPerTileFamily,
  TILE_FAMILY,
  type TileFamily,
  tileModule,
  withImportedModules,
} from "../builtins.ts";
import { failsWithSocketError } from "../capabilities.ts";
import { isStatusEvent } from "../handed-over.ts";
import { emittedEffects } from "../typecheck/expr-walk.ts";
import {
  type GenCtx,
  tileFamilyVar,
  tilePatcherFamilyVar,
  tilePatcherVar,
  tileVar,
} from "./context.ts";
import { renewingHandlers } from "./emit-app.ts";
import { answersByHost, handlerOf } from "./emit-effect.ts";
import { slotGate } from "./emit-slot.ts";

export type RuntimeUsage = {
  /** Tile family modules the app renders whole, in stable order. */
  families: TileFamily[];
  tiles: string[];
  /** The parts of `mountCore` the app uses, in stable order. */
  parts: CorePart[];
  /** The export of the runtime that is the app's `pageHead`. */
  pageHead: "showMeta" | "titlePages" | "describePages";
  router: boolean;
  linkTarget: boolean;
  headRows: boolean;
  /** The effect handlers generated invokes call, in stable order. */
  handlers: Handler[];
  socketError: boolean;
  httpRenewal: boolean;
  readsJson: boolean;
  holdsAnswers: boolean;
  /** A `toast` tile is used, and no `toast` effect, whose part reads the texts of both aloud. */
  announcer: boolean;
  toast: boolean;
  confirm: boolean;
  testkit: boolean;
  /** Runtime module file basenames the generated imports reference. */
  modules: string[];
};

const HANDLERS = Object.keys(HANDLER_MODULES) as Handler[];

export const TILE_FAMILY_ORDER: TileFamily[] = [
  "layout",
  "text",
  "input",
  "collection",
  "overlay",
  "media",
  "status",
];

/** Whether the page raises `on`: an `app.*` event that is neither the mount's nor an error's. */
function isPageEvent(on: ReducerDef["on"]): boolean {
  if (on.kind !== "LifecycleEvent" || !on.name.startsWith("app.")) return false;
  return on.name !== "app.start" && on.name !== "app.error" && !isStatusEvent(on);
}

function emittedNames(app: AppDef, reducers: ReducerDef[]): Set<string> {
  const emits = new Set<string>();
  for (const r of reducers) for (const e of emittedEffects(r.do)) emits.add(e);
  for (const e of app.init) if (e.kind === "Call") emits.add(e.callee);
  return emits;
}

const MOVES = ["navigate", "navigate-replace", "navigate-back", "scroll-to"];

const routePatternOf = (r: ReducerDef): string | undefined =>
  r.on.kind === "LifecycleEvent" ? r.on.routePattern?.pattern : undefined;

/**
 * Whether the app shows one tile wherever it is mounted: it routes to no other, has nothing that
 * moves off that one, and tells no path from another.
 */
function showsOneTile(app: AppDef, { reducers, usedTiles }: GenCtx): boolean {
  const emits = emittedNames(app, reducers);
  return (
    app.routes.every((r) => r.tile === app.routes[0]?.tile && !r.tile.startsWith(">>")) &&
    app.routes.every((r) => r.path === "/" || r.path === "/404") &&
    !app.caps.some((c) => c.startsWith("nav.")) &&
    !MOVES.some((name) => emits.has(name)) &&
    !usedTiles.has("link") &&
    !usedTiles.has("route-outlet") &&
    !reducers.some((r) => routePatternOf(r) === "/404")
  );
}

/** Whether the page at `/` is the app's page at every path, with no `/404` for the others. */
export function isOnePage(app: AppDef, gen: GenCtx): boolean {
  return app.routes.length === 1 && app.routes[0]?.path === "/" && showsOneTile(app, gen);
}

/** Whether a build ships the router: the app has more than one page, or tells where it is mounted. */
export function usesRouter(app: AppDef, gen: GenCtx): boolean {
  return (
    !showsOneTile(app, gen) ||
    gen.readsRoute ||
    gen.reducers.some((r) => routePatternOf(r) !== undefined)
  );
}

/** The tiles a user can be in with the keyboard, before a client takes the page over. */
const FOCUSED_TILES = [...INPUT_ELEMENTS, "link", "details", "scroll", "audio", "video"];

export function analyzeRuntimeUsage(
  app: AppDef,
  gen: GenCtx,
  given: { themed: boolean; testkit: boolean; router: boolean; hostMounts: boolean },
): RuntimeUsage {
  const { reducers, effects, usedTiles, usedProps } = gen;
  const emits = emittedNames(app, reducers);
  const families = TILE_FAMILY_ORDER.filter(
    (f) => !isPerTileFamily(f) && [...usedTiles].some((t) => TILE_FAMILY[t] === f),
  );
  const tiles = [...usedTiles].filter((t) => isPerTileFamily(TILE_FAMILY[t])).sort();
  const called = new Set(effects.map((e) => handlerOf(e, gen)));
  const handlers = HANDLERS.filter((h) => called.has(h));
  const socketError = effects.some((e) => failsWithSocketError(e.cap));
  const holdsAnswers = effects.some((e) => answersByHost(e, gen));
  const httpRenewal = renewingHandlers(app.http, gen).length > 0;
  const toast = app.caps.includes("notification.show") || emits.has("toast");
  const announcer = !toast && (usedTiles.has("toast") || !showsOneTile(app, gen));
  const confirm = emits.has("confirm");
  const { testkit, router, hostMounts } = given;
  const hasControl = INPUT_ELEMENTS.some((tile) => tile !== "button" && usedTiles.has(tile));
  const pagesSay = (props: string[]): boolean =>
    usedTiles.has("page") && props.some((prop) => usedProps.has(prop));
  const describesPages = pagesSay(["description", "og_image", "canonical"]);
  const titlesPages = pagesSay(["title"]);
  const uses: Record<CorePart, boolean> = {
    startEffects: emits.size > 0,
    createNavigation: router,
    // A host may mount the app over the page its server rendered, all of which is drawn again.
    keepFocus:
      (hostMounts &&
        (usedProps.has("tab_stop") || FOCUSED_TILES.some((tile) => usedTiles.has(tile)))) ||
      !showsOneTile(app, gen) ||
      gen.slots.some((s) => s.name === app.theme?.name) ||
      gen.drawsOther ||
      hasControl,
    startAutoFocus: usedProps.has("auto_focus"),
    motion: usedProps.has("motion") || usedProps.has("transition"),
    breakpointStyles: gen.followsWidth,
    applyStateStyles: [...usedProps].some(isStateStyleId),
    styleElements: hostMounts,
    listenPageEvents: reducers.some((r) => isPageEvent(r.on)),
    trackTileEvents: reducers.some(
      (r) => r.on.kind === "LifecycleEvent" && r.on.tileTarget !== undefined,
    ),
    routeEvents: reducers.some(
      (r) => r.on.kind === "LifecycleEvent" && r.on.routePattern !== undefined,
    ),
    theming: given.themed,
    pageHead: app.meta !== undefined || describesPages || titlesPages,
    reportRejectedBatch: gen.slots.some((s) => slotGate(s.type, gen) !== "none"),
    reconcileKeyed: usedProps.has("key"),
    keepEntries: hasControl,
    startFields:
      hasControl || usedTiles.has("tooltip") || (usedTiles.has("form") && usedTiles.has("error")),
    takesKey: reducers.some((r) => r.on.kind === "UiEvent" && r.on.keys !== undefined),
  };
  const parts = (Object.keys(CORE_PARTS) as CorePart[]).filter((part) => uses[part]);

  const modules = withImportedModules([
    "core",
    "stdlib",
    ...parts.map((part) => CORE_PARTS[part]),
    ...(testkit ? ["testkit"] : []),
    ...(router ? ["router"] : []),
    ...handlers.map((h) => HANDLER_MODULES[h]),
    ...(httpRenewal ? ["http-renewal"] : []),
    ...(gen.readsJson ? ["effects-decode"] : []),
    ...(holdsAnswers ? ["held-answers"] : []),
    ...(announcer ? ["announcer"] : []),
    ...(toast ? ["effects-toast"] : []),
    ...(confirm ? ["effects-confirm"] : []),
    ...families.map((f) => `tiles-${f}`),
    ...tiles.map((t) => tileModule(t) as string),
  ]);
  return {
    families,
    tiles,
    parts,
    pageHead: describesPages ? "describePages" : titlesPages ? "titlePages" : "showMeta",
    router,
    linkTarget: gen.buildsLinkTarget,
    headRows: usedTiles.has("table-head"),
    handlers,
    socketError,
    httpRenewal,
    readsJson: gen.readsJson,
    holdsAnswers,
    announcer,
    toast,
    confirm,
    testkit,
    modules,
  };
}

/** A tile kind as an object key: quoted only when it is not an identifier. */
function tileKey(kind: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(kind) ? kind : JSON.stringify(kind);
}

/** Where the generated module imports the runtime from. */
export type RuntimeImports = {
  runtimeModulesDir?: string;
  runtimeParts?: boolean;
  runtimeSpecifier: string;
};

/** Whether the generated module imports only what the app uses, rather than the whole runtime. */
export const importsUsedParts = (opts: RuntimeImports): boolean =>
  opts.runtimeParts === true || !!opts.runtimeModulesDir;

/** The export of the runtime that the app is given as `part`. */
const partName = (part: CorePart, { pageHead }: RuntimeUsage): string =>
  part === "pageHead" ? pageHead : part;

type NamedImport = [module: string, names: string[]];

/** The runtime modules the app imports by name, with what it imports of each. */
function namedImports(usage: RuntimeUsage): NamedImport[] {
  const partsOf = (module: string) =>
    usage.parts.filter((part) => CORE_PARTS[part] === module).map((part) => partName(part, usage));
  const ownModules = new Set<string>(usage.parts.map((part) => CORE_PARTS[part]));
  for (const module of ["core", "router"]) ownModules.delete(module);
  const imports: NamedImport[] = [
    ["core", ["mountCore", ...partsOf("core")]],
    ["testkit", usage.testkit ? ["_stdlibTest"] : []],
    ...[...ownModules].map((module): NamedImport => [module, partsOf(module)]),
    [
      "router",
      [
        ...(usage.router ? [...partsOf("router"), "routing"] : []),
        ...(usage.linkTarget ? ["linkTarget"] : []),
      ],
    ],
    ...[...new Set(Object.values(HANDLER_MODULES))].map(
      (module): NamedImport => [
        module,
        [
          ...usage.handlers.filter((h) => HANDLER_MODULES[h] === module),
          ...(module === "sockets" && usage.socketError ? ["socketError"] : []),
        ],
      ],
    ),
    ["http-renewal", usage.httpRenewal ? ["httpRenewal"] : []],
    ["effects-decode", usage.readsJson ? ["readJson"] : []],
    ["held-answers", usage.holdsAnswers ? ["holdAnswer"] : []],
    ["announcer", usage.announcer ? ["installAnnouncer"] : []],
    ["effects-toast", usage.toast ? ["installToast"] : []],
    ["effects-confirm", usage.confirm ? ["installConfirm"] : []],
    ...usage.families.map(
      (f): NamedImport => [`tiles-${f}`, [tileFamilyVar(f), tilePatcherFamilyVar(f)]],
    ),
    ["tiles-collection", usage.headRows ? ["headRows"] : []],
    ...usage.tiles.map(
      (t): NamedImport => [tileModule(t) as string, [tileVar(t), tilePatcherVar(t)]],
    ),
  ];
  return imports.filter(([, names]) => names.length > 0);
}

/** What `mountCore` is given of the runtime, as the properties of an object literal. */
export function mountParts(usage: RuntimeUsage): string[] {
  const builtins = [
    ...(usage.announcer ? ["installAnnouncer"] : []),
    ...(usage.toast ? ["installToast"] : []),
    ...(usage.confirm ? ["installConfirm"] : []),
  ];
  return [
    "tiles: _tiles",
    "tilePatchers: _patchers",
    ...usage.parts.map((part) => {
      const name = partName(part, usage);
      return name === part ? part : `${part}: ${name}`;
    }),
    ...(usage.router ? ["routing"] : []),
    ...(builtins.length > 0 ? [`builtins: [${builtins.join(", ")}]`] : []),
  ];
}

const moduleIn = (dir: string, module: string): string => `${dir.replace(/\/+$/, "")}/${module}.js`;

/** The runtime module a host page mounts an app with. */
export const EMBED_MODULE = "embed";

export const emitEmbedExport = (runtimeModulesDir: string): string =>
  `export { defineKumikiElement, hydrate, mount } from "${moduleIn(runtimeModulesDir, EMBED_MODULE)}";`;

export function emitImportHeader(usage: RuntimeUsage, opts: RuntimeImports): string[] {
  if (!importsUsedParts(opts)) {
    const names = [
      "mount",
      "_stdlib",
      ...usage.handlers,
      ...(usage.socketError ? ["socketError"] : []),
      ...(usage.httpRenewal ? ["httpRenewal"] : []),
      ...(usage.readsJson ? ["readJson"] : []),
      ...(usage.holdsAnswers ? ["holdAnswer"] : []),
      ...(usage.linkTarget ? ["linkTarget"] : []),
      ...(usage.headRows ? ["headRows"] : []),
    ];
    return [
      `import { ${names.join(", ")} } from "${opts.runtimeSpecifier}";`,
      "",
      "const _s = _stdlib;",
      "",
    ];
  }
  const dir = opts.runtimeModulesDir || undefined;
  const named = namedImports(usage);
  const imports: NamedImport[] =
    dir === undefined
      ? [[`${opts.runtimeSpecifier}/parts`, named.flatMap(([, names]) => names)]]
      : named.map(([module, names]) => [moduleIn(dir, module), names]);
  const stdlib = dir === undefined ? `${opts.runtimeSpecifier}/stdlib` : moduleIn(dir, "stdlib");
  const tileEntries = [
    ...usage.families.map((f) => `...${tileFamilyVar(f)}`),
    ...usage.tiles.map((t) => `${tileKey(t)}: ${tileVar(t)}`),
  ];
  const patcherEntries = [
    ...usage.families.map((f) => `...${tilePatcherFamilyVar(f)}`),
    ...usage.tiles.map((t) => `${tileKey(t)}: ${tilePatcherVar(t)}`),
  ];
  return [
    ...imports.map(([from, names]) => `import { ${names.join(", ")} } from "${from}";`),
    // Read off the namespace, so a linked build keeps only the functions the module calls.
    `import * as ${usage.testkit ? "_stdlibCore" : "_s"} from "${stdlib}";`,
    "",
    ...(usage.testkit ? ["const _s = { ..._stdlibCore, ..._stdlibTest };"] : []),
    `const _tiles = { ${tileEntries.join(", ")} };`,
    `const _patchers = { ${patcherEntries.join(", ")} };`,
    "",
  ];
}
