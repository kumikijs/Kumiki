import {
  childrenOf,
  type Fields,
  type FieldsHost,
  idOf,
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

/** What the tiles of one tree say of each other. */
type Tree = {
  /** The labels with a `for`, by the `id` they name. */
  labels: Map<string, TileNode[]>;
  /** The editables with an `id`, by it. */
  editables: Map<string, TileNode>;
};

function readTree(root: TileNode): Tree {
  const tree: Tree = { labels: new Map(), editables: new Map() };
  const read = (node: TileNode): void => {
    const names = node.props?.for;
    if (node.kind === "label" && typeof names === "string") {
      tree.labels.set(names, [...(tree.labels.get(names) ?? []), node]);
    }
    if (node.kind === "editable") {
      const id = String(idOf(node) ?? "");
      if (!tree.editables.has(id)) tree.editables.set(id, node);
    }
    for (const child of childrenOf(node)) if (child) read(child);
  };
  read(root);
  return tree;
}

/** The `id` of `node`, which it is given one of the runtime's own for where it has none. */
function idGiven(node: TileNode, own: string): string {
  const id = idOf(node);
  if (id !== undefined && id !== "") return String(id);
  // A list of ids has spaces between them.
  const given = own.replace(/\s/g, encodeURIComponent);
  node.props = { ...node.props, id: given };
  return given;
}

/**
 * Writes in the tiles of `root` what ties those of one field together, in attributes that both a
 * mounted page and a served one draw. The ids it gives start with `ids`.
 */
export function relateFields(root: TileNode, ids = "kumiki"): void {
  const { labels, editables } = readTree(root);
  for (const [id, field] of editables) {
    const named = labels.get(id);
    const aria = ariaOf(field);
    // A browser takes the text of a `<label>` for the name of a form control alone, and as there,
    // a name the program writes goes before it.
    if (!named || aria.label || aria.labelledby) continue;
    const labelledby = named.map((label, i) => idGiven(label, `${ids}-label-${i || ""}${id}`));
    field.props = { ...field.props, aria: { ...aria, labelledby: labelledby.join(" ") } };
  }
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
