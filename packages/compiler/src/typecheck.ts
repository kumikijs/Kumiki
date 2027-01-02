import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import {
  type AppDef,
  type Def,
  type FnDef,
  isTileExpr,
  type Program,
  type TileDef,
  type TypeDef,
} from "./ast.ts";
import type { RegisteredCapabilities } from "./capabilities.ts";
import {
  aliasTarget,
  type Expansion,
  expansionDepths,
  findCycles,
  forwardedParams,
  type GraphEdge,
  nodesOnCycles,
  type PlacedEdge,
  type TileExpansion,
  tileExpansion,
  treeExpansion,
} from "./def-graph.ts";
import { keyedByPlace, playsWithoutKey } from "./loop-places.ts";
import { MAX_NESTING_DEPTH } from "./parser.ts";
import { placeOf } from "./program-files.ts";
import { buildDefIndex, type DefIndex, referencesIn } from "./references.ts";
import { isReservedTypeName, STDLIB_TYPES } from "./stdlib-types.ts";
import { constructorTags, qualifierCandidates, unionsByTag } from "./symbols.ts";
import { checkApp } from "./typecheck/app.ts";
import { checkEffectCapability, knownCapabilities } from "./typecheck/capabilities.ts";
import { checkAnswers, inCheckOrder } from "./typecheck/confirm-answers.ts";
import type { KumikiError, SymbolTable } from "./typecheck/context.ts";
import { checkEffect } from "./typecheck/effect.ts";
import { checkFieldDefaults } from "./typecheck/field-default.ts";
import { checkFn } from "./typecheck/fn.ts";
import { checkUndeclaredIntLiterals } from "./typecheck/int-literal.ts";
import { checkMotion } from "./typecheck/motion.ts";
import { reducerCallers } from "./typecheck/payload-binds.ts";
import { checkReducer, elReads } from "./typecheck/reducer.ts";
import { routeChainResolver } from "./typecheck/route-chain.ts";
import { unreadServedInputs } from "./typecheck/served-input.ts";
import { checkSlot } from "./typecheck/slot.ts";
import { checkTest } from "./typecheck/test.ts";
import {
  checkSwitchedThemes,
  checkTheme,
  checkThemeBases,
  shownThemes,
  widthKeys,
} from "./typecheck/theme.ts";
import { checkTile } from "./typecheck/tile.ts";
import {
  collectPrefetchTargets,
  propsFromCallSites,
  tabStops,
  tileKinds,
  writtenTexts,
} from "./typecheck/tile-collect.ts";
import { tileElements } from "./typecheck/tile-elements.ts";
import { checkTypeDef, reservedTypeName } from "./typecheck/types.ts";
import { unguardedReads } from "./typecheck/unguarded-get.ts";
import { unhandledReads } from "./typecheck/unhandled-read.ts";
import { checkUnionTag } from "./typecheck/union-tag.ts";
import { syntaxError, withoutUnread } from "./typecheck/unread.ts";
import { describeDuplicate, findDuplicateDefinitions, findWrittenNames } from "./uniqueness.ts";

export {
  type JsonDiagnostic,
  type KumikiError,
  type Severity,
  severityOf,
  toJsonDiagnostic,
} from "./typecheck/context.ts";

import { withBases } from "./theme-base.ts";

export { ROUTE_SLOT_FIELDS } from "./typecheck/slot.ts";

export const A11Y_CODES = new Set(["E0701", "E0702", "E0703", "E0705", "E0706"]);

const STRICT_ICONS_CODES = new Set(["E0704"]);

const STRICT_SELECTOR_ID_CODES = new Set(["E0212"]);

export type CheckOptions = {
  strictA11y?: boolean;
  strictIcons?: boolean;
  strictSelectorId?: boolean;
  iconNames?: Iterable<string>;
  /** Why the built-in icon set could not be read: a program that names one is warned with it. */
  iconSetMissing?: string;
  capabilities?: RegisteredCapabilities;
  requireApp?: boolean;
  /** Also reports what only follows from another diagnostic, with `followsFrom` set. */
  followOns?: boolean;
};

/** What is wrong with `program`, its syntax errors first. */
export function check(program: Program, opts: CheckOptions = {}): KumikiError[] {
  const syntax = (program.unread?.errors ?? []).map(syntaxError);
  return [...syntax, ...withoutUnread(checkRead(program, opts), program)];
}

