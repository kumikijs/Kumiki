import { activeIn, asOwnChange, ensureStyleNode, inOwnChange, LEAVING } from "./core.ts";

/** A `modal`, a `drawer` or a `popover`. */
type Surface = {
  readonly el: HTMLElement;
  /** The element of a `modal`, which keeps the user from the page behind it. */
  readonly dialog: HTMLDialogElement | undefined;
  /** What the user asking to close it runs, where the program has given it something. */
  readonly closing: () => (() => void) | undefined;
  /** Whether the program has it open. */
  open: boolean;
  /** What had the focus before this. */
  from: HTMLElement | undefined;
  /** Whether the focus is in it. */
  holds: boolean;
};

// A modal paints its own backdrop. In `:where`, so that a rule of the author's own wins.
const MODAL_CSS = `
:where([data-kumiki-tile="modal"])::backdrop { background: none }
`;

/** On what the runtime shows over the page, and the user is to reach over a dialog too. */
const ABOVE = "[data-kumiki-above]";

/** Where each of these stands while no dialog is up. */
const HOMES = new WeakMap<Element, Element>();

const SURFACES = new WeakMap<Element, Surface>();

/** Those the user sees, the uppermost last. */
const up: Surface[] = [];

/** Those a program has opened that are not up yet, or not seen where they stand. */
const asked = new Set<Surface>();

/** Takes `el` for a surface, a `<dialog>` for a modal, which {@link openSurface} opens and closes. */
export function startSurface(el: HTMLElement, closing: Surface["closing"]): void {
  const dialog = el.tagName === "DIALOG" ? (el as HTMLDialogElement) : undefined;
  const surface: Surface = { el, dialog, closing, open: false, from: undefined, holds: false };
  SURFACES.set(el, surface);
  // A control in it with `auto-focus` has the focus before the surface is up.
  el.addEventListener("focusin", ({ relatedTarget: from }) => {
    surface.holds = true;
    if (!(from instanceof HTMLElement) || el.contains(from)) return;
    if (!surface.from || !up.includes(surface)) surface.from = from;
  });
  el.addEventListener("focusout", ({ relatedTarget: to }) => {
    if (!inOwnChange()) surface.holds = to instanceof Node && el.contains(to);
  });
  if (dialog) startDialog(surface, dialog);
}

