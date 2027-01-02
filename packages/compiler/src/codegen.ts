import { basePath } from "@kumikijs/runtime/route-target";
import type {
  AppDef,
  EffectDef,
  FnDef,
  Program,
  ReducerDef,
  SlotDef,
  TestDef,
  TileDef,
  TypeDef,
} from "./ast.ts";
import { failsWithText, lacksProvider, type RegisteredCapabilities } from "./capabilities.ts";
import type { GenCtx } from "./codegen/context.ts";
import { handlerMemoPreamble, jsBinding, makeEvalCtx } from "./codegen/context.ts";
import { decoders } from "./codegen/decoders.ts";
import {
  appAnalyticsJson,
  appMetaJson,
  emitFromInitExpr,
  httpConfigJs,
  indexedDbConfigJs,
} from "./codegen/emit-app.ts";
import { genEffect, TEXT_FAILURE_HELPER } from "./codegen/emit-effect.ts";
import { genFn } from "./codegen/emit-fn.ts";
import { genReducer } from "./codegen/emit-reducer.ts";
import { emitSlots } from "./codegen/emit-slot.ts";
import { coverageJs, genTest } from "./codegen/emit-test.ts";
import { bindReaderDecls, genRouteTile, genTile } from "./codegen/emit-tile.ts";
import { encoders } from "./codegen/encoders.ts";
import { foldStepOfFn, jsOfExpr } from "./codegen/expr.ts";
import {
  analyzeRuntimeUsage,
  EMBED_MODULE,
  emitEmbedExport,
  emitImportHeader,
  importsUsedParts,
  isOnePage,
  mountParts,
  usesRouter,
} from "./codegen/imports.ts";
import { nestedRefinements } from "./codegen/nested-refinements.ts";
import { builtInNotFoundJs } from "./codegen/not-found.ts";
import { showShapes } from "./codegen/show-shapes.ts";
import { holdsKeys, isAnimated, keyedByPlace } from "./loop-places.ts";
import { STDLIB_TYPES } from "./stdlib-types.ts";
import { withBases } from "./theme-base.ts";
import { tabStops } from "./typecheck/tile-collect.ts";

export type CodegenOptions = {
  runtimeSpecifier: string;
  /**
   * Emit the in-language `test` definitions on the app, as `_tests`, with their static
   * coverage as `_coverage`. For a program without tests, `_tests` is `[]` and `_coverage`
   * lists its definitions with none used. Off for production builds.
   */
  includeTests?: boolean;
  /**
   * Give each effect what reads the results a scenario scripts for it, by the types of its `out=`
   * (`EffectSpec.scripted`). Off for production builds.
   */
  scriptedResults?: boolean;
  /**
   * Export the app and its `createApp` instead of mounting it in the page's `#root`. Beside its
   * runtime (`runtimeModulesDir`), the module exports what mounts it too.
   */
  exportApp?: boolean;
  runtimeModulesDir?: string;
  /**
   * Import only what the app uses, from `<runtimeSpecifier>/parts` and `<runtimeSpecifier>/stdlib`,
   * so that a bundler leaves the rest of the runtime out.
   */
  runtimeParts?: boolean;
  /** Reads an `episode-test`'s `load` file; without it, such a test fails instead of replaying nothing. */
  readEpisodeLog?: (relativePath: string) => string;
  /** The built-in icon set. The app carries the path data of the icons it names, and no other. */
  icons?: Record<string, string>;
  /**
   * Give each slot a key of its type (`typeKey`), which `kumiki dev` compares on a hot update to
   * start a slot whose type changed at its initial value. Two compilations give a slot the same key
   * only when its type is the same with every type name in it expanded (up to a 106-bit hash).
   * Renaming a type, reordering a record's fields or a union's variants, and adding or dropping
   * `nominal` or a refinement keep the key, except in a type too big to compare by its structure,
   * whose key is of its definitions as written, names included. Off for production builds.
   */
  slotTypeKeys?: boolean;
  /**
   * The path the app is served under, such as `/my-app/`. A mount or a server render of the app
   * takes it as its own `base`, unless it is given another.
   */
  base?: string;
  /**
   * The module whose default export has the providers of the page that the app is mounted in. An app
   * that is exported is given its own where it is mounted.
   */
  providersModule?: string;
  /** Project-registered capabilities (from `kumiki.caps.json`), which the page's host answers. */
  capabilities?: RegisteredCapabilities;
};

