import { type AppDef, isStateStyleId, type ReducerDef } from "../ast.ts";
import {
  CORE_PARTS,
  type CorePart,
  isPerTileFamily,
  TILE_FAMILY,
  type TileFamily,
  tileModule,
  withImportedModules,
} from "../builtins.ts";
import {
  type GenCtx,
  tileFamilyVar,
  tilePatcherFamilyVar,
  tilePatcherVar,
  tileVar,
} from "./context.ts";
import { type StorageHandler, storageHandlerOf } from "./emit-effect.ts";
import { collectEmits } from "./emit-reducer.ts";
import { slotGate } from "./emit-slot.ts";

type IndexedHandler = "indexedRead" | "indexedWrite" | "indexedDelete";

export type RuntimeUsage = {
  /** Tile family modules the app renders whole, in stable order. */
  families: TileFamily[];
  tiles: string[];
  /** The parts of `mountCore` the app uses, in stable order. */
  parts: CorePart[];
  router: boolean;
  storage: StorageHandler[];
  /** The IndexedDB effect handlers referenced by generated invokes. */
  indexed: IndexedHandler[];
  http: boolean;
  toast: boolean;
  confirm: boolean;
  testkit: boolean;
  /** Runtime module file basenames the generated imports reference. */
  modules: string[];
};

/** The order the storage handlers are imported in, so the header is stable. */
const STORAGE_HANDLER_ORDER: StorageHandler[] = [
  "storageRead",
  "storageWrite",
  "storageClear",
  "sessionRead",
  "sessionWrite",
  "sessionClear",
];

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
  return on.name !== "app.start" && on.name !== "app.error";
}

