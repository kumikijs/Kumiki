import { ABOVE, LEAVING } from "./core.ts";

/** A `modal`, or what a `confirm` asks in. */
type Surface = {
  readonly el: HTMLDialogElement;
  readonly onClose: () => void;
  open: boolean;
  /** What had the focus before this. */
  from: Opener | undefined;
};

/** A control, and the document or shadow root to look for the one drawn since with its `id`. */
type Opener = { readonly el: HTMLElement; readonly root: Document | ShadowRoot };

const SURFACES = new WeakMap<Element, Surface>();

/** Those the user sees. */
const up = new Set<Surface>();

/** Those a program has opened that are not up yet, or not seen where they stand. */
const asked = new Set<Surface>();

/** Those that were up as the first of `asked` was drawn, in the order of the document. */
let before: Surface[] | undefined;

type Page = Document & { kumikiDialogs?: HTMLDialogElement[] };

/**
 * The dialogs that are up on the page, the uppermost last. The document has them, since each copy of
 * the runtime on a page puts up its own.
 */
function dialogs(): HTMLDialogElement[] {
  const page: Page = document;
  page.kumikiDialogs ??= [];
  return page.kumikiDialogs;
}

/** Whether the user is to answer in `el` before anything else. */
const isAsking = (el: HTMLElement): boolean => el.matches("[data-kumiki-confirm]");

