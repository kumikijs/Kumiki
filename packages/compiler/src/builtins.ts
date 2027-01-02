import type { Expr, TileArg, TileExpr, TileProp } from "./ast.ts";
import { isTileExpr } from "./ast.ts";

/**
 * The input elements, on which the common props of docs/spec/forms/controls.md are typed
 * (`builtin-props.ts`).
 * `BUILTIN_TILES` and `TILE_FAMILY` read them from here, so a new input tile cannot leave one out.
 */
export const INPUT_ELEMENTS = [
  "button",
  "input",
  "textarea",
  "check",
  "radio",
  "select",
  "slider",
  "switch",
  "editable",
] as const;

export const BUILTIN_TILES = new Set<string>([
  // Structural
  "page",
  "region",
  "row",
  "column",
  "stack",
  "overlay",
  "grid",
  "box",
  "card",
  "panel",
  "divider",
  "scroll",
  // Text
  "text",
  "heading",
  "link",
  "code",
  "markdown",
  // Media
  "image",
  "icon",
  "video",
  // Input
  ...INPUT_ELEMENTS,
  // Forms
  "form",
  "label",
  "fieldset",
  "error",
  // Lists / Tables
  "list",
  "list-item",
  "table",
  "table-head",
  "table-body",
  "table-row",
  "table-cell",
  // Overlays
  "modal",
  "drawer",
  "tooltip",
  "popover",
  "toast",
  "details",
  // Feedback
  "spinner",
  "progress",
  "skeleton",
  // Control
  "route-outlet",
]);

/**
 * The builtins codegen renders a positional tile argument of, as a child. Every builtin is one of
 * three kinds by what it does with a positional argument: a container (here); a value builtin that
 * reads it as its content (`VALUE_BUILTIN_CONTENT`); or one that renders none, which is either
 * listed in `SHOWN_IN_PLACE_OF_POSITIONAL` or a value builtin that reads its content from a named
 * argument (`image` / `icon`, also from `VALUE_BUILTIN_CONTENT`).
 */
export const CHILD_RENDERING_BUILTINS: ReadonlySet<string> = new Set([
  "page",
  "region",
  "row",
  "column",
  "stack",
  "overlay",
  "grid",
  "box",
  "card",
  "panel",
  "scroll",
  "form",
  "fieldset",
  "list",
  "list-item",
  "table",
  "table-head",
  "table-body",
  "table-row",
  "table-cell",
  "modal",
  "drawer",
  "tooltip",
  "popover",
  "details",
]);

// Codegen lowers a builtin's positional arguments into its children exactly when this holds, so
// what the checker accepts there as a child is what renders.
export function positionalIsTile(name: string): boolean {
  return CHILD_RENDERING_BUILTINS.has(name);
}

// A tile's name at a child position is that tile, whatever else shares the name, and so is its
// call, which the parser reads as an expression unless the name is capitalised or a builtin tile's,
// whose call is the builtin's: both are the call of the tile with what is written. The checker, the reference graph, the expansion edges and
// codegen read it through here so they agree.
export function tileNamedAt<D>(
  callee: string,
  arg: TileArg,
  tileNamed: (name: string) => D | undefined,
): { readonly call: TileExpr & { kind: "TileCall" }; readonly def: D } | undefined {
  const v = arg.value;
  if (arg.name !== undefined || !positionalIsTile(callee)) return undefined;
  if (isTileExpr(v)) return undefined;
  const call = callsWritten.get(v) ?? asTileCall(v);
  if (call) callsWritten.set(v, call);
  const def = call && tileNamed(call.name);
  return call && def !== undefined ? { call, def } : undefined;
}

/** One call to one expression, so that what is said of the call holds wherever it is read again. */
const callsWritten = new WeakMap<Expr, TileExpr & { kind: "TileCall" }>();

function asTileCall(v: Expr): (TileExpr & { kind: "TileCall" }) | undefined {
  const call = (name: string, args: readonly Expr[]): TileExpr & { kind: "TileCall" } => ({
    kind: "TileCall",
    name,
    args: args.map((value) => ({ kind: "TileArg", value })),
    props: [],
    pos: v.pos,
  });
  if (v.kind === "Ref") return call(v.name, []);
  if (v.kind === "Call") return call(v.callee, v.args);
  return undefined;
}