/** What is wrong in the definitions of `program` that parse. */
function checkRead(program: Program, opts: CheckOptions): KumikiError[] {
  const iconDomain = new Set<string>(opts.iconNames ?? []);
  for (const def of program.defs) {
    if (def.kind !== "ThemeDef") continue;
    const icons = def.body.icons;
    if (icons && typeof icons === "object" && !Array.isArray(icons)) {
      for (const key of Object.keys(icons)) iconDomain.add(key);
    }
  }
  const errors = checkAll(program, opts.capabilities ?? [], iconDomain);
  const undrawn = errors.find((e) => e.code === "E0704");
  if (opts.iconSetMissing !== undefined && undrawn !== undefined) {
    errors.push({
      code: "W0228",
      severity: "warning",
      kind: "icon-set-missing",
      message: `the built-in icons could not be read, so this icon, and every other that no theme.icons names, is drawn as its name in brackets: ${opts.iconSetMissing}`,
      pos: undrawn.pos,
    });
  }
  const [first, ...extras] = program.defs.filter((d): d is AppDef => d.kind === "AppDef");
  if (first === undefined && opts.requireApp !== false) {
    errors.push({
      code: "E0003",
      kind: "missing-app",
      message: "Program has no app definition",
      pos: { line: 1, col: 1 },
    });
  }
  for (const extra of extras) {
    const at = first === undefined ? "" : `, the first at ${placeOf(first.pos)}`;
    errors.push({
      code: "E0004",
      kind: "duplicate-app",
      message: `Program declares more than one app definition ("${extra.name}")${at}`,
      pos: extra.pos,
    });
  }
  return errors.filter((e) => {
    if (A11Y_CODES.has(e.code) && !opts.strictA11y) return false;
    if (STRICT_ICONS_CODES.has(e.code) && !opts.strictIcons) return false;
    if (STRICT_SELECTOR_ID_CODES.has(e.code) && !opts.strictSelectorId) return false;
    if (e.followsFrom !== undefined && !opts.followOns) return false;
    return true;
  });
}

/** What the names of `program` stand for, and the reports of gathering them. */
export function symbolsOf(
  program: Program,
  iconDomain: Set<string> = new Set(),
  registeredCaps: RegisteredCapabilities = [],
): { sym: SymbolTable; errors: KumikiError[]; index: DefIndex } {
  const errors: KumikiError[] = [];
  // Registered before anything reads them: the kinds below are worked out once per tile and kept.
  const tiles: ReadonlyMap<string, TileDef> = new Map(
    program.defs.flatMap((d) => (d.kind === "TileDef" ? [[d.name, d] as const] : [])),
  );
  const index = buildDefIndex(program);
  const fromCallSites = propsFromCallSites(tiles);
  const stops = tabStops(tiles, fromCallSites);
  const kinds = tileKinds(tiles, stops);
  const themes = withBases(program.defs.filter((d) => d.kind === "ThemeDef"));
  const sym: SymbolTable = {
    types: new Map(STDLIB_TYPES.map((t) => [t.name, t])),
    slots: new Map(),
    reducers: new Map(),
    tiles,
    fns: new Map(),
    effects: new Map(),
    timerNames: new Set(),
    prefetchTargets: new Set(),
    reducerCallers: reducerCallers(program, index),
    asked: new Map(),
    typedReads: new Set(),
    unwraps: new Map(),
    motions: new Set(),
    themes: new Set(),
    shownThemes: shownThemes(
      themes,
      program.defs.find((d) => d.kind === "AppDef"),
    ),
    widths: widthKeys(themes),
    iconDomain,
    elementIds: writtenTexts(tiles.values(), "id").literals,
    labelTargets: writtenTexts(tiles.values(), "for"),
    propsFromCallSites: fromCallSites,
    tabStops: stops,
    elReads: elReads(program),
    constructorTags: new Set(constructorTags(program)),
    capabilities: knownCapabilities(registeredCaps),
    matches: new WeakMap(),
    definedNames: new Set(program.defs.flatMap((d) => ("name" in d ? [d.name] : []))),
    qualifiers: new Set(qualifierCandidates(program)),
    judgedVariants: new WeakSet(),
    tagsInUntaggedTypes: new WeakMap(),
    undefinedCallArgs: new WeakSet(),
    variantReports: new Map(),
    appliedIntArgs: new WeakSet(),
    fnResults: new Map(),
    declaredFolds: new Map(),
    fnLoops: new Set(),
    unionsByTag: unionsByTag([...program.defs, ...STDLIB_TYPES]),
    numberLiterals: { met: new Set(), judged: new Set() },
    tileKinds: kinds,
    elements: tileElements(
      tiles,
      kinds,
      stops,
      program.defs.filter((d): d is AppDef => d.kind === "AppDef").at(-1),
    ),
    callScopes: new WeakMap(),
    playsWithoutKey: playsWithoutKey((name) => tiles.get(name)),
    judgedMapLiterals: new WeakSet(),
    decoderKeyedLiterals: new Map(),
    judgedJoins: new WeakSet(),
    apart: new WeakSet(),
    readApart: new WeakSet(),
    joinReports: new Map(),
  };

  for (const def of program.defs) {
    switch (def.kind) {
      case "TypeDef":
        if (!isReservedTypeName(def.name)) sym.types.set(def.name, def);
        break;
      case "SlotDef":
        sym.slots.set(def.name, def);
        break;
      case "ReducerDef":
        sym.reducers.set(def.name, def);
        if (def.on.kind === "TimerEvent" && def.on.name !== undefined) {
          if (sym.timerNames.has(def.on.name)) {
            errors.push({
              code: "E0002",
              kind: "duplicate-timer-name",
              message: `Timer name "${def.on.name}" is declared more than once`,
              pos: def.on.pos,
            });
          } else {
            sym.timerNames.add(def.on.name);
          }
        }
        break;
      case "FnDef":
        sym.fns.set(def.name, def);
        break;
      case "EffectDef":
        sym.effects.set(def.name, def);
        break;
      case "MotionDef":
        sym.motions.add(def.name);
        break;
      case "ThemeDef":
        sym.themes.add(def.name);
        break;
      case "AppDef":
        sym.app = def;
        break;
    }
  }

  for (const def of program.defs) {
    if (def.kind === "TileDef") collectPrefetchTargets(def.body, sym.prefetchTargets);
  }

  return { sym, errors, index };
}

