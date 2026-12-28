import { whatIs } from "./keyed-pairing.ts";
import { bindLabel } from "./path.ts";
import type { TileNode } from "./types.ts";

/** The kinds of tile a user gives a value to. */
const CONTROLS: ReadonlySet<string> = new Set<TileNode["kind"]>([
  "input",
  "textarea",
  "select",
  "editable",
  "check",
  "switch",
  "radio",
  "slider",
]);

type Control = Extract<TileNode, { bindPath?: unknown }>;

const isControl = (node: TileNode): node is Control & TileNode => CONTROLS.has(node.kind);

const idOf = (node: Control): unknown =>
  ("id" in node ? node.id : undefined) ?? node.props?.id ?? undefined;

/**
 * What a control writes to. Which entry a `[…]` names tells two controls apart `inRow` alone: a
 * control written once, or in a row with a `{key: …}`, is the same one as its index moves.
 */
function boundTo({ bind, bindPath = [] }: Control, inRow: boolean): string | undefined {
  if (bind === undefined) return undefined;
  const path = bindPath.map((step) =>
    !inRow && typeof step === "object" && "at" in step ? { at: null } : step,
  );
  return bindLabel(bind, path);
}

/** Whether two controls in one place are one: of one `id`, or bound alike, or with neither. */
function isSameControl(a: Control, b: Control, inRow: boolean): boolean {
  const id = idOf(a);
  if (id !== undefined && id === idOf(b)) return true;
  if (a.bind !== undefined || b.bind !== undefined) return boundTo(a, inRow) === boundTo(b, inRow);
  return id === idOf(b);
}

/**
 * Whether two nodes in one place are one tile, before and after. `inRow` says they are in a row
 * that a `for` drew and no `{key: …}` names, so that they may be of two elements of its list.
 */
export function isSameTile(a: TileNode, b: TileNode, inRow: boolean): boolean {
  if (whatIs(a) !== whatIs(b)) return false;
  return !isControl(a) || !isControl(b) || isSameControl(a, b, inRow);
}

/** Whether the nodes in `node`, itself in such a row or not, are in one as {@link isSameTile} asks. */
export const isInRow = (node: TileNode, inRow: boolean): boolean => inRow || node.row !== undefined;

const NO_CHILDREN: readonly TileNode[] = [];

export function childrenOf(node: TileNode): readonly TileNode[] {
  const { children } = node as { children?: readonly TileNode[] };
  return Array.isArray(children) ? children : NO_CHILDREN;
}
