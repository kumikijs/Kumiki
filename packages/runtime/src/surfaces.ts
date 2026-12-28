import { activeIn, asOwnChange, ensureStyleNode, LEAVING } from "./core.ts";

/** A `modal`: whether the program has it open, and what it took the focus from. */
type Surface = {
  readonly el: HTMLDialogElement;
  readonly onClose: () => void;
  open: boolean;
  from: HTMLElement | undefined;
};

// The surface paints its own backdrop. In `:where`, so that a rule of the author's own wins.
const MODAL_CSS = `
:where([data-kumiki-tile="modal"])::backdrop { background: none }
`;

/** On what the runtime shows over the page, and the user is to reach over a dialog too. */
const ABOVE = "[data-kumiki-above]";

const SURFACES = new WeakMap<Element, Surface>();

/** Those the user sees, the uppermost last. */
const up: Surface[] = [];

/** Those a program has opened that are not up yet, or not seen where they stand. */
const asked = new Set<Surface>();

/** Takes `el` for a modal, which {@link openSurface} opens and closes. `onClose` hears of Escape. */
export function startSurface(el: HTMLDialogElement, onClose: () => void): void {
  ensureStyleNode("kumiki-modal", MODAL_CSS);
  const surface: Surface = { el, onClose, open: false, from: undefined };
  SURFACES.set(el, surface);
  // A control in it with `auto-focus` has the focus before the surface is up.
  el.addEventListener("focusin", ({ relatedTarget: from }) => {
    if (!up.includes(surface) && from instanceof HTMLElement && !el.contains(from)) {
      surface.from = from;
    }
  });
  // The browser may ask to close it, as for the back gesture of a phone. The program closes it.
  el.addEventListener("cancel", (e) => {
    if (e.target !== el) return;
    e.preventDefault();
    onClose();
  });
  el.addEventListener("close", (e) => {
    if (e.target === el && surface.open) followSoon();
  });
}

export function openSurface(el: HTMLElement, open: boolean): void {
  const surface = SURFACES.get(el);
  if (!surface || surface.open === open) return;
  surface.open = open;
  if (open) {
    asked.add(surface);
    resized?.observe(el);
  } else {
    asked.delete(surface);
    resized?.unobserve(el);
    // At once, so that what the same render brings on screen can take the focus.
    asOwnChange(() => hide(surface.el));
  }
  followSoon();
}

// Not every DOM an app is tested in has the two methods.
function show(el: HTMLDialogElement): void {
  if (el.showModal) el.showModal();
  else el.open = true;
}

function hide(el: HTMLDialogElement): void {
  if (!el.open) return;
  if (el.close) el.close();
  else el.open = false;
}

/** Tells of a surface that comes into the page later, or that something around it hides or shows. */
const resized =
  typeof ResizeObserver === "undefined"
    ? undefined
    : new ResizeObserver((entries) => {
        for (const { target } of entries) {
          const surface = SURFACES.get(target);
          if (!surface?.open || isSeen(surface) === up.includes(surface)) continue;
          asked.add(surface);
          // Later, since an observer that lays the page out again is reported as an error.
          setTimeout(follow);
        }
      });

let following = false;

/** Follows once the render that opens or closes a surface has placed it in the page. */
function followSoon(): void {
  if (following) return;
  following = true;
  queueMicrotask(() => {
    following = false;
    follow();
  });
}

const isGone = (el: HTMLElement): boolean => !el.isConnected || !!el.closest(`[${LEAVING}]`);

const isSeen = ({ el, open }: Surface): boolean => open && !isGone(el) && isDisplayed(el);

function isDisplayed(el: HTMLElement): boolean {
  if (el.checkVisibility) return el.checkVisibility();
  for (let at: HTMLElement | null = el; at; at = at.parentElement) {
    if (at.style.display === "none") return false;
  }
  return true;
}

