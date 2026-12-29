import { whatIs } from "./keyed-pairing.ts";
import { bindLabel } from "./path.ts";
import { tileValueEqual } from "./tile-equality.ts";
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

export const isControl = (node: TileNode): node is Control => CONTROLS.has(node.kind);

export const idOf = (node: TileNode): unknown =>
  ("id" in node ? node.id : undefined) ?? node.props?.id ?? undefined;

/** What a control writes to, in full, or the same for every entry a `[…]` in it may name. */
export function boundTo(node: TileNode, anyEntry = false): string | undefined {
  const { bind, bindPath = [] } = node as Partial<Control>;
  if (bind === undefined) return undefined;
  const path = bindPath.map((step) =>
    anyEntry && typeof step === "object" && "at" in step ? { at: null } : step,
  );
  return bindLabel(bind, path);
}

/** Whether two controls are of one choice, where they are radios: a group has one bind for all. */
export const isSameChoice = (a: TileNode, b: TileNode): boolean =>
  a.kind !== "radio" || b.kind !== "radio" || tileValueEqual(a.value, b.value);

/** The row of a `for` a node is in: one the program gave a `{key: …}`, or one that it did not. */
export type Row = "named" | "unnamed" | undefined;

/** The row that `node`, and what is in it, is in, where the node around it is in `around`. */
export function rowOf({ key, row }: TileNode, around: Row): Row {
  if (row !== undefined) return "unnamed";
  return key === undefined ? around : "named";
}

/**
 * Whether two nodes in one place are one control, before and after. A row with a name stays the row
 * it is as it moves, and what its controls are bound to may count the rows before it. One without
 * may be of two elements of its list.
 */
export function isSameControl(a: TileNode, b: TileNode, row: Row): boolean {
  const id = idOf(a);
  if (id !== undefined && id === idOf(b)) return true;
  if (!isSameChoice(a, b)) return false;
  const isOneWritten = a.written === b.written;
  const bound = boundTo(a, isOneWritten && row !== "unnamed");
  if (bound !== boundTo(b, isOneWritten && row !== "unnamed")) return false;
  // One the compiler has not numbered is told by its `id` alone.
  return bound !== undefined || (a.written === undefined ? id === idOf(b) : isOneWritten);
}

/** Whether two nodes in one place are one tile, before and after, in the `row` they are in. */
export function isSameTile(a: TileNode, b: TileNode, row: Row): boolean {
  return whatIs(a) === whatIs(b) && (!isControl(a) || isSameControl(a, b, row));
}

const NO_CHILDREN: readonly TileNode[] = [];

export function childrenOf(node: TileNode): readonly TileNode[] {
  const { children } = node as { children?: readonly TileNode[] };
  return Array.isArray(children) ? children : NO_CHILDREN;
}
