import {
  type BindSegment,
  bindLabel,
  childrenOf,
  type Fields,
  type FieldsHost,
  getRenderingApp,
  getRenderingView,
  idOf,
  judgeShownField,
  pageState,
  type TileNode,
} from "./core.ts";
import { showWhatIsDrawn } from "./tiles/input/_shared.ts";

const EDITABLE = "[data-kumiki-tile='editable']";

/** The ARIA attributes `node` is written with, by their names without `aria-`. */
function ariaOf(node: TileNode): Record<string, unknown> {
  const written = node.props?.aria;
  if (written === null || typeof written !== "object") return {};
  return Object.fromEntries(
    Object.entries(written).map(([name, value]) => [name.replace(/^aria-/, ""), value]),
  );
}

/** Writes `value` in the ARIA attribute `name` of `node`. */
function setAria(node: TileNode, name: string, value: string): void {
  node.props = { ...node.props, aria: { ...ariaOf(node), [name]: value } };
}

/** A tile that speaks of a place in a slot: a control bound to it, or the `error` of it. */
type Placed = { node: TileNode; slot: string; path: readonly BindSegment[] };

/** What the tiles of one tree say of each other. */
type Tree = {
  /** The labels with a `for`, by the `id` they name. */
  labels: Map<string, TileNode[]>;
  /** The editables with an `id`, by it. */
  editables: Map<string, TileNode>;
  controls: Placed[];
  /** The `error` tiles, by the label of their place. */
  errors: Map<string, TileNode[]>;
};

/** Adds `value` to those that `map` has for `key`. */
function addTo<T>(map: Map<string, T[]>, key: string, value: T): void {
  const all = map.get(key);
  if (all) all.push(value);
  else map.set(key, [value]);
}

function readTree(root: TileNode): Tree {
  const tree: Tree = { labels: new Map(), editables: new Map(), controls: [], errors: new Map() };
  const read = (node: TileNode): void => {
    if (node.kind === "label" && typeof node.props?.for === "string") {
      addTo(tree.labels, node.props.for, node);
    }
    if (node.kind === "editable") {
      const id = String(idOf(node) ?? "");
      if (!tree.editables.has(id)) tree.editables.set(id, node);
    }
    if (node.kind === "error") addTo(tree.errors, bindLabel(node.field, node.path), node);
    const { bind, bindPath: path = [] } = node as { bind?: string; bindPath?: BindSegment[] };
    if (bind) tree.controls.push({ node, slot: bind, path });
    for (const child of childrenOf(node)) if (child) read(child);
  };
  read(root);
  return tree;
}

/** The `id` of `node`, which it is given one of the runtime's own for where it has none. */
function idGiven(node: TileNode, own: string): string {
  const id = idOf(node);
  if (id !== undefined && id !== "") return String(id);
  // A list of ids has spaces between them, and a selector has an id between quotes.
  const given = own.replace(/[\s"\\%]/g, encodeURIComponent);
  node.props = { ...node.props, id: given };
  return given;
}

/** The ids of `nodes`, which say `what` of the field `of`. */
const idsGiven = (nodes: readonly TileNode[], what: string, of: string): string[] =>
  nodes.map((node, i) => idGiven(node, `${what}-${i || ""}${of}`));

/** Names each `editable` by the labels whose `for` is its `id`. */
function nameEditables({ labels, editables }: Tree, ids: string): void {
  for (const [id, field] of editables) {
    const named = labels.get(id);
    const aria = ariaOf(field);
    // A browser takes the text of a `<label>` for the name of a form control alone, and as there,
    // a name the program writes goes before it.
    if (!named || aria.label || aria.labelledby) continue;
    setAria(field, "labelledby", idsGiven(named, `${ids}-label`, id).join(" "));
  }
}

/** Says on each control whether what it shows breaks the conditions of its place, and where why is. */
function describeControls({ controls, errors }: Tree, ids: string): void {
  const app = getRenderingApp();
  for (const { node, slot, path } of controls) {
    const place = bindLabel(slot, path);
    const aria = ariaOf(node);
    const told = errors.get(place);
    if (told) {
      const own = typeof aria.describedby === "string" ? aria.describedby.split(/\s+/) : [];
      const all = new Set([...own.filter(Boolean), ...idsGiven(told, `${ids}-error`, place)]);
      setAria(node, "describedby", [...all].join(" "));
    }
    if (!app || aria.invalid !== undefined) continue;
    if (!judgeShownField(app, slot, getRenderingView(), path).valid) {
      setAria(node, "invalid", "true");
    }
  }
}

/**
 * Writes in the tiles of `root` what ties those of one field together, in attributes that both a
 * mounted page and a served one draw. The ids it gives start with `ids`.
 */
export function relateFields(root: TileNode, ids = "kumiki"): void {
  const tree = readTree(root);
  nameEditables(tree, ids);
  describeControls(tree, ids);
}

/** The numbers of the views on the page, each in the ids of its own. */
const NUMBERS = /* @__PURE__ */ pageState("fieldViews", () => new Set<number>());

export function startFields({ view }: FieldsHost): Fields {
  let number = 0;
  while (NUMBERS.has(number)) number++;
  NUMBERS.add(number);
  const listening = new AbortController();
  const { signal } = listening;
  /** The controls their user has entered something in. */
  const entered = new WeakSet<EventTarget>();
  view.addEventListener("input", ({ target }) => target && entered.add(target), { signal });
  // As its user comes back to a page, a browser puts in its controls what those in their places
  // held as it was left. It has by now, and tells nobody.
  const pageShown = (): void => {
    for (const el of view.querySelectorAll<HTMLElement>("input, textarea, select")) {
      if (!entered.has(el)) showWhatIsDrawn(el);
    }
  };
  window.addEventListener("pageshow", pageShown, { once: true });
  view.addEventListener(
    "click",
    (e) => {
      const label = (e.target as Element).closest<HTMLLabelElement>("label[for]");
      if (!label || e.defaultPrevented) return;
      const fields = view.querySelectorAll<HTMLElement>(EDITABLE);
      // A browser moves the focus to a form control alone.
      [...fields].find((field) => field.id === label.htmlFor)?.focus();
    },
    { signal },
  );
  return {
    relate: (tree) => relateFields(tree, `kumiki${number || ""}`),
    stop: () => {
      listening.abort();
      window.removeEventListener("pageshow", pageShown);
      NUMBERS.delete(number);
    },
  };
}
