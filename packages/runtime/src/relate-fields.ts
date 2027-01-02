import {
  type BindSegment,
  bindLabel,
  bindPathStartsWith,
  childrenOf,
  getRenderingApp,
  getRenderingView,
  idOf,
  judgeShownField,
  type TileNode,
} from "./core.ts";
import { setNameOf, valueKey } from "./tiles/input/_shared.ts";

/** A place in a slot that a user gives a value to. */
export type FieldPlace = { readonly slot: string; readonly path: readonly BindSegment[] };

/** The places a user is through with, by their labels. */
export type FieldPlaces = ReadonlyMap<string, FieldPlace>;

type ErrorNode = Extract<TileNode, { kind: "error" }>;
type TooltipNode = Extract<TileNode, { kind: "tooltip" }>;
type Control = FieldPlace & { node: TileNode; label: string };
type Message = FieldPlace & { node: ErrorNode; label: string; inForm: boolean };

/** What the tiles of one tree say of each other. */
export type FieldTree = {
  /** The labels with a `for`, by the `id` they name. */
  labels: Map<string, TileNode[]>;
  /** The editables with an `id`, by it. */
  editables: Map<string, TileNode>;
  controls: Control[];
  messages: Message[];
  tooltips: TooltipNode[];
  /** The places that the controls and the messages of each form speak of, by their labels. */
  forms: Map<TileNode, Map<string, FieldPlace>>;
};

function readTree(root: TileNode): FieldTree {
  const tree: FieldTree = {
    labels: new Map(),
    editables: new Map(),
    controls: [],
    messages: [],
    tooltips: [],
    forms: new Map(),
  };
  const read = (node: TileNode, form: Map<string, FieldPlace> | undefined): void => {
    if (node.kind === "label" && typeof node.props?.for === "string") {
      const named = tree.labels.get(node.props.for) ?? [];
      tree.labels.set(node.props.for, [...named, node]);
    }
    if (node.kind === "editable") {
      const id = String(idOf(node) ?? "");
      if (!tree.editables.has(id)) tree.editables.set(id, node);
    }
    if (node.kind === "error") {
      const { field: slot, path = [] } = node;
      const label = bindLabel(slot, path);
      tree.messages.push({ node, slot, path, label, inForm: form !== undefined });
      form?.set(label, { slot, path });
    }
    if (node.kind === "tooltip" && node.text) tree.tooltips.push(node);
    const { bind: slot, bindPath: path = [] } = node as { bind?: string; bindPath?: BindSegment[] };
    if (slot) {
      const label = bindLabel(slot, path);
      tree.controls.push({ node, slot, path, label });
      form?.set(label, { slot, path });
    }
    const around = node.kind === "form" ? new Map<string, FieldPlace>() : form;
    if (node.kind === "form" && around) tree.forms.set(node, around);
    for (const child of childrenOf(node)) if (child) read(child, around);
  };
  read(root, undefined);
  return tree;
}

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
function nameEditables({ labels, editables }: FieldTree, ids: string): void {
  for (const [id, field] of editables) {
    const named = labels.get(id);
    const aria = ariaOf(field);
    // A browser takes the text of a `<label>` for the name of a form control alone, and as there,
    // a name the program writes goes before it.
    if (!named || aria.label || aria.labelledby) continue;
    setAria(field, "labelledby", idsGiven(named, `${ids}-label`, id).join(" "));
  }
}

/**
 * Has the browser let one be chosen of the radios bound to one place. A browser shows a choice once
 * in a set, so those that a page has twice, as in a layout for each width, are a set each time.
 */
function nameSets({ controls }: FieldTree, ids: string): void {
  const drawn = new Map<string, number>();
  for (const { node, label } of controls) {
    if (node.kind !== "radio" || node.group) continue;
    const one = JSON.stringify([label, valueKey(node.value)]);
    const copy = drawn.get(one) ?? 0;
    drawn.set(one, copy + 1);
    node.set = setNameOf(label, ids, copy);
  }
}

/** Has the elements with the `ids` describe `node`, beside those that do. */
function describe(node: TileNode, ids: readonly string[]): void {
  const { describedby: own } = ariaOf(node);
  const all = new Set([...(typeof own === "string" ? own.split(/\s+/) : []), ...ids]);
  all.delete("");
  setAria(node, "describedby", [...all].join(" "));
}

/** The tiles that take the focus in every browser. */
const FOCUSED = new Set<TileNode["kind"]>([
  "button",
  "input",
  "textarea",
  "check",
  "radio",
  "select",
  "slider",
  "switch",
  "editable",
  "link",
  "details",
]);

