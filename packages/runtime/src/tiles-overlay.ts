import {
  asDefaults,
  type ChildSeats,
  type EventHandler,
  ensureStyleNode,
  POINTER_EVENTS,
  pageState,
  seatChildren,
  type TileCtx,
  type TileNode,
  type TilePatchers,
  type TileProps,
  type TileRenderers,
  writeTileStyle,
} from "./core.ts";
import { openSurface, startSurface } from "./surfaces.ts";

// A `modal` and a `drawer` scroll by themselves, and the page behind them stays where it is at the end
// of that.
const SCROLLS = "overflow: auto; overscroll-behavior: contain";

// The box a browser draws a `<dialog>` as is undone, and the surface paints its own backdrop. In a
// drawer, a popover is placed in the window, by the tile it stands in, for the drawer to cut nothing
// of it off as it scrolls.
export const SURFACE_CSS: string = asDefaults(`
:where([data-kumiki-tile="modal"], [data-kumiki-tile="drawer"], [data-kumiki-tile="popover"]) { color: #1a1a1a }
:where([data-kumiki-tile="modal-content"], [data-kumiki-tile="drawer-content"], [data-kumiki-tile="popover-content"]) { background: #fff }
:where([data-kumiki-tile="modal"]) { ${SCROLLS}; width: auto; height: auto; max-width: none; max-height: none; margin: 0; border: 0; padding: 0 }
:where([data-kumiki-tile="modal"])::backdrop { background: none }
:where([data-kumiki-tile="drawer"]) { ${SCROLLS}; box-sizing: border-box; max-width: 100% }
:where([data-kumiki-tile]:has(> [data-kumiki-tile="popover"][data-placement])) { position: relative }
:where([data-kumiki-tile="popover"][data-placement]) { position: absolute; z-index: 1; width: max-content }
:where([data-kumiki-tile="popover"][data-placement="top"]) { bottom: 100%; left: 0 }
:where([data-kumiki-tile="popover"][data-placement="bottom"]) { top: 100%; left: 0 }
:where([data-kumiki-tile="popover"][data-placement="left"]) { right: 100%; top: 0 }
:where([data-kumiki-tile="popover"][data-placement="right"]) { left: 100%; top: 0 }
@supports (anchor-scope: --kumiki-popover) {
  :where([data-kumiki-tile="drawer"] [data-kumiki-tile]:has(> [data-kumiki-tile="popover"][data-placement])) { anchor-name: --kumiki-popover; anchor-scope: --kumiki-popover }
  :where([data-kumiki-tile="drawer"] [data-kumiki-tile="popover"][data-placement]) { position: fixed; position-anchor: --kumiki-popover }
  :where([data-kumiki-tile="drawer"] [data-kumiki-tile="popover"][data-placement="top"]) { bottom: anchor(top); left: anchor(left) }
  :where([data-kumiki-tile="drawer"] [data-kumiki-tile="popover"][data-placement="bottom"]) { top: anchor(bottom); left: anchor(left) }
  :where([data-kumiki-tile="drawer"] [data-kumiki-tile="popover"][data-placement="left"]) { right: anchor(left); top: anchor(top) }
  :where([data-kumiki-tile="drawer"] [data-kumiki-tile="popover"][data-placement="right"]) { left: anchor(right); top: anchor(top) }
}
`);

function applyPlacement(el: HTMLElement, placement: string | undefined): void {
  if (placement) el.dataset.placement = placement;
  else delete el.dataset.placement;
}

function appendChildren(el: HTMLElement, children: TileNode[], ctx: TileCtx): void {
  for (const child of children) {
    if (child != null) el.appendChild(ctx.render(child));
  }
}

function coverParent(el: HTMLElement): void {
  el.style.top = "0";
  el.style.right = "0";
  el.style.bottom = "0";
  el.style.left = "0";
}

function applyOverlayAlign(layer: HTMLElement, align: string): void {
  const parts = align.split("-");
  const has = (k: string): boolean => parts.includes(k);
  layer.style.alignItems = has("top") ? "flex-start" : has("bottom") ? "flex-end" : "center";
  layer.style.justifyContent = has("left") ? "flex-start" : has("right") ? "flex-end" : "center";
}