export type CodegenResult = {
  js: string;
  runtimeModules: string[];
  usedIcons: string[];
};

export function codegen(program: Program, opts: CodegenOptions): CodegenResult {
  const types = new Map<string, TypeDef>(STDLIB_TYPES.map((d) => [d.name, d]));
  for (const d of program.defs) {
    if (d.kind === "TypeDef") types.set(d.name, d);
  }
  const slots = program.defs.filter((d): d is SlotDef => d.kind === "SlotDef");
  const effects = program.defs.filter((d): d is EffectDef => d.kind === "EffectDef");
  const reducers = program.defs.filter((d): d is ReducerDef => d.kind === "ReducerDef");
  const fns = program.defs.filter((d): d is FnDef => d.kind === "FnDef");
  const tiles = program.defs.filter((d): d is TileDef => d.kind === "TileDef");
  const tileNamed = (name: string) => tiles.find((t) => t.name === name);
  const apps = program.defs.filter((d): d is AppDef => d.kind === "AppDef");
  const themes = withBases(program.defs.filter((d) => d.kind === "ThemeDef"));
  const motions = program.defs.filter(
    (d): d is import("./ast.ts").MotionDef => d.kind === "MotionDef",
  );
  const tests = program.defs.filter((d): d is TestDef => d.kind === "TestDef");
  const app = apps[0];
  if (!app) throw new Error("No app definition found");

  const refinements = nestedRefinements({ types });
  const ctx: GenCtx = {
    slots,
    fns,
    tiles,
    reducers,
    effects,
    types,
    usedTiles: new Set(),
    usedProps: new Set(),
    tabStops: tabStops(new Map(tiles.map((t) => [t.name, t]))),
    takesOwnKeys: false,
    followsWidth: false,
    usedIcons: new Set(),
    readsRoute: false,
    drawsOther: false,
    boundSlots: new Set(),
    buildsLinkTarget: false,
    readsJson: false,
    refinements,
    decoders: decoders({ types }, refinements, (e) => jsOfExpr(e, makeEvalCtx(ctx, []))),
    heldDecoders: new Set(),
    encoders: encoders({ types }),
    usedReaders: new Map(),
    showShapes: showShapes(),
    foldSteps: new Set(),
    keyedByPlace: keyedByPlace(tileNamed),
    holdsKeys: holdsKeys(tileNamed),
    isAnimated: isAnimated(tileNamed),
    written: new Map(),
  };

  const scripted = opts.scriptedResults
    ? decoders({ types }, refinements, (e) => jsOfExpr(e, makeEvalCtx(ctx, [])), true)
    : undefined;

  const lines: string[] = [];

  lines.push("function createApp() {");
  // What runs a handler, the bound-input readers and the shown shapes go here once the body below has said which it uses.
  const readersAt = lines.length;

  for (const fn of fns) {
    lines.push(genFn(fn, ctx));
  }

  const refinementsAt = lines.length;

  lines.push(httpConfigJs(app.http, ctx));
  lines.push(indexedDbConfigJs(app.indexedDb));
  lines.push("");

  if (effects.some((e) => failsWithText(e.cap))) lines.push(TEXT_FAILURE_HELPER);
  lines.push("const _effects = {");
  for (const eff of effects) {
    const unprovided = lacksProvider(eff.cap, app, opts.capabilities ?? []);
    lines.push(`  ${JSON.stringify(eff.name)}: ${genEffect(eff, ctx, unprovided, scripted)},`);
  }
  lines.push("};");
  lines.push("");

  lines.push(
    ...emitSlots(slots, ctx, {
      typeKeys: opts.slotTypeKeys === true,
      hostWrites: opts.exportApp === true,
    }),
  );
  lines.push("");

  // An assigning loop would drop a slot named "__proto__". A slot whose initial value threw has no
  // value, so a hot update finds none to keep for it.
  lines.push(
    'const _live = Object.fromEntries(Object.entries(_slots).filter(([, v]) => !("thrown" in v)).map(([k, v]) => [k, v.value]));',
  );
  lines.push("");

  lines.push("const _reducers = [");
  // The reducers go here once the routes have said which slots their controls bind.
  const reducersAt = lines.length;
  lines.push("];");
  lines.push("");

  lines.push("const _routes = [");
  for (const r of app.routes) {
    if (r.tile.startsWith(">>")) {
      const target = r.tile.slice(2);
      lines.push(
        `  { pattern: ${JSON.stringify(r.path)}, redirectTo: ${JSON.stringify(target)} },`,
      );
    } else {
      const tile = tiles.find((t) => t.name === r.tile);
      const where = `Route ${r.path}`;
      if (!tile) throw new Error(`${where} targets undefined tile "${r.tile}"`);
      const sr = tile.scrollRestoration === false ? ", scrollRestoration: false" : "";
      const name = `name: ${JSON.stringify(tile.name)}`;
      if (tile.subRoutes && tile.subRoutes.length > 0) {
        lines.push(
          `  { pattern: ${JSON.stringify(r.path)}, ${name}, tile: (_fill) => ${genRouteTile(tile, ctx, where, "_fill")}${sr}, subRoutes: [`,
        );
        for (const subR of tile.subRoutes) {
          if (subR.tile.startsWith(">>")) {
            lines.push(
              `    { pattern: ${JSON.stringify(subR.path)}, redirectTo: ${JSON.stringify(subR.tile.slice(2))} },`,
            );
          } else {
            const childTile = tiles.find((t) => t.name === subR.tile);
            const childWhere = `Sub-route ${subR.path} in tile "${tile.name}"`;
            if (!childTile) throw new Error(`${childWhere} targets undefined tile "${subR.tile}"`);
            const csr = childTile.scrollRestoration === false ? ", scrollRestoration: false" : "";
            lines.push(
              `    { pattern: ${JSON.stringify(subR.path)}, name: ${JSON.stringify(childTile.name)}, tile: () => ${genRouteTile(childTile, ctx, childWhere)}${csr} },`,
            );
          }
        }
        lines.push(`  ] },`);
      } else {
        lines.push(
          `  { pattern: ${JSON.stringify(r.path)}, ${name}, tile: () => ${genRouteTile(tile, ctx, where)}${sr} },`,
        );
      }
    }
  }
  lines.push("];");
  lines.push("");

  lines.splice(reducersAt, 0, ...reducers.map((r) => genReducer(r, ctx)));

  // Theme registry — the app's chosen theme is selected at mount time.
  lines.push("const _themes = {");
  for (const t of themes) {
    lines.push(`  ${JSON.stringify(t.name)}: ${JSON.stringify(t.body)},`);
  }
  lines.push("};");
  const themeRef = app.theme ? JSON.stringify(app.theme.name) : "null";
  lines.push("");

  lines.push("const _motions = {");
  for (const m of motions) {
    lines.push(`  ${JSON.stringify(m.name)}: ${JSON.stringify(m.body)},`);
  }
  lines.push("};");
  lines.push("");

  // App object for this instance (its closures above bind to this call's `_live`).
  lines.push("const App = {");
  lines.push("  slots: _slots,");
  lines.push(`  caps: ${JSON.stringify(app.caps)},`);
  const base = basePath(opts.base);
  if (base !== "") lines.push(`  base: ${JSON.stringify(`${base}/`)},`);
  lines.push("  reducers: _reducers,");
  lines.push("  effects: _effects,");
  lines.push(`  init: [${app.init.map((e) => emitFromInitExpr(e, ctx)).join(", ")}],`);
  if (ctx.heldDecoders.size > 0) {
    lines.push(`  decoders: { ${[...ctx.heldDecoders].join(", ")} },`);
  }
  lines.push("  routes: _routes,");
  lines.push("  live: _live,");
  lines.push("  themes: _themes,");
  lines.push(`  themeName: ${themeRef},`);
  lines.push("  motions: _motions,");
  lines.push("  http: _http,");
  lines.push("  indexedDb: _idb,");
  if (app.meta) lines.push(`  meta: ${JSON.stringify(appMetaJson(app.meta))},`);
  if (app.analytics) lines.push(`  analytics: ${JSON.stringify(appAnalyticsJson(app.analytics))},`);
  if (opts.exportApp && importsUsedParts(opts)) lines.push("  runtime: _runtime,");
  lines.push("};");

  if (opts.icons && ctx.usedIcons.size > 0) {
    const entries: string[] = [];
    for (const name of [...ctx.usedIcons].sort()) {
      const path = opts.icons[name];
      if (typeof path === "string") {
        entries.push(`  ${JSON.stringify(name)}: ${JSON.stringify(path)},`);
      }
    }
    if (entries.length > 0) {
      lines.push("App.icons = {");
      for (const e of entries) lines.push(e);
      lines.push("};");
    }
  }

  // Before the tests, which may read `route` where the app does not.
  const router = usesRouter(app, ctx);

  if (opts.includeTests) {
    if (tests.length > 0) {
      lines.push("const _tilesById = {");
      for (const tile of tiles) {
        lines.push(
          `  ${JSON.stringify(tile.name)}: (${jsBinding("$1")}) => ${genTile(tile, ctx)},`,
        );
      }
      lines.push("};");
      lines.push("App._tilesById = _tilesById;");
    }
    lines.push("App._tests = [");
    for (const t of tests) lines.push(genTest(t, ctx, opts));
    lines.push("];");
    // Static coverage for `kumiki test --coverage`.
    lines.push(`App._coverage = ${coverageJs(tests, ctx, app.http)};`);
  }

  if (isOnePage(app, ctx)) lines.push("App.routes[0].everyPath = true;");
  else if (!app.routes.some((r) => r.path === "/404")) {
    lines.push(`App.routes.push(${builtInNotFoundJs(app.routes, ctx)});`);
  }

  // A step may name another, which the set then hands on as well.
  const foldSteps: string[] = [];
  for (const fn of ctx.foldSteps) foldSteps.push(foldStepOfFn(fn, ctx));

  lines.splice(
    refinementsAt,
    0,
    ...foldSteps,
    ...ctx.refinements.decls,
    ...ctx.decoders.decls,
    ...(scripted?.decls ?? []),
    ...ctx.encoders.decls,
  );
  lines.push("  return App;");
  lines.push("}"); // end createApp
  lines.push("");
  lines.push("const App = createApp();");
  lines.push("globalThis.__kumikiApp = App;");

  lines.push("");

  // After the refinements splice above, which sits at a larger index.
  lines.splice(
    readersAt,
    0,
    handlerMemoPreamble(ctx),
    ...bindReaderDecls(ctx.usedReaders),
    ...ctx.showShapes.decls,
  );

  const usage = analyzeRuntimeUsage(app, ctx, {
    themed: themes.length > 0 || app.theme !== undefined,
    testkit: !!opts.includeTests && tests.length > 0,
    router,
    hostMounts: opts.exportApp === true,
  });

  const header = emitImportHeader(usage, opts);
  const hasProviders = opts.providersModule !== undefined && !opts.exportApp;
  if (hasProviders) {
    header.unshift(`import _providers from ${JSON.stringify(opts.providersModule)};`);
  }
  const providers = hasProviders
    ? "{ ..._providers, ...globalThis.__kumikiProviders }"
    : "globalThis.__kumikiProviders";

  if (opts.exportApp) {
    if (importsUsedParts(opts)) {
      header.push(`const _runtime = { mountCore, ${mountParts(usage).join(", ")} };`, "");
    }
    lines.push("export default App;");
    lines.push("export { createApp };");
    if (opts.runtimeModulesDir) lines.push(emitEmbedExport(opts.runtimeModulesDir));
  } else if (importsUsedParts(opts)) {
    const mountOpts = [
      ...mountParts(usage),
      `providers: ${providers}`,
      "...globalThis.__kumikiMount",
    ];
    lines.push(`mountCore(App, document.getElementById("root"), { ${mountOpts.join(", ")} });`);
  } else {
    lines.push(
      `mount(App, document.getElementById("root"), { providers: ${providers}, ...globalThis.__kumikiMount });`,
    );
  }

  return {
    js: [...header, ...lines].join("\n"),
    runtimeModules: [
      ...usage.modules,
      ...(opts.exportApp && opts.runtimeModulesDir ? [EMBED_MODULE] : []),
    ],
    usedIcons: [...ctx.usedIcons].sort(),
  };
}

export {
  FIELD_ACCESS_SHORTCUTS,
  fragmentCall,
  KNOWN_MEMBERS,
  KNOWN_METHODS,
} from "./codegen/expr.ts";
export { RUNTIME_HELPERS } from "./codegen/runtime-helpers.ts";