// The parser reads a positional argument as a tile, and a capitalised handler as a tile call, on
// every builtin that does not read that argument as its value content: a container renders it, and
// the checker refuses it whole on the rest (E0129), so it has to parse whatever tile it holds.
export function parsesPositionalAsTile(name: string): boolean {
  return positionalIsTile(name) || shownInPlaceOfPositional(name) !== undefined;
}

// The named arguments that render in place of a positional argument, on each builtin that renders
// none.
const SHOWN_IN_PLACE_OF_POSITIONAL = {
  divider: [],
  video: ["src"],
  button: ["text"],
  input: ["bind", "value", "placeholder"],
  textarea: ["bind", "value", "placeholder"],
  check: ["label", "bind", "value"],
  radio: ["label", "bind", "selected"],
  select: ["options", "bind", "value", "placeholder"],
  slider: ["bind", "value"],
  switch: ["bind", "value"],
  error: ["field"],
  toast: ["text"],
  spinner: [],
  progress: ["value", "max"],
  skeleton: [],
  "route-outlet": [],
} as const satisfies Record<string, readonly string[]>;

export function shownInPlaceOfPositional(name: string): readonly string[] | undefined {
  const content = contentReading(name);
  if (content) return content.positional ? undefined : content.named ? [content.named] : [];
  return Object.hasOwn(SHOWN_IN_PLACE_OF_POSITIONAL, name)
    ? SHOWN_IN_PLACE_OF_POSITIONAL[name as keyof typeof SHOWN_IN_PLACE_OF_POSITIONAL]
    : undefined;
}

export type TileFamily =
  | "layout"
  | "text"
  | "input"
  | "collection"
  | "overlay"
  | "media"
  | "status";

export const PER_TILE_FAMILIES: readonly TileFamily[] = ["text", "input"];

export function isPerTileFamily(family: TileFamily | undefined): family is TileFamily {
  return family !== undefined && PER_TILE_FAMILIES.includes(family);
}

const importsShared = (tile: string): [string, readonly string[]] => [
  `tiles-input-${tile}`,
  ["tiles-input-shared"],
];

/**
 * The runtime modules a module imports besides `core` and `stdlib`, which every build has. A build
 * copies modules by name, so one missing here would ship as a dangling import.
 */
export const RUNTIME_MODULE_IMPORTS: Readonly<Record<string, readonly string[]>> = {
  testkit: ["effects"],
  router: ["tile-lookup", "url-template"],
  "keep-focus": ["tile-lookup"],
  breakpoints: ["style-rules"],
  "state-styles": ["style-rules"],
  "held-answers": ["effects-decode"],
  "effects-storage": ["effects-decode"],
  "effects-indexed": ["effects-decode"],
  "storage-watch": ["effects-storage"],
  "effects-http": ["effects", "effects-decode", "request-url"],
  "http-stream": ["effects-http", "effects-decode"],
  sockets: ["effects-decode", "request-url"],
  "request-url": ["url-template"],
  "http-renewal": ["effects"],
  "effects-confirm": ["surfaces"],
  "effects-toast": ["announcer"],
  "tiles-overlay": ["surfaces"],
  "tiles-text-link": ["router"],
  "tiles-text-markdown": ["router", "tiles-text-link"],
  "served-controls": ["tiles-input-shared"],
  fields: ["tiles-input-shared"],
  ...Object.fromEntries(
    [
      "button",
      "check",
      "editable",
      "form",
      "input",
      "radio",
      "select",
      "slider",
      "switch",
      "textarea",
    ].map(importsShared),
  ),
};

/** `modules`, and after them every module they import that is not among them. */
export function withImportedModules(modules: readonly string[]): string[] {
  const all = new Set(modules);
  for (const name of all) for (const needed of RUNTIME_MODULE_IMPORTS[name] ?? []) all.add(needed);
  return [...all];
}

/** The parts of `mountCore` an app can do without: the export each is handed over as, and its module. */
export const CORE_PARTS = {
  startEffects: "effects",
  createNavigation: "router",
  keepFocus: "keep-focus",
  startAutoFocus: "auto-focus",
  motion: "motion",
  breakpointStyles: "breakpoints",
  applyStateStyles: "state-styles",
  styleElements: "style-elements",
  listenPageEvents: "page-events",
  trackTileEvents: "tile-events",
  routeEvents: "route-events",
  keepEntries: "served-controls",
  startFields: "fields",
  takesKey: "keys",
  theming: "core",
  pageHead: "core",
  reportRejectedBatch: "core",
  reconcileKeyed: "core",
} as const;