/** Takes down the surfaces that are no longer seen, and brings up those that are now. */
function follow(): void {
  let from: HTMLElement | undefined;
  for (const surface of [...up].reverse()) {
    if (isSeen(surface) && surface.el.open) continue;
    from = surface.from ?? from;
    takeDown(surface);
  }
  // One inside another comes up over it.
  const inOrder = [...asked].sort((a, b) =>
    a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
  for (const surface of inOrder) {
    if (isSeen(surface)) bringUp(surface, from);
    else if (isGone(surface.el)) asked.delete(surface);
  }
  seatAbove();
}

/** Brings the surface up. `last` is what the one drawn again as this one took the focus from. */
function bringUp(surface: Surface, last: HTMLElement | undefined): void {
  const { el } = surface;
  asked.delete(surface);
  if (up.includes(surface)) return;
  const active = focusedBy(el);
  const held = active && el.contains(active) ? active : undefined;
  surface.from = (held ? surface.from : active) ?? last;
  if (up.length === 0) watchPage();
  up.push(surface);
  watch(el);
  if (!held) {
    show(el);
    if (!el.contains(activeIn(el))) focusFirstIn(el);
    return;
  }
  // A dialog going up focuses its first control, and the user is in another already.
  asOwnChange(() => {
    show(el);
    if (activeIn(el) !== held) held.focus({ preventScroll: true });
  });
}

/** What has the focus in the document or shadow root of `node`, if anything has. */
function focusedBy(node: Node): HTMLElement | undefined {
  const active = activeIn(node);
  return active instanceof HTMLElement && active !== document.body ? active : undefined;
}

const CONTROLS = "a[href], button, input, select, textarea, summary, [contenteditable], [tabindex]";

/** What a browser does as a dialog goes up, for a DOM that does not. */
function focusFirstIn(el: HTMLElement): void {
  for (const control of el.querySelectorAll<HTMLElement>(CONTROLS)) {
    if (control.matches(":disabled") || !isDisplayed(control)) continue;
    control.focus();
    if (activeIn(el) === control) return;
  }
  el.focus();
}

function takeDown(surface: Surface): void {
  const { el, from } = surface;
  up.splice(up.indexOf(surface), 1);
  if (surface.open) asked.add(surface);
  surface.from = undefined;
  if (up.length === 0) leavePage();
  asOwnChange(() => {
    hide(el);
    const back = from?.isConnected ? from : from?.id && document.getElementById(from.id);
    if (!back) return;
    const active = focusedBy(back);
    if (!active || el.contains(active)) back.focus({ preventScroll: true });
  });
  document.body.append(...el.querySelectorAll(`:scope > ${ABOVE}`));
}

/** Keeps what is above any dialog in the uppermost one, where alone the user can reach it. */
function seatAbove(): void {
  const top = up.at(-1)?.el;
  if (!top) return;
  for (const el of document.querySelectorAll(ABOVE)) {
    if (el.parentElement !== top) top.append(el);
  }
}

/** Tells of a surface that leaves the page, and of what comes above it. */
const watcher =
  typeof MutationObserver === "undefined"
    ? undefined
    : new MutationObserver(() => {
        if (up.some(({ el }) => isGone(el))) follow();
        else seatAbove();
      });

function watch(node: Node): void {
  watcher?.observe(node.getRootNode(), {
    childList: true,
    subtree: true,
    attributeFilter: [LEAVING],
  });
}

function watchPage(): void {
  watch(document);
  // A `<details>` that closes leaves what is in it its size.
  document.addEventListener("toggle", followSoon, { capture: true });
  document.addEventListener("keydown", noteUppermost, { capture: true });
  document.addEventListener("keydown", closeOnEscape);
}

function leavePage(): void {
  watcher?.disconnect();
  document.removeEventListener("toggle", followSoon, { capture: true });
  document.removeEventListener("keydown", noteUppermost, { capture: true });
  document.removeEventListener("keydown", closeOnEscape);
}

/** A key as it went down, and the surface it is for, before a reducer on the key ran. */
let pressed: { key: KeyboardEvent; surface: Surface | undefined } | undefined;

function noteUppermost(key: KeyboardEvent): void {
  if (key.key !== "Escape" || key.isComposing) return;
  // A dialog of the page's own, or a `confirm`, is over the surfaces and takes the key itself.
  const dialog = key.composedPath().find((at) => at instanceof HTMLDialogElement);
  const other =
    (dialog && !SURFACES.has(dialog)) || document.querySelector("[data-kumiki-confirm]");
  pressed = { key, surface: other ? undefined : up.at(-1) };
}

function closeOnEscape(key: KeyboardEvent): void {
  if (pressed?.key !== key || !pressed.surface || key.defaultPrevented) return;
  const { surface } = pressed;
  // The browser would close the dialog itself, if not at once then on the next press.
  key.preventDefault();
  if (surface.open && !key.repeat) surface.onClose();
}