function startDialog(surface: Surface, dialog: HTMLDialogElement): void {
  ensureStyleNode("kumiki-modal", MODAL_CSS);
  // The browser may ask to close it, as for the back gesture of a phone. The program closes it.
  dialog.addEventListener("cancel", (e) => {
    if (e.target !== dialog) return;
    e.preventDefault();
    surface.closing()?.();
  });
  dialog.addEventListener("close", (e) => {
    if (e.target === dialog && surface.open) followSoon();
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
    asOwnChange(() => hide(surface.dialog));
  }
  followSoon();
}

// Not every DOM an app is tested in has the two methods.
function show(el: HTMLDialogElement): void {
  if (el.showModal) el.showModal();
  else el.open = true;
}

function hide(el: HTMLDialogElement | undefined): void {
  if (!el?.open) return;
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
    if (isSeen(surface) && surface.dialog?.open !== false) continue;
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
  holdPage(uppermostModal() !== undefined);
}

/** Has the page let go again, while it is held where it is scrolled to. */
let letGo: (() => void) | undefined;

function holdPage(hold: boolean): void {
  if (hold === (letGo !== undefined)) return;
  if (!hold) {
    letGo?.();
    letGo = undefined;
    return;
  }
  const { body, documentElement: html } = document;
  // The one of the two whose `overflow` is the window's.
  const own = getComputedStyle(html).overflow;
  const scroller = own && own !== "visible" ? html : body;
  const { overflow } = scroller.style;
  const { scrollbarGutter } = html.style;
  // Another copy of the runtime on the page has it held already, and lets it go.
  const holds = overflow !== "hidden";
  if (holds) {
    // So that nothing moves as the scrollbar goes.
    if (window.innerWidth > html.clientWidth) html.style.scrollbarGutter = "stable";
    scroller.style.overflow = "hidden";
  }
  letGo = () => {
    if (!holds) return;
    scroller.style.overflow = overflow;
    html.style.scrollbarGutter = scrollbarGutter;
  };
}

/** Brings the surface up. `last` is what the one drawn again as this one took the focus from. */
function bringUp(surface: Surface, last: HTMLElement | undefined): void {
  const { el, dialog } = surface;
  asked.delete(surface);
  if (up.includes(surface)) return;
  const active = focusedBy(el);
  const isIn = active && el.contains(active);
  surface.from = (isIn ? surface.from : active) ?? last;
  if (up.length === 0) watchPage();
  up.push(surface);
  watch(el);
  if (!dialog) return;
  // Before the browser does as the dialog goes up, since it would scroll to the control it focuses,
  // past the start of what does not fit the window.
  if (!isIn) focusFirstIn(el);
  const held = focusedBy(el);
  if (!held || !el.contains(held)) {
    // Another dialog is over it until it is up.
    show(dialog);
    if (!el.contains(activeIn(el))) focusFirstIn(el);
  } else {
    asOwnChange(() => {
      show(dialog);
      if (activeIn(el) !== held) held.focus({ preventScroll: true });
    });
  }
  if (!isIn && !activeIn(el)?.hasAttribute("autofocus")) el.scrollTop = 0;
}

/** What has the focus in the document or shadow root of `node`, if anything has. */
function focusedBy(node: Node): HTMLElement | undefined {
  const active = activeIn(node);
  return active instanceof HTMLElement && active !== document.body ? active : undefined;
}

const CONTROLS =
  "a[href], audio[controls], button, input, select, summary, textarea, video[controls], [contenteditable], [tabindex]";

/** Focuses the first control in `el` that takes the focus, or else `el` itself. */
function focusFirstIn(el: HTMLElement): void {
  const controls = ["[autofocus]", CONTROLS].flatMap((which) => [
    ...el.querySelectorAll<HTMLElement>(which),
  ]);
  for (const control of controls) {
    if (control.matches(":disabled") || !isDisplayed(control)) continue;
    control.focus({ preventScroll: true });
    if (activeIn(el) === control) return;
  }
  el.focus();
}

function takeDown(surface: Surface): void {
  const { el, dialog, from, holds } = surface;
  up.splice(up.indexOf(surface), 1);
  if (surface.open) asked.add(surface);
  surface.from = undefined;
  surface.holds = false;
  if (up.length === 0) leavePage();
  asOwnChange(() => {
    hide(dialog);
    const back = from?.isConnected ? from : from?.id && document.getElementById(from.id);
    if (!back || !(dialog || holds)) return;
    const active = focusedBy(back);
    if (!active || el.contains(active)) back.focus({ preventScroll: true });
  });
  for (const above of el.querySelectorAll(`:scope > ${ABOVE}`)) {
    (HOMES.get(above) ?? document.body).append(above);
  }
}

const uppermostModal = (): Surface | undefined => up.filter(({ dialog }) => dialog).at(-1);

/** Keeps what is above any dialog in the uppermost one, where alone the user can reach it. */
function seatAbove(): void {
  const top = uppermostModal()?.el;
  if (!top) return;
  for (const el of document.querySelectorAll(ABOVE)) {
    const { parentElement: at } = el;
    if (at === top) continue;
    if (at && !SURFACES.has(at)) HOMES.set(el, at);
    top.append(el);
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
  document.addEventListener("pointerdown", notePress, { capture: true });
  document.addEventListener("pointerup", notePress, { capture: true });
  document.addEventListener("keydown", noteReached, { capture: true });
  document.addEventListener("click", noteReached, { capture: true });
  document.addEventListener("keydown", closeOnEscape);
  document.addEventListener("click", closeOnOutside);
  // Safari on a phone makes a click of a tap only where something up to the body hears clicks.
  for (const el of document.body.children) el.addEventListener("click", hear);
}

function leavePage(): void {
  watcher?.disconnect();
  document.removeEventListener("toggle", followSoon, { capture: true });
  document.removeEventListener("pointerdown", notePress, { capture: true });
  document.removeEventListener("pointerup", notePress, { capture: true });
  document.removeEventListener("keydown", noteReached, { capture: true });
  document.removeEventListener("click", noteReached, { capture: true });
  document.removeEventListener("keydown", closeOnEscape);
  document.removeEventListener("click", closeOnOutside);
  for (const el of document.body.children) el.removeEventListener("click", hear);
  pressed = [];
}

const hear = (): void => {};

type Path = readonly EventTarget[];

/** Where the pointer went down, and where it came up. */
let pressed: readonly Path[] = [];

function notePress(press: PointerEvent): void {
  const path = press.composedPath();
  pressed = press.type === "pointerdown" ? [path] : [...pressed, path];
}

/** An event, and the surfaces it could reach before a reducer on it ran, the uppermost first. */
let reached: { event: Event; surfaces: readonly Surface[] } | undefined;

function noteReached(event: Event): void {
  const modal = uppermostModal();
  // The page's own dialog, a `confirm` or a toast, which takes the event itself.
  const other = event
    .composedPath()
    .find((at) => at instanceof Element && at.matches(`dialog, ${ABOVE}`) && !SURFACES.has(at));
  const asks = event.type === "keydown" && document.querySelector("[data-kumiki-confirm]");
  const reaches = ({ el }: Surface): boolean =>
    !asks && (!modal || modal.el.contains(el)) && (!other || (other as Element).contains(el));
  reached = { event, surfaces: up.filter(reaches).reverse() };
}

const reachedBy = (event: Event): readonly Surface[] =>
  reached?.event === event ? reached.surfaces : [];

function closeOnEscape(key: KeyboardEvent): void {
  if (key.key !== "Escape" || key.isComposing || key.defaultPrevented) return;
  const surface = reachedBy(key).find(({ dialog, closing }) => dialog || closing());
  if (!surface) return;
  // The browser would close the dialog itself, if not at once then on the next press.
  key.preventDefault();
  if (surface.open && !key.repeat) surface.closing()?.();
}

/**
 * Asks each surface the click is outside of to close, and a modal on whose backdrop alone it is. A
 * press that began or ended in one, as when a text is selected, is a click on what is around both.
 */
function closeOnOutside(click: MouseEvent): void {
  const paths = [click.composedPath(), ...(click.detail > 0 ? pressed : [])];
  let closed = false;
  for (const { el, dialog, closing, open } of reachedBy(click)) {
    if (!open) continue;
    const isOutside = (path: Path): boolean =>
      dialog ? !closed && path[0] === el : !path.includes(el);
    const close = paths.every(isOutside) && closing();
    if (!close) continue;
    closed = true;
    close();
  }
}