function checkAll(
  program: Program,
  registeredCaps: RegisteredCapabilities,
  iconDomain: Set<string>,
): KumikiError[] {
  const { sym, errors, index } = symbolsOf(program, iconDomain, registeredCaps);
  sym.fnLoops = nodesOnCycles(sym.fns.keys(), fnEdges(sym, index));
  const routeChain = routeChainResolver(sym);
  const checkDef = (def: Def, errors: KumikiError[]): void => {
    if (def.kind === "TypeDef") {
      const reserved = reservedTypeName(def);
      if (reserved) errors.push(reserved);
      checkTypeDef(def, sym, errors);
      checkUnionTag(def, sym, errors);
      checkFieldDefaults(def, sym, errors, index, routeChain);
    }
    if (def.kind === "SlotDef") checkSlot(def, sym, errors, index, routeChain);
    if (def.kind === "TileDef") checkTile(def, sym, errors);
    if (def.kind === "ReducerDef") checkReducer(def, sym, errors);
    if (def.kind === "FnDef") checkFn(def, sym, errors);
    if (def.kind === "EffectDef") {
      checkEffect(def, sym, errors);
      checkEffectCapability(def, sym, registeredCaps, errors);
    }
    if (def.kind === "AppDef") checkApp(def, sym, errors, registeredCaps, routeChain);
    if (def.kind === "MotionDef") checkMotion(def, errors);
    if (def.kind === "ThemeDef") checkTheme(def, errors);
    if (def.kind === "TestDef") checkTest(def, sym, errors);
  };
  // Each is reported in the order the program is written, whatever order they are checked in.
  const found = new Map<Def, KumikiError[]>();
  for (const def of inCheckOrder(program.defs, index, sym)) {
    const own: KumikiError[] = [];
    checkDef(def, own);
    found.set(def, own);
  }
  checkAnswers(program, sym, found);
  for (const def of program.defs) errors.push(...(found.get(def) ?? []));
  errors.push(...unhandledReads(program, sym));
  errors.push(...unguardedReads(program, sym, index));
  errors.push(...unreadServedInputs(sym));
  checkUndeclaredIntLiterals(sym, errors);
  checkCycles(program, sym, index, errors);
  const themes = program.defs.filter((d) => d.kind === "ThemeDef");
  const unbased = errors.length;
  checkThemeBases(themes, errors);
  if (errors.length === unbased) checkSwitchedThemes(program, sym.app, errors);
  checkWrittenNames(program, errors);

  return errors
    .filter((d) => {
      const variant = sym.variantReports.get(d);
      if (variant !== undefined && sym.judgedVariants.has(variant)) return false;
      if (variant !== undefined && d.code === "E0213" && sym.undefinedCallArgs.has(variant)) {
        return false;
      }
      const join = sym.joinReports.get(d);
      if (join !== undefined && sym.judgedJoins.has(join)) return false;
      const literal = sym.decoderKeyedLiterals.get(d);
      return literal === undefined || !sym.judgedMapLiterals.has(literal);
    })
    .map((d) => {
      const variant = sym.variantReports.get(d);
      const untaggedType = variant && sym.tagsInUntaggedTypes.get(variant);
      return untaggedType === undefined ? d : { ...d, untaggedType };
    });
}

