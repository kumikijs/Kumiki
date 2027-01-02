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

const MODAL = '[data-kumiki-surface="modal"]';
const DRAWER = '[data-kumiki-surface="drawer"]';
const POPOVER = '[data-kumiki-surface="popover"]';
const PLACED = `${POPOVER}[data-placement]`;
/** What a surface draws its title and its children in, which has no box of its own. */
const CONTENT = '[data-kumiki-surface] > [data-kumiki-tile$="-content"]';
/** What a popover stands beside: the tile it is written in, or the surface. */
const ANCHOR = `:where([data-kumiki-tile]:not(${CONTENT}):has(> ${PLACED}), [data-kumiki-tile]:has(> ${CONTENT} > ${PLACED}))`;

// The middle of the window is no look, which a page would take away with the margin of everything.
// A dialog that is not over the page, as one that is served or leaves, dims it with a shadow. Where a
// browser cannot place a popover in the window, it is beside its tile even where it is cut off. An
// earlier version of the runtime on the page has other rules for these tiles, in `:where`. They are
// not for the surfaces of this one, nor these for its own.
export const SURFACE_CSS: string = `
${MODAL} { margin: auto }
${asDefaults(`
:where(${MODAL}, ${DRAWER}, ${POPOVER}) { border: 0; background: #fff; color: #1a1a1a; box-shadow: 0 8px 30px rgb(0 0 0 / 0.2) }
${CONTENT} { display: contents }
:where(${CONTENT} > h2) { margin: 0 0 12px }
${ANCHOR} { position: relative }
:is(${MODAL}, ${DRAWER}) { position: fixed; inset: 0; z-index: 1; overflow: auto; overscroll-behavior: contain; padding: 24px }
:is(${MODAL}, ${DRAWER})::backdrop { background: rgb(0 0 0 / 0.4) }
:is(${MODAL}, ${DRAWER}):not(:modal) { box-shadow: 0 0 0 100vmax rgb(0 0 0 / 0.4) }
${MODAL} { width: min(32rem, 100% - 32px); height: fit-content; max-width: calc(100% - 32px); max-height: calc(100% - 32px); border-radius: 12px }
${DRAWER} { right: auto; width: min(20rem, 85%); height: auto; max-width: 100%; max-height: none; margin: 0 }
${DRAWER}[data-side="right"] { right: 0; left: auto }
${POPOVER} { padding: 12px; border-radius: 8px }
${PLACED} { position: absolute; z-index: 1; width: max-content }
${POPOVER}[data-placement|="top"] { bottom: 100%; left: 0 }
${POPOVER}[data-placement|="bottom"] { top: 100%; left: 0 }
${POPOVER}[data-placement|="left"] { right: 100%; top: 0 }
${POPOVER}[data-placement|="right"] { left: 100%; top: 0 }
${POPOVER}:is([data-placement="top-end"], [data-placement="bottom-end"]) { left: auto; right: 0 }
${POPOVER}:is([data-placement="left-end"], [data-placement="right-end"]) { top: auto; bottom: 0 }
@supports (anchor-scope: --kumiki-popover) {
  ${ANCHOR} { anchor-name: --kumiki-popover; anchor-scope: --kumiki-popover }
  ${PLACED} { position: fixed; position-anchor: --kumiki-popover; inset: auto; height: auto; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow: auto; overscroll-behavior: contain; margin: 0 }
  ${POPOVER}[data-placement|="top"] { position-area: top span-right; position-try-fallbacks: flip-inline, flip-block, flip-block flip-inline, top span-all, bottom span-all }
  ${POPOVER}[data-placement|="bottom"] { position-area: bottom span-right; position-try-fallbacks: flip-inline, flip-block, flip-block flip-inline, bottom span-all, top span-all }
  ${POPOVER}[data-placement|="left"] { position-area: left span-bottom; position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline, bottom span-all, top span-all }
  ${POPOVER}[data-placement|="right"] { position-area: right span-bottom; position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline, bottom span-all, top span-all }
  ${POPOVER}[data-placement="top-end"] { position-area: top span-left }
  ${POPOVER}[data-placement="bottom-end"] { position-area: bottom span-left }
  ${POPOVER}[data-placement="left-end"] { position-area: left span-top }
  ${POPOVER}[data-placement="right-end"] { position-area: right span-top }
}
`)}`;

const TIP = '[data-kumiki-tile="tooltip-text"]';
const SHOWN = '[data-kumiki-tile="tooltip"]:not([data-kumiki-dismissed])';
/** The one tile in a tooltip, which can be narrower than that. A popover in it stands beside it. */
const EXPLAINED = `${TIP} + :last-child:not(:has(> ${PLACED}))`;

// A text that is hidden describes a control still. It shows soon after the pointer is there, and at
// once for the keyboard, and stays a moment for the pointer to come over to it.
export const TOOLTIP_CSS: string = asDefaults(`
:where([data-kumiki-tile="tooltip"]) { position: relative }
:where([data-kumiki-tile="tooltip"]:has(> [data-kumiki-tile="icon"])) { width: fit-content }
:where(${TIP}) { position: absolute; bottom: 100%; left: 0; z-index: 9999; visibility: hidden; transition: visibility 0s 100ms; width: max-content; max-width: min(20rem, 100vw - 16px); margin: 4px; padding: 4px 8px; border: 1px solid rgb(0 0 0 / 0.15); border-radius: 4px; background: #fff; color: #1a1a1a; font-size: 14px; font-weight: 400; line-height: 1.4; text-align: start; white-space: normal }
:where(${SHOWN}:has(> :hover)) > ${TIP} { visibility: visible; transition-delay: 300ms }
:where(${SHOWN}:is(:focus-visible, :has(:focus-visible))) > ${TIP} { visibility: visible; transition-delay: 0s }
:where([data-kumiki-dismissed]) > ${TIP} { transition: none }
:where([data-placement="bottom"]) > ${TIP} { top: 100%; bottom: auto }
:where([data-placement="left"]) > ${TIP} { top: 50%; right: 100%; bottom: auto; left: auto; translate: 0 -50% }
:where([data-placement="right"]) > ${TIP} { top: 50%; bottom: auto; left: 100%; translate: 0 -50% }
@supports (anchor-scope: --kumiki-tooltip) {
  :where([data-kumiki-tile="tooltip"]) { anchor-scope: --kumiki-tooltip }
  :where([data-kumiki-tile="tooltip"], ${EXPLAINED}) { anchor-name: --kumiki-tooltip }
  [data-kumiki-tile="tooltip"] > ${TIP} { position: fixed; position-anchor: --kumiki-tooltip; inset: auto; translate: none; position-area: top; position-try-fallbacks: flip-block }
  [data-placement="bottom"] > ${TIP} { position-area: bottom }
  [data-placement="left"] > ${TIP} { position-area: left; position-try-fallbacks: flip-inline, top, bottom }
  [data-placement="right"] > ${TIP} { position-area: right; position-try-fallbacks: flip-inline, top, bottom }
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
    ensureStyleNode("kumiki-tooltips", TOOLTIP_CSS);
    const span = document.createElement("span");
    span.dataset.kumikiTile = "tooltip";
    drawTip(span, node);
    appendChildren(span, node.children, ctx);
    hideOnEscape(span);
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

const tipIn = (el: HTMLElement): HTMLElement | null =>
  el.querySelector<HTMLElement>(`:scope > ${TIP}`);

/** Has the tooltip `el` show what `node` says of it, apart from its children. */
function drawTip(el: HTMLElement, node: TileNode & { kind: "tooltip" }): void {
  applyPlacement(el, node.placement);
  if (node.focusable) el.tabIndex = 0;
  else el.removeAttribute("tabindex");
  const drawn = tipIn(el);
  if (!node.text) {
    drawn?.remove();
    return;
  }
  const tip = drawn ?? document.createElement("span");
  if (!drawn) {
    tip.dataset.kumikiTile = "tooltip-text";
    tip.setAttribute("role", "tooltip");
    el.prepend(tip);
  }
  if (node.tip) tip.id = node.tip;
  if (tip.textContent !== node.text) tip.textContent = node.text;
}

/** Hides the text of the tooltip `el` on Escape, until the user comes to it again. */
function hideOnEscape(el: HTMLElement): void {
  const listen = { capture: true };
  const hide = (key: KeyboardEvent): void => {
    if (!el.isConnected) document.removeEventListener("keydown", hide, listen);
    const tip = tipIn(el);
    if (key.key !== "Escape" || !tip || getComputedStyle(tip).visibility !== "visible") return;
    el.dataset.kumikiDismissed = "";
    // It is not for what the tooltip stands in too.
    key.preventDefault();
  };
  for (const type of ["pointerenter", "focusin"]) {
    el.addEventListener(type, () => document.addEventListener("keydown", hide, listen));
  }
  for (const type of ["pointerleave", "focusout"]) {
    el.addEventListener(type, () => {
      if (el.matches(":hover, :focus-within")) return;
      document.removeEventListener("keydown", hide, listen);
      delete el.dataset.kumikiDismissed;
    });
  }
}

type SurfaceNode = TileNode & { kind: "modal" | "drawer" | "popover" };

function renderSurface(node: SurfaceNode, ctx: TileCtx): HTMLElement {
  ensureStyleNode("kumiki-surface", SURFACE_CSS);
  const el = document.createElement(node.kind === "popover" ? "div" : "dialog");
  el.dataset.kumikiTile = node.kind;
  el.dataset.kumikiSurface = node.kind;
  if (node.kind !== "popover") {
    el.setAttribute("role", "dialog");
    // For the focus where nothing in it takes any.
    el.tabIndex = -1;
  }
  seatChildren(el, SURFACE_SEATS);
  const content = document.createElement("div");
  content.dataset.kumikiTile = `${node.kind}-content`;
  appendChildren(content, node.children, ctx);
  el.appendChild(content);
  startSurface(el, () => closingOf(el));
  drawSurface(el, content, node);
  return el;
}

/** Has the surface show what `node` says of it, apart from its children. */
function drawSurface(el: HTMLElement, content: Element, node: SurfaceNode): void {
  const { title, placement } = node;
  if (title) el.setAttribute("aria-label", title);
  else el.removeAttribute("aria-label");
  if (node.side === "right") el.dataset.side = "right";
  else delete el.dataset.side;
  applyPlacement(el, placement);
  if (!placement) el.removeAttribute("popover");
  drawTitle(content, title);
  SURFACE_STATE.set(el, surfaceHandlers(node));
  drawDisplay(el, node);
  openSurface(el, node.open !== false);
}

/** Hides the surface while it is closed, whichever `display` the program gives it. */
function drawDisplay(el: HTMLElement, { kind, props, open }: SurfaceNode): void {
  const { style } = el;
  style.display = "";
  writeTileStyle(el, props, kind);
  if (open === false) style.display = "none";
  // A browser shows a dialog only once it is open, which one that leaves the page is not.
  else if (kind !== "popover" && !style.display) style.display = "block";
}

function drawTitle(content: Element, title: string | undefined): void {
  const first = content.firstElementChild;
  const drawn = first?.matches("h2:not([data-kumiki-tile])") ? first : undefined;
  if (!title) {
    drawn?.remove();
    return;
  }
  const heading = drawn ?? document.createElement("h2");
  if (heading.textContent !== title) heading.textContent = title;
  if (!drawn) content.prepend(heading);
}

function patchSurface(el: HTMLElement, _before: SurfaceNode, node: SurfaceNode): void {
  const content = el.firstElementChild;
  if (content) drawSurface(el, content, node);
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
    drawTip(el, newNode);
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