const overlayAlign = (node: { props?: TileProps }): string =>
  typeof node.props?.align === "string" ? node.props.align : "center";

function wrapLayer(child: HTMLElement, overlay: { props?: TileProps }): HTMLElement {
  const layer = document.createElement("div");
  layer.dataset.kumikiTile = "overlay-layer";
  layer.style.position = "absolute";
  coverParent(layer);
  layer.style.display = "flex";
  applyOverlayAlign(layer, overlayAlign(overlay));
  // The layer covers the base and only the child in it is there for the pointer. The child inherits
  // that from an element without a box, so whichever tile stands in for it later does too.
  layer.style.pointerEvents = "none";
  const seat = document.createElement("div");
  seat.style.display = "contents";
  seat.style.pointerEvents = POINTER_EVENTS;
  seat.appendChild(child);
  layer.appendChild(seat);
  return layer;
}

const OVERLAY_SEATS: ChildSeats = { wrapsFrom: 1, wrap: wrapLayer, wrapDepth: 2 };

const SURFACE_SEATS: ChildSeats = { host: (el) => el.firstElementChild };

type SurfaceHandlers = { onClose?: EventHandler; el?: Record<string, unknown> };
const SURFACE_STATE = /* @__PURE__ */ pageState(
  "surfaceState",
  () => new WeakMap<HTMLElement, SurfaceHandlers>(),
);

function closingOf(wrap: HTMLElement): (() => void) | undefined {
  const { onClose, el = {} } = SURFACE_STATE.get(wrap) ?? {};
  return onClose && (() => onClose(el));
}

function surfaceHandlers(node: { props?: TileProps }): SurfaceHandlers {
  const h: SurfaceHandlers = {};
  if (node.props?.onClose) h.onClose = node.props.onClose;
  if (node.props?.el !== undefined) h.el = node.props.el;
  return h;
}

export const overlayTiles: TileRenderers = {
  overlay(node, ctx) {
    const div = document.createElement("div");
    div.dataset.kumikiTile = "overlay";
    div.style.position = "relative";
    writeTileStyle(div, node.props, node.kind);
    seatChildren(div, OVERLAY_SEATS);
    const kids = node.children.filter((c): c is TileNode => c != null);
    for (const [i, child] of kids.entries()) {
      const el = ctx.render(child);
      div.appendChild(i === 0 ? el : wrapLayer(el, node));
    }
    return div;
  },
  modal: renderSurface,
  drawer: renderSurface,
  popover: renderSurface,
  tooltip(node, ctx) {
    const span = document.createElement("span");
    span.dataset.kumikiTile = "tooltip";
    if (node.text) span.title = node.text;
    applyPlacement(span, node.placement);
    appendChildren(span, node.children, ctx);
    return span;
  },
  details(node, ctx) {
    const det = document.createElement("details");
    det.dataset.kumikiTile = "details";
    if (node.open) det.open = true;
    const idProp = node.props?.id;
    if (typeof idProp === "string") det.id = idProp;
    const summary = document.createElement("summary");
    summary.textContent = node.summary;
    det.appendChild(summary);
    appendChildren(det, node.children, ctx);
    return det;
  },
};

function renderSurface(
  node: TileNode & { kind: "modal" | "drawer" | "popover" },
  ctx: TileCtx,
): HTMLElement {
  ensureStyleNode("kumiki-surfaces", SURFACE_CSS);
  const wrap = document.createElement(node.kind === "modal" ? "dialog" : "div");
  wrap.dataset.kumikiTile = node.kind;
  if (node.kind === "modal") {
    wrap.setAttribute("role", "dialog");
    // For the focus where nothing in it takes any.
    wrap.tabIndex = -1;
  }
  startSurface(wrap, () => closingOf(wrap));
  applySurfaceLabel(wrap, node.title);
  applySurfaceOpen(wrap, node.kind, node.open);
  if (node.kind === "modal") {
    wrap.style.position = "fixed";
    coverParent(wrap);
    // What is larger than the window starts at its edge, where scrolling reaches all of it.
    wrap.style.alignItems = "safe center";
    wrap.style.justifyContent = "safe center";
    wrap.style.background = "rgba(0,0,0,0.4)";
  } else if (node.kind === "drawer") {
    wrap.style.position = "fixed";
    wrap.style.top = "0";
    wrap.style.bottom = "0";
    wrap.style[node.side === "right" ? "right" : "left"] = "0";
  } else {
    applyPlacement(wrap, node.placement);
  }
  SURFACE_STATE.set(wrap, surfaceHandlers(node));
  seatChildren(wrap, SURFACE_SEATS);
  const inner = document.createElement("div");
  inner.dataset.kumikiTile = `${node.kind}-content`;
  if (node.title) {
    const h = document.createElement("h2");
    h.textContent = node.title;
    inner.appendChild(h);
  }
  appendChildren(inner, node.children, ctx);
  wrap.appendChild(inner);
  return wrap;
}