function emittedNames(app: AppDef, reducers: ReducerDef[]): Set<string> {
  const emits = new Set<string>();
  for (const r of reducers) for (const e of collectEmits(r.do)) emits.add(e);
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

export function analyzeRuntimeUsage(
  app: AppDef,
  gen: GenCtx,
  given: { themed: boolean; testkit: boolean; router: boolean },
): RuntimeUsage {
  const { reducers, effects, usedTiles, usedProps } = gen;
  const emits = emittedNames(app, reducers);
  const families = TILE_FAMILY_ORDER.filter(
    (f) => !isPerTileFamily(f) && [...usedTiles].some((t) => TILE_FAMILY[t] === f),
  );
  const tiles = [...usedTiles].filter((t) => isPerTileFamily(TILE_FAMILY[t])).sort();
  const handlers = new Set(effects.map((e) => storageHandlerOf(e, gen)));
  const storage = STORAGE_HANDLER_ORDER.filter((h) => handlers.has(h));
  const indexed: IndexedHandler[] = [];
  if (effects.some((e) => e.cap === "indexed.read")) indexed.push("indexedRead");
  if (effects.some((e) => e.cap === "indexed.write")) indexed.push("indexedWrite");
  if (effects.some((e) => e.cap === "indexed.delete")) indexed.push("indexedDelete");
  const http = effects.some((e) => e.cap.startsWith("http."));
  const toast = app.caps.includes("notification.show") || emits.has("toast");
  const confirm = emits.has("confirm");
  const { testkit, router } = given;
  const uses: Record<CorePart, boolean> = {
    startEffects: emits.size > 0,
    createNavigation: router,
    startAutoFocus: usedProps.has("auto_focus"),
    motion: usedProps.has("motion") || usedProps.has("transition"),
    applyStateStyles: [...usedProps].some(isStateStyleId),
    listenPageEvents: reducers.some((r) => isPageEvent(r.on)),
    trackTileEvents: reducers.some(
      (r) => r.on.kind === "LifecycleEvent" && r.on.tileTarget !== undefined,
    ),
    routeEvents: reducers.some(
      (r) => r.on.kind === "LifecycleEvent" && r.on.routePattern !== undefined,
    ),
    theming: given.themed,
    applyAppMeta: app.meta !== undefined,
    titlePages: usedTiles.has("page") && usedProps.has("title"),
    reportRejectedBatch: gen.slots.some((s) => slotGate(s.type, gen) !== "none"),
    reconcileKeyed: usedProps.has("key"),
  };
  const parts = (Object.keys(CORE_PARTS) as CorePart[]).filter((part) => uses[part]);

  const modules = withImportedModules([
    "core",
    "stdlib",
    ...parts.map((part) => CORE_PARTS[part]),
    ...(testkit ? ["testkit"] : []),
    ...(router ? ["router"] : []),
    ...(storage.length > 0 ? ["effects-storage"] : []),
    ...(indexed.length > 0 ? ["effects-indexed"] : []),
    ...(http ? ["effects-http"] : []),
    ...(toast ? ["effects-toast"] : []),
    ...(confirm ? ["effects-confirm"] : []),
    ...families.map((f) => `tiles-${f}`),
    ...tiles.map((t) => tileModule(t) as string),
  ]);
  return {
    families,
    tiles,
    parts,
    router,
    storage,
    indexed,
    http,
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

export function emitImportHeader(
  usage: RuntimeUsage,
  opts: { runtimeModulesDir?: string; runtimeSpecifier: string },
): string[] {
  const header: string[] = [];
  if (opts.runtimeModulesDir) {
    const dir = opts.runtimeModulesDir.replace(/\/+$/, "");
    const partsOf = (module: string) => usage.parts.filter((part) => CORE_PARTS[part] === module);
    header.push(
      `import { ${["mountCore", ...partsOf("core")].join(", ")} } from "${dir}/core.js";`,
    );
    // Read off the namespace, so a linked build keeps only the functions the module calls.
    header.push(`import * as ${usage.testkit ? "_stdlibCore" : "_s"} from "${dir}/stdlib.js";`);
    if (usage.testkit) header.push(`import { _stdlibTest } from "${dir}/testkit.js";`);
    for (const part of usage.parts) {
      const module = CORE_PARTS[part];
      if (module === "core" || module === "router") continue;
      header.push(`import { ${part} } from "${dir}/${module}.js";`);
    }
    if (usage.router)
      header.push(
        `import { ${[...partsOf("router"), "routing"].join(", ")} } from "${dir}/router.js";`,
      );
    if (usage.storage.length > 0)
      header.push(`import { ${usage.storage.join(", ")} } from "${dir}/effects-storage.js";`);
    if (usage.indexed.length > 0)
      header.push(`import { ${usage.indexed.join(", ")} } from "${dir}/effects-indexed.js";`);
    if (usage.http) header.push(`import { httpFetch } from "${dir}/effects-http.js";`);
    if (usage.toast) header.push(`import { installToast } from "${dir}/effects-toast.js";`);
    if (usage.confirm) header.push(`import { installConfirm } from "${dir}/effects-confirm.js";`);
    for (const f of usage.families) {
      header.push(
        `import { ${tileFamilyVar(f)}, ${tilePatcherFamilyVar(f)} } from "${dir}/tiles-${f}.js";`,
      );
    }
    for (const t of usage.tiles) {
      header.push(
        `import { ${tileVar(t)}, ${tilePatcherVar(t)} } from "${dir}/${tileModule(t)}.js";`,
      );
    }
    header.push("");
    if (usage.testkit) header.push("const _s = { ..._stdlibCore, ..._stdlibTest };");
    const tileEntries = [
      ...usage.families.map((f) => `...${tileFamilyVar(f)}`),
      ...usage.tiles.map((t) => `${tileKey(t)}: ${tileVar(t)}`),
    ];
    const patcherEntries = [
      ...usage.families.map((f) => `...${tilePatcherFamilyVar(f)}`),
      ...usage.tiles.map((t) => `${tileKey(t)}: ${tilePatcherVar(t)}`),
    ];
    header.push(`const _tiles = { ${tileEntries.join(", ")} };`);
    header.push(`const _patchers = { ${patcherEntries.join(", ")} };`);
    header.push("");
  } else {
    const names = [
      "mount",
      "_stdlib",
      ...usage.storage,
      ...usage.indexed,
      ...(usage.http ? ["httpFetch"] : []),
    ];
    header.push(`import { ${names.join(", ")} } from "${opts.runtimeSpecifier}";`);
    header.push("");
    header.push("const _s = _stdlib;");
    header.push("");
  }
  return header;
}
