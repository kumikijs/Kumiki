import {
  asDefaults,
  attrValue,
  childrenOf,
  ensureStyleNode,
  PatchRequiresRebuild,
  type TileCtx,
  type TileNode,
  type TilePatchers,
  type TileRenderers,
  writeTileStyle,
} from "./core.ts";

type Node<K extends TileNode["kind"]> = TileNode & { kind: K };

function appendChildren(el: HTMLElement, children: TileNode[], ctx: TileCtx): void {
  for (const child of children) {
    if (child != null) el.appendChild(ctx.render(child));
  }
}

/** A browser centers the text of a header over that of its column. */
export const TABLE_CSS: string = asDefaults(
  ':where(th[data-kumiki-tile="table-cell"]) { text-align: inherit }',
);

const tagOfCell = ({ header }: Node<"table-cell">): "th" | "td" => (header ? "th" : "td");

/** `rows`, what stands in a `table-head`, with the cells of each as the headers of their columns. */
export function headRows(rows: TileNode[]): TileNode[] {
  for (const row of rows) {
    if (row?.kind !== "table-row") continue;
    for (const cell of childrenOf(row)) {
      if (cell?.kind === "table-cell" && cell.header !== "") cell.header = "col";
    }
  }
  return rows;
}

/** Writes the `caption` of a `table`, which stands ahead of its tiles. */
function syncCaption(table: HTMLTableElement, { props }: TileNode): void {
  const text = attrValue(props?.caption);
  if (text === undefined) {
    table.deleteCaption();
    return;
  }
  const caption = table.createCaption();
  if (caption.textContent !== String(text)) caption.textContent = String(text);
}

function renderTablePart(
  node: Node<"table" | "table-head" | "table-body" | "table-row">,
  ctx: TileCtx,
): HTMLElement {
  const tag = {
    table: "table",
    "table-head": "thead",
    "table-body": "tbody",
    "table-row": "tr",
  }[node.kind] as string;
  const el = document.createElement(tag);
  el.dataset.kumikiTile = node.kind;
  appendChildren(el, node.children, ctx);
  if (node.kind === "table") syncCaption(el as HTMLTableElement, node);
  return el;
}

export const collectionTiles: TileRenderers = {
  list(node, ctx) {
    const list = document.createElement(node.ordered ? "ol" : "ul");
    list.dataset.kumikiTile = "list";
    writeTileStyle(list, node.props, node.kind);
    appendChildren(list, node.children, ctx);
    return list;
  },
  "list-item"(node, ctx) {
    const li = document.createElement("li");
    li.dataset.kumikiTile = "list-item";
    appendChildren(li, node.children, ctx);
    return li;
  },
  table: renderTablePart,
  "table-head": renderTablePart,
  "table-body": renderTablePart,
  "table-row": renderTablePart,
  "table-cell"(node, ctx) {
    const td = document.createElement(tagOfCell(node));
    td.dataset.kumikiTile = "table-cell";
    if (node.header) {
      ensureStyleNode("kumiki-table", TABLE_CSS);
      td.scope = node.header;
    }
    if (node.colspan) td.colSpan = node.colspan;
    if (node.rowspan) td.rowSpan = node.rowspan;
    appendChildren(td, node.children, ctx);
    return td;
  },
};

export const collectionPatchers: TilePatchers = {
  list(el, _oldNode, newNode) {
    const list = el as HTMLUListElement | HTMLOListElement;
    const wantTag = newNode.ordered ? "OL" : "UL";
    if (list.tagName !== wantTag) {
      throw new PatchRequiresRebuild(`list "ordered" flipped (${list.tagName} → ${wantTag})`);
    }
    writeTileStyle(list, newNode.props, newNode.kind);
  },
  "list-item"() {},
  table(el, _oldNode, newNode) {
    syncCaption(el as HTMLTableElement, newNode);
  },
  "table-head"() {},
  "table-body"() {},
  "table-row"() {},
  "table-cell"(el, _oldNode, newNode) {
    const td = el as HTMLTableCellElement;
    if (td.localName !== tagOfCell(newNode))
      throw new PatchRequiresRebuild('table-cell "header" flipped');
    if (newNode.header) td.scope = newNode.header;
    if (newNode.colspan) td.colSpan = newNode.colspan;
    else td.removeAttribute("colspan");
    if (newNode.rowspan) td.rowSpan = newNode.rowspan;
    else td.removeAttribute("rowspan");
  },
};