function applySurfaceLabel(wrap: HTMLElement, title: string | undefined): void {
  if (title) wrap.setAttribute("aria-label", title);
  else wrap.removeAttribute("aria-label");
}

/** Apply the open/closed `display` flip. Split out so both create and patch use one source of truth. */
function applySurfaceOpen(
  wrap: HTMLElement,
  kind: "modal" | "drawer" | "popover",
  open: boolean | undefined,
): void {
  if (kind === "modal") {
    wrap.style.display = open === false ? "none" : "flex";
  } else if (open === false) {
    wrap.style.display = "none";
  } else {
    wrap.style.display = "";
  }
  openSurface(wrap, open !== false);
}

function reconcileSurfaceTitle(inner: HTMLElement, title: string | undefined): void {
  const firstChild = inner.firstElementChild;
  const currentH = firstChild && firstChild.tagName === "H2" ? (firstChild as HTMLElement) : null;
  if (title != null) {
    if (currentH) {
      if (currentH.textContent !== title) currentH.textContent = title;
    } else {
      const h = document.createElement("h2");
      h.textContent = title;
      inner.insertBefore(h, inner.firstChild);
    }
  } else if (currentH) {
    inner.removeChild(currentH);
  }
}

function patchSurface(
  el: HTMLElement,
  oldNode: TileNode & { kind: "modal" | "drawer" | "popover" },
  newNode: TileNode & { kind: "modal" | "drawer" | "popover" },
): void {
  const wrap = el;
  if (oldNode.open !== newNode.open) applySurfaceOpen(wrap, newNode.kind, newNode.open);
  if (newNode.kind === "drawer" && oldNode.side !== newNode.side) {
    wrap.style.left = "";
    wrap.style.right = "";
    wrap.style[newNode.side === "right" ? "right" : "left"] = "0";
  }
  if (newNode.kind === "popover") applyPlacement(wrap, newNode.placement);
  applySurfaceLabel(wrap, newNode.title);
  const inner = wrap.firstElementChild as HTMLElement | null;
  if (inner) reconcileSurfaceTitle(inner, newNode.title);
  SURFACE_STATE.set(wrap, surfaceHandlers(newNode));
}

export const overlayPatchers: TilePatchers = {
  overlay(el, _oldNode, newNode) {
    writeTileStyle(el, newNode.props, newNode.kind);
    for (const layer of el.querySelectorAll<HTMLElement>(
      ":scope > [data-kumiki-tile=overlay-layer]",
    )) {
      applyOverlayAlign(layer, overlayAlign(newNode));
    }
  },
  modal: patchSurface,
  drawer: patchSurface,
  popover: patchSurface,
  tooltip(el, _oldNode, newNode) {
    const span = el as HTMLSpanElement;
    if (newNode.text != null) {
      if (span.title !== newNode.text) span.title = newNode.text;
    } else if (span.title) {
      span.removeAttribute("title");
    }
    applyPlacement(span, newNode.placement);
  },
  details(el, oldNode, newNode) {
    const det = el as HTMLDetailsElement;
    if (oldNode.open !== newNode.open) det.open = !!newNode.open;
    const idProp = newNode.props?.id;
    if (typeof idProp === "string") {
      if (det.id !== idProp) det.id = idProp;
    } else if (det.id) {
      det.removeAttribute("id");
    }
    const summary = det.firstElementChild;
    if (summary && summary.tagName === "SUMMARY" && summary.textContent !== newNode.summary) {
      summary.textContent = newNode.summary;
    }
  },
};