/**
 * A definition declared twice (`E0007`), a name written twice (`E0008`), and a record field
 * written under the name the runtime marks a variant with (`E0240`).
 */
function checkWrittenNames(program: Program, errors: KumikiError[]): void {
  for (const d of findDuplicateDefinitions(program)) {
    errors.push({
      code: "E0007",
      kind: "duplicate-definition",
      message: `${d.layer} "${d.name}" is declared more than once, first at ${placeOf(d.first)}; only one of the two declarations takes effect`,
      pos: d.pos,
    });
  }
  const written = findWrittenNames(program);
  for (const d of written.duplicates) errors.push({ code: "E0008", ...describeDuplicate(d) });
  for (const pos of written.tagFields) {
    errors.push({
      code: "E0240",
      kind: "reserved-field-name",
      message: `Record field "${VARIANT_TAG_FIELD}" is reserved: the runtime marks a variant with a field of that name, so a record that has one is read as a variant. Name the field something else — "tag"`,
      pos,
    });
  }
}

/** The calls a `fn`'s body makes to other `fn`s: the edges E0006 walks. */
function fnEdges(sym: SymbolTable, index: DefIndex): (name: string) => readonly GraphEdge[] {
  return (name) => {
    const def = sym.fns.get(name);
    if (!def) return [];
    return referencesIn(def, index)
      .filter((r) => r.layer === "fn")
      .map((r) => ({ to: r.name, pos: r.pos ?? def.pos }));
  };
}

function checkCycles(
  program: Program,
  sym: SymbolTable,
  index: DefIndex,
  errors: KumikiError[],
): void {
  const tiles = program.defs.filter((d): d is TileDef => d.kind === "TileDef");
  const places = keyedByPlace((name) => sym.tiles.get(name));
  const tileGraph = new Map<string, TileExpansion>();
  for (const [name, def] of sym.tiles) {
    const { depth, edges } = tileExpansion(def, places);
    tileGraph.set(name, { depth, edges: edges.filter((e) => sym.tiles.has(e.to)) });
  }
  const tileEdges = (name: string): readonly PlacedEdge[] => tileGraph.get(name)?.edges ?? [];
  for (const cycle of findCycles(
    tiles.map((t) => t.name),
    tileEdges,
  )) {
    errors.push({
      code: "E0005",
      kind: "tile-cycle",
      message: `Tile "${cycle.path[0]}" expands into itself (${cycle.path.join(" → ")})`,
      pos: cycle.pos,
    });
  }
  const expectedTrees = program.defs.flatMap((d) =>
    d.kind === "TestDef" && d.testKind === "tile-test" && d.expect && isTileExpr(d.expect)
      ? [{ test: d.name, ...treeExpansion(d.expect, d.expectDepth ?? 0, places) }]
      : [],
  );
  checkTileDepth(tileGraph, expectedTrees, errors);

  const fns = program.defs.filter((d): d is FnDef => d.kind === "FnDef");
  for (const cycle of findCycles(
    fns.map((f) => f.name),
    fnEdges(sym, index),
  )) {
    errors.push({
      code: "E0006",
      kind: "fn-cycle",
      message: `fn "${cycle.path[0]}" calls itself (${cycle.path.join(" → ")})`,
      pos: cycle.pos,
    });
  }

  const types = program.defs.filter((d): d is TypeDef => d.kind === "TypeDef");
  const typeOf = (name: string): TypeDef | undefined => sym.types.get(name);
  const forwarded = forwardedParams(typeOf, "through");
  const typeEdges = (name: string): readonly GraphEdge[] => {
    const def = typeOf(name);
    if (!def) return [];
    const target = aliasTarget(def, typeOf, forwarded);
    return target && sym.types.has(target.to) ? [target] : [];
  };
  for (const cycle of findCycles(
    types.map((t) => t.name),
    typeEdges,
  )) {
    errors.push({
      code: "E0009",
      kind: "type-cycle",
      message: `type "${cycle.path[0]}" resolves to itself (${cycle.path.join(" → ")})`,
      pos: cycle.pos,
    });
  }
}