/** Whether `node` takes the focus, or would if it were not disabled. */
const isControl = (node: TileNode): boolean =>
  FOCUSED.has(node.kind) ||
  node.props?.tab_stop !== undefined ||
  (node.kind === "video" && node.controls === true);

const isDisabled = ({ kind, props }: TileNode): boolean =>
  props?.disabled === true || (kind === "button" && props?.loading === true);

const allIn = (node: TileNode): TileNode[] =>
  childrenOf(node).flatMap((child) => (child ? [child, ...allIn(child)] : []));

/** The tiles of which a screen reader says nothing by itself, but for a name and what is in them. */
const SILENT = new Set<TileNode["kind"]>([
  "icon",
  "image",
  "box",
  "row",
  "column",
  "grid",
  "stack",
  "overlay",
]);

const isSilent = (node: TileNode): boolean =>
  SILENT.has(node.kind) && !ariaOf(node).label && !node.props?.alt;

/**
 * Has the text of each tooltip describe the controls in it. Where none of them takes the focus the
 * tooltip does itself, and around nothing but pictures without a name the text is its name.
 */
function describeByTooltips({ tooltips }: FieldTree, ids: string): void {
  for (const [i, tooltip] of tooltips.entries()) {
    const tip = `${ids}-tooltip-${i}`;
    tooltip.tip = tip;
    const inside = allIn(tooltip);
    const controls = inside.filter(isControl);
    for (const control of controls) describe(control, [tip]);
    if (!controls.every(isDisabled)) continue;
    tooltip.props = { tab_stop: true, ...tooltip.props };
    if (inside.every(isSilent) && !ariaOf(tooltip).label) {
      tooltip.props = { role: "img", ...tooltip.props };
      setAria(tooltip, "labelledby", tip);
    } else describe(tooltip, [tip]);
  }
}

const isInside = (place: FieldPlace, of: FieldPlace): boolean =>
  place.slot === of.slot && bindPathStartsWith(place.path, of.path);

/**
 * The paths `message` is to give the reason of: each part its user is through with, in the order of
 * the page, and the whole once they are through with that. One that no control and no form can tell
 * it of is not waited for.
 */
function dueOf(message: Message, tree: FieldTree, done: FieldPlaces): (readonly BindSegment[])[] {
  const { node, label, path, inForm } = message;
  const isWhole = node.when === "always" || done.has(label);
  const parts = tree.controls.filter((at) => isInside(at, message));
  const around = tree.controls.filter((at) => isInside(message, at));
  if (!isWhole && around.some((at) => at.label === label)) return [];
  const isAlone = parts.length + around.length === 0 && !inForm;
  const due = parts.filter((at) => isWhole || done.has(at.label)).map((at) => at.path);
  if (isWhole || isAlone || around.some((at) => done.has(at.label))) due.push(path);
  return due;
}

/** Has each `error` give the reasons that are due, and each control say that its value is refused. */
function tellRefusals(tree: FieldTree, ids: string, done: FieldPlaces): void {
  const app = getRenderingApp();
  const view = getRenderingView();
  const messages = new Map<string, ErrorNode[]>();
  const told = new Set(done.keys());
  for (const message of tree.messages) {
    const { node, label, path } = message;
    messages.set(label, [...(messages.get(label) ?? []), node]);
    node.due = dueOf(message, tree, done);
    if (node.due.includes(path)) told.add(label);
  }
  for (const { node, slot, path, label } of tree.controls) {
    const aria = ariaOf(node);
    const about = messages.get(label);
    if (about) describe(node, idsGiven(about, `${ids}-error`, label));
    if (!app || aria.invalid !== undefined || !told.has(label)) continue;
    if (!judgeShownField(app, slot, view, path).valid) setAria(node, "invalid", "true");
  }
}

/**
 * Writes in the tiles of `root` what ties those of one field together, in attributes that both a
 * mounted page and a served one draw: what names it, which radios are one choice, whether the value
 * it shows is refused, and why, of the places the user is through with, and what explains it. The ids
 * it gives start with `ids`.
 */
export function relateFields(
  root: TileNode,
  ids = "kumiki",
  done: FieldPlaces = new Map(),
): FieldTree {
  const tree = readTree(root);
  nameEditables(tree, ids);
  nameSets(tree, ids);
  tellRefusals(tree, ids, done);
  describeByTooltips(tree, ids);
  return tree;
}