export type CorePart = keyof typeof CORE_PARTS;

/** Each built-in handler a generated invoke calls, in the order they are imported, and its module. */
export const HANDLER_MODULES = {
  storageRead: "effects-storage",
  storageWrite: "effects-storage",
  storageClear: "effects-storage",
  sessionRead: "effects-storage",
  sessionWrite: "effects-storage",
  sessionClear: "effects-storage",
  storageWatch: "storage-watch",
  indexedRead: "effects-indexed",
  indexedWrite: "effects-indexed",
  indexedDelete: "effects-indexed",
  clipboardWrite: "effects-device",
  geoRead: "effects-device",
  fileSave: "effects-device",
  httpFetch: "effects-http",
  httpStream: "http-stream",
  socketConnect: "sockets",
  socketSend: "sockets",
} as const;

export type Handler = keyof typeof HANDLER_MODULES;

export function tileModule(kind: string): string | undefined {
  const family = TILE_FAMILY[kind];
  if (!family) return undefined;
  return PER_TILE_FAMILIES.includes(family) ? `tiles-${family}-${kind}` : `tiles-${family}`;
}

export const TILE_FAMILY: Record<string, TileFamily> = {
  // tiles-layout
  page: "layout",
  region: "layout",
  row: "layout",
  column: "layout",
  stack: "layout",
  grid: "layout",
  box: "layout",
  card: "layout",
  panel: "layout",
  divider: "layout",
  scroll: "layout",
  "route-outlet": "layout",
  // tiles-text
  text: "text",
  heading: "text",
  link: "text",
  code: "text",
  markdown: "text",
  label: "text",
  icon: "text",
  // tiles-input
  ...Object.fromEntries(INPUT_ELEMENTS.map((tile) => [tile, "input"] as const)),
  form: "input",
  fieldset: "input",
  // tiles-collection
  list: "collection",
  "list-item": "collection",
  table: "collection",
  "table-head": "collection",
  "table-body": "collection",
  "table-row": "collection",
  "table-cell": "collection",
  // tiles-overlay
  overlay: "overlay",
  modal: "overlay",
  drawer: "overlay",
  tooltip: "overlay",
  popover: "overlay",
  details: "overlay",
  // tiles-media
  image: "media",
  video: "media",
  // tiles-status
  toast: "status",
  spinner: "status",
  progress: "status",
  skeleton: "status",
  error: "status",
};

/** One row of `VALUE_BUILTIN_CONTENT`: where a value builtin reads its content. */
export type ContentReading = { readonly positional: boolean; readonly named?: string };

export const VALUE_BUILTIN_CONTENT = {
  text: { positional: true },
  heading: { positional: true },
  markdown: { positional: true },
  code: { positional: true },
  label: { positional: true, named: "text" },
  link: { positional: true, named: "text" },
  editable: { positional: true, named: "text" },
  image: { positional: false, named: "src" },
  icon: { positional: false, named: "name" },
} as const satisfies Record<string, ContentReading>;

/** How `name` reads its content, or `undefined` when it is not a value builtin. */
export function contentReading(name: string): ContentReading | undefined {
  return Object.hasOwn(VALUE_BUILTIN_CONTENT, name)
    ? VALUE_BUILTIN_CONTENT[name as keyof typeof VALUE_BUILTIN_CONTENT]
    : undefined;
}

export const VALUE_ARG_BUILTINS: ReadonlySet<string> = new Set(Object.keys(VALUE_BUILTIN_CONTENT));

/** The builtins that read their content from a positional argument, or from `text=` with none. */
export const TEXT_ARG_BUILTINS: ReadonlySet<string> = new Set(
  [...VALUE_ARG_BUILTINS].filter((name) => {
    const reading = contentReading(name);
    return reading?.positional && reading.named === "text";
  }),
);

/**
 * Where `t` writes the content it renders: its positional argument where it reads one, else its
 * named content argument, which is one argument with the `{…}` entry of its name, the entry read
 * when a call writes both, as for every prop.
 */
export function contentArg(t: TileExpr & { kind: "TileCall" }): TileArg | TileProp | undefined {
  const reading = contentReading(t.name);
  if (!reading) return undefined;
  const positional = reading.positional ? t.args.find((a) => a.name === undefined) : undefined;
  if (positional || !reading.named) return positional;
  const named = reading.named;
  return t.props.find((p) => p.name === named) ?? t.args.find((a) => a.name === named);
}