/** A tile-test's expected tree, which code generation builds by inlining tiles as it does a tile's. */
type ExpectedTree = TileExpansion & { readonly test: string };

// A tree with nothing inlined on its deepest path is one definition, which the parser holds to
// the bound with room for its boundary, so a report always has a call to point at.
function checkTileDepth(
  tileGraph: ReadonlyMap<string, TileExpansion>,
  expectedTrees: readonly ExpectedTree[],
  errors: KumikiError[],
): void {
  const known = (edges: readonly PlacedEdge[]) => edges.filter((e) => tileGraph.has(e.to));
  const edgesOf = (name: string): readonly PlacedEdge[] => tileGraph.get(name)?.edges ?? [];
  const ownDepth = (name: string): number => tileGraph.get(name)?.depth ?? 0;
  const depths = expansionDepths(tileGraph.keys(), edgesOf, ownDepth);
  const inside = new Set<string>();
  for (const name of depths.keys()) for (const e of edgesOf(name)) inside.add(e.to);
  const over = (name: string): boolean => (depths.get(name)?.depth ?? 0) > MAX_NESTING_DEPTH;

  // Fixing the one report for a tree nothing measured expands into fixes every tree inside it.
  for (const name of tileGraph.keys()) {
    const root = depths.get(name);
    if (!root || root.depth <= MAX_NESTING_DEPTH || inside.has(name)) continue;
    const where = whereDepthGoesOver(root.via, name, depths, ownDepth);
    errors.push({
      code: "E0237",
      kind: "tile-depth",
      message: `Tile "${name}" nests ${root.depth} levels deep once the tiles in it are inlined, past the limit of ${MAX_NESTING_DEPTH}; it goes over where ${where.from} expands into "${where.edge.to}"`,
      pos: where.edge.pos,
    });
  }

  // A tile the tree expands into that is over on its own is reported as a tile.
  for (const tree of expectedTrees) {
    const edges = known(tree.edges);
    if (edges.some((e) => !depths.has(e.to) || over(e.to))) continue;
    const root = deepest(tree.depth, edges, depths);
    if (root.depth <= MAX_NESTING_DEPTH) continue;
    const where = whereDepthGoesOver(root.via, null, depths, ownDepth);
    errors.push({
      code: "E0237",
      kind: "tile-depth",
      message: `The expected tree of tile-test "${tree.test}" nests ${root.depth} levels deep once the tiles in it are inlined, past the limit of ${MAX_NESTING_DEPTH}; it goes over where ${where.from} expands into "${where.edge.to}"`,
      pos: where.edge.pos,
    });
  }
}

function deepest(
  own: number,
  edges: readonly PlacedEdge[],
  depths: ReadonlyMap<string, Expansion>,
): Expansion {
  let best: Expansion = { depth: own, via: null };
  for (const edge of edges) {
    const depth = edge.level + (depths.get(edge.to)?.depth ?? 0);
    if (depth > best.depth) best = { depth, via: edge };
  }
  return best;
}

/**
 * Down the deepest path from `first`, the first edge whose target's own body reaches past the
 * bound. `root` is the tile the path starts in, or `null` for a tile-test's expected tree.
 */
function whereDepthGoesOver(
  first: PlacedEdge | null,
  root: string | null,
  depths: ReadonlyMap<string, Expansion>,
  ownDepth: (name: string) => number,
): { readonly from: string; readonly edge: PlacedEdge } {
  const label = (name: string | null) => (name === null ? "the expected tree" : `"${name}"`);
  let base = 0;
  let from = root;
  let last: { readonly from: string; readonly edge: PlacedEdge } | null = null;
  for (let edge = first; edge; edge = depths.get(edge.to)?.via ?? null) {
    last = { from: label(from), edge };
    const at = base + edge.level;
    if (at + ownDepth(edge.to) > MAX_NESTING_DEPTH) return last;
    base = at;
    from = edge.to;
  }
  if (last) return last;
  throw new Error(
    `E0237: ${label(root)} is over the nesting limit with nothing inlined on its deepest path, which the parser should have refused`,
  );
}