/** Takes `el` for a surface, which {@link openSurface} opens and closes. `onClose` hears of Escape. */
export function startSurface(el: HTMLDialogElement, onClose: () => void): void {
  const surface: Surface = { el, onClose, open: false, from: undefined };
  SURFACES.set(el, surface);
  listenToPage();
  queueMicrotask(() => listenForLeft(el.getRootNode()));
  // A control in it with `auto-focus` has the focus before the surface is up.
  el.addEventListener("focusin", ({ relatedTarget: from }) => {
    if (!up.has(surface) && from instanceof HTMLElement && !el.contains(from)) {
      surface.from = openerAt(from);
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
    before ??= inDocumentOrder(up);
    asked.add(surface);
    resized?.observe(el);
  } else {
    asked.delete(surface);
    resized?.unobserve(el);
    // At once, so that what the same render brings on screen can take the focus.
    putDown(surface.el);
  }
  followSoon();
}

/** Whether the DOM says which of its dialogs are modal, which not every one an app is tested in does. */
let tellsModal = false;

function show(el: HTMLDialogElement): void {
  if (el.showModal) el.showModal();
  else el.open = true;
  tellsModal = el.matches(":modal");
}

function hide(el: HTMLDialogElement): void {
  if (!el.open) return;
  if (el.close) el.close();
  else el.open = false;
}

/** A dialog that is moved in the page has its `open` still, and is not over the page any more. */
const isModal = (el: HTMLDialogElement): boolean =>
  el.open && (!tellsModal || el.matches(":modal"));

/** Tells of a surface that comes into the page later, or that something around it hides or shows. */
const resized =
  typeof ResizeObserver === "undefined"
    ? undefined
    : new ResizeObserver((entries) => {
        for (const { target } of entries) {
          const surface = SURFACES.get(target);
          if (!surface?.open || isSeen(surface) === up.has(surface)) continue;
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

const isSeen = ({ el, open }: Surface): boolean =>
  // A modal dialog is seen whatever `visibility` it stands in.
  open && !isGone(el) && isDisplayed(el) && isDisplayed(el.parentElement ?? el, true);

function isDisplayed(el: HTMLElement, visibilityProperty = false): boolean {
  if (el.checkVisibility) return el.checkVisibility({ visibilityProperty });
  for (let at: HTMLElement | null = el; at; at = at.parentElement) {
    if (at.style.display === "none") return false;
  }
  return true;
}

const inDocumentOrder = (surfaces: Iterable<Surface>): Surface[] =>
  [...surfaces].sort((a, b) =>
    a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );

/** Takes down the surfaces that are no longer seen, and brings up those that are now. */
function follow(): void {
  const down = [...up].filter((surface) => !isSeen(surface));
  // One inside another comes up over it.
  const fresh = inDocumentOrder(asked).filter(isSeen);
  const redrawn = (before ?? []).filter((surface) => surface.open && down.includes(surface));
  const isRedrawn = redrawn.length === fresh.length;
  const closed = isRedrawn ? down.filter((surface) => !redrawn.includes(surface)) : down;
  before = undefined;
  const user = focused() ?? left;
  const last = user ? openerAt(user) : lastFrom(closed);
  for (const [i, surface] of fresh.entries()) {
    asked.delete(surface);
    up.add(surface);
    const was = isRedrawn && redrawn[i];
    if (was) takeOver(surface, was);
    else bringUp(surface, last);
  }
  for (const surface of down) takeDown(surface);
  for (const surface of closed) for (const other of up) leaveFrom(other, surface);
  for (const surface of asked) if (!surface.el.isConnected) asked.delete(surface);
  if (up.size + asked.size > 0) watchPage();
  else leavePage();
  seatAbove();
  raise();
  if (closed.length > 0) giveBack(closed);
}

/** Has the surface, which a render drew for `was`, stand where that stood. */
function takeOver(surface: Surface, was: Surface): void {
  surface.from = was.from;
  dialogs().splice(dialogs().indexOf(was.el), 1, surface.el);
}

function bringUp(surface: Surface, last: Opener | undefined): void {
  const { el } = surface;
  if (last && !el.contains(last.el)) surface.from = last;
  const over = isAsking(el) ? -1 : dialogs().findIndex(isAsking);
  dialogs().splice(over === -1 ? dialogs().length : over, 0, el);
}

function takeDown(surface: Surface): void {
  const { el } = surface;
  up.delete(surface);
  if (surface.open) asked.add(surface);
  const at = dialogs().indexOf(el);
  if (at !== -1) dialogs().splice(at, 1);
  putDown(el);
  document.body.append(...aboveIn(el));
}

/** Has `other` give the focus to what `closed` would have given it to, where it had it from that. */
function leaveFrom(other: Surface, closed: Surface): void {
  if (other.from && closed.el.contains(other.from.el)) other.from = closed.from;
}

/** What the user was in before any of `closed`, one of which may have opened from another. */
function lastFrom(closed: readonly Surface[]): Opener | undefined {
  let from = closed.at(-1)?.from;
  for (const { el, from: earlier } of [...closed].reverse()) {
    if (from && el.contains(from.el)) from = earlier;
  }
  return from;
}

/** Closes `el`, for which a browser gives the focus back itself. */
function putDown(el: HTMLDialogElement): void {
  const user = focused();
  quietly([el], () => hide(el));
  if (focused() !== user) endKey();
}

/**
 * Puts the dialogs over the page in their order, where one is not, and the user in the uppermost:
 * where they were in it, or else in its first control.
 */
function raise(): void {
  const stack = dialogs().filter((el) => el.isConnected);
  const lowest = stack.findIndex((el) => !isModal(el));
  const top = stack.at(-1);
  if (lowest === -1 || !top) return;
  const user = focused();
  const held = user && top.contains(user) ? user : undefined;
  // The user leaves it here, before any of the dialogs takes the focus on its way up.
  if (!held) user?.blur();
  quietly(stack, () => {
    for (const el of stack.slice(lowest)) {
      hide(el);
      show(el);
    }
    if (held) held.focus({ preventScroll: true });
    else focused()?.blur();
  });
  if (!held) takeFocus(top);
}

/** Gives the focus back to what had it before `closed`, unless something has it by now. */
function giveBack(closed: readonly Surface[]): void {
  const user = focused();
  if (user && isDisplayed(user)) return;
  const from = lastFrom(closed);
  const back = from && drawnFor(from);
  // Safari learns that the page is not behind a dialog any more as it is asked what it displays.
  if (back && isDisplayed(back)) quietly([back], () => back.focus({ preventScroll: true }));
  const top = dialogs().at(-1);
  if (top && !focused()) takeFocus(top);
  endKey();
}

function openerAt(el: HTMLElement): Opener {
  const root = el.getRootNode();
  return { el, root: root instanceof ShadowRoot ? root : document };
}

const drawnFor = ({ el, root }: Opener): HTMLElement | null =>
  el.isConnected || !el.id ? el : root.getElementById(el.id);

/** What has the focus, in whichever shadow root, if anything has. */
function focused(): HTMLElement | undefined {
  let active = document.activeElement;
  for (let inner = active; inner; inner = activeUnder(inner)) active = inner;
  return active instanceof HTMLElement && active !== document.body ? active : undefined;
}

function activeUnder(host: Element): Element | null {
  const isUnder = (root: Node): root is ShadowRoot =>
    root instanceof ShadowRoot && root.host === host;
  // A closed root is known by what is in it alone.
  const roots = [...up, ...asked].map(({ el }) => el.getRootNode());
  return (host.shadowRoot ?? roots.find(isUnder))?.activeElement ?? null;
}

const CONTROLS =
  "a[href], audio[controls], button, input, select, summary, textarea, video[controls], [contenteditable], [tabindex]";

/** Focuses the first control in `el` that takes the focus, or else `el` itself. */
function takeFocus(el: HTMLElement): void {
  const controls = ["[autofocus]", CONTROLS].flatMap((which) => [
    ...el.querySelectorAll<HTMLElement>(which),
  ]);
  for (const control of [...controls, el]) {
    if (control.matches(`:disabled, [${ABOVE}] *`) || !isDisplayed(control)) continue;
    control.focus({ preventScroll: true });
    if (focused() === control) break;
  }
  endKey();
}

const MOVES = ["focus", "blur", "focusin", "focusout", "change"];

/**
 * Runs `change`, in which dialogs go down and up around a user who stays where they are. A browser
 * tells of each place the focus is in meanwhile, and nobody is to hear of those.
 */
function quietly(els: readonly HTMLElement[], change: () => void): void {
  // What moves inside a shadow root is told of there alone.
  const targets = new Set<EventTarget>([window, ...els.map((el) => el.getRootNode())]);
  const hush = (e: Event): void => e.stopImmediatePropagation();
  const each = (tell: (target: EventTarget, type: string) => void): void => {
    for (const target of targets) for (const type of MOVES) tell(target, type);
  };
  each((target, type) => target.addEventListener(type, hush, true));
  try {
    change();
  } finally {
    each((target, type) => target.removeEventListener(type, hush, true));
  }
}

const aboveIn = (el: Element): Element[] => [...el.querySelectorAll(`:scope > [${ABOVE}]`)];

/** Keeps what is above any dialog in the uppermost one, where alone the user can reach it. */
function seatAbove(): void {
  const top = dialogs().at(-1);
  if (!top) return;
  const above = [...document.querySelectorAll(`[${ABOVE}]`), ...dialogs().flatMap(aboveIn)];
  for (const el of new Set(above)) if (el.parentElement !== top) top.append(el);
}

/** Tells of a surface that leaves the page, moves in it or is hidden, and of what comes above it. */
const watcher =
  typeof MutationObserver === "undefined"
    ? undefined
    : new MutationObserver(() => {
        const isSettled = [...up].every((surface) => isSeen(surface) && isModal(surface.el));
        if (isSettled && ![...asked].some(isSeen)) seatAbove();
        else follow();
      });

const WATCHED = { childList: true, subtree: true, attributeFilter: [LEAVING, "class", "style"] };

const watched = new Set<Node>();

function watchPage(): void {
  for (const node of [document, ...[...up, ...asked].map(({ el }) => el.getRootNode())]) {
    if (watched.has(node)) continue;
    watched.add(node);
    watcher?.observe(node, WATCHED);
    // A `<details>` that closes leaves what is in it its size.
    node.addEventListener("toggle", followSoon, { capture: true });
  }
}

function leavePage(): void {
  watcher?.disconnect();
  for (const node of watched) node.removeEventListener("toggle", followSoon, { capture: true });
  watched.clear();
}

/** The control the focus has just left, before anything else has it. */
let left: HTMLElement | undefined;

/** The last key as it went down, and the surface it was for before a reducer on it ran. */
let pressed: { readonly key: KeyboardEvent; readonly surface: Surface | undefined } | undefined;

let listening = false;

function listenToPage(): void {
  if (listening) return;
  listening = true;
  listenForLeft(document);
  document.addEventListener("keydown", notePressed, { capture: true });
  document.addEventListener("keydown", closeOnEscape);
}

/** A shadow root tells nobody around it of a move from one control in it to another. */
function listenForLeft(root: Node): void {
  root.addEventListener("blur", noteLeft, { capture: true });
}

function noteLeft(e: Event): void {
  const [el] = e.composedPath();
  if (!(el instanceof HTMLElement)) return;
  left = el;
  setTimeout(() => {
    if (left === el) left = undefined;
  });
}

function notePressed(key: KeyboardEvent): void {
  // A dialog of the page's own is over the surfaces and takes the key itself.
  const other = key
    .composedPath()
    .some((at) => at instanceof HTMLDialogElement && !SURFACES.has(at));
  const surface = [...up].find(({ el }) => el === dialogs().at(-1));
  pressed = { key, surface: other ? undefined : surface };
}

/** Keeps the rest of a key press from the control that has got the focus while the key went down. */
function endKey(): void {
  pressed?.key.preventDefault();
}

function closeOnEscape(key: KeyboardEvent): void {
  if (key.key !== "Escape" || key.isComposing || key.defaultPrevented) return;
  if (pressed?.key !== key || !pressed.surface) return;
  const { surface } = pressed;
  // The browser would close the dialog itself, if not at once then on the next press.
  key.preventDefault();
  if (surface.open && !key.repeat) surface.onClose();
}
