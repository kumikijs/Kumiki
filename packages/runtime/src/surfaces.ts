import { ABOVE, getRenderingApp, LEAVING } from "./core.ts";

/** A `modal`, a `drawer`, a `popover`, or what a `confirm` asks in. */
type Surface = {
  readonly el: HTMLElement;
  /** The element of one that keeps the user from the page behind it. */
  readonly dialog: HTMLDialogElement | undefined;
  /** What the user asking to close it runs, where the program has given it something. */
  readonly closing: () => (() => void) | undefined;
  /** Whether the program has it open. */
  open: boolean;
  /** What had the focus before this. */
  from: Opener | undefined;
  /** Whether the user is in it, or was as a render took it off the page. */
  holds: boolean;
};

/** A control, and the document or shadow root to look for the one drawn since with its `id`. */
type Opener = { readonly el: HTMLElement; readonly root: Document | ShadowRoot };

const SURFACES = new WeakMap<Element, Surface>();

/** Those a program has opened that are not up yet, or not seen where they stand. */
const asked = new Set<Surface>();

/** Those that were up as the first of `asked` was drawn, in the order of the document. */
let before: Surface[] | undefined;

type Page = Document & { kumikiSurfaces?: Surface[]; kumikiLetGo?: (() => void) | undefined };

/**
 * The surfaces the user sees, the uppermost last. The document has them, since each copy of the
 * runtime on a page brings up its own.
 */
function up(): Surface[] {
  const page: Page = document;
  page.kumikiSurfaces ??= [];
  return page.kumikiSurfaces;
}

const isOwn = (surface: Surface): boolean => SURFACES.get(surface.el) === surface;

const dialogs = (): HTMLDialogElement[] => up().flatMap(({ dialog }) => dialog ?? []);

/** Whether the user is to answer in it before anything else. */
const isAsking = ({ el }: Surface): boolean => el.matches("[data-kumiki-confirm]");

/** Takes `el` for a surface, a `<dialog>` for a modal one, which {@link openSurface} opens and closes. */
export function startSurface(el: HTMLElement, closing: Surface["closing"]): void {
  const dialog = el instanceof HTMLDialogElement ? el : undefined;
  const surface: Surface = { el, dialog, closing, open: false, from: undefined, holds: false };
  SURFACES.set(el, surface);
  listenToPage();
  queueMicrotask(() => listenForLeft(el.getRootNode()));
  el.addEventListener("focusin", ({ relatedTarget: from }) => {
    surface.holds = true;
    // A control in it with `auto-focus` has the focus before the surface is up.
    if (surface.from && up().includes(surface)) return;
    if (from instanceof HTMLElement && !el.contains(from)) surface.from = openerAt(from);
  });
  el.addEventListener("focusout", ({ relatedTarget: to }) => {
    if (!getRenderingApp()) surface.holds = to instanceof Node && el.contains(to);
  });
  if (dialog) startDialog(surface, dialog);
}

function startDialog(surface: Surface, dialog: HTMLDialogElement): void {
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
    surface.from = undefined;
    before ??= inDocumentOrder(up().filter(isOwn));
    asked.add(surface);
    resized?.observe(el);
  } else {
    asked.delete(surface);
    resized?.unobserve(el);
    // At once, so that what the same render brings on screen can take the focus.
    putDown(surface);
  }
  followSoon();
}

/** Whether the DOM says which of its dialogs are modal, which not every one an app is tested in does. */
let tellsModal = false;

function show(el: HTMLDialogElement): void {
  withoutFocus(el, () => {
    if (el.showModal) el.showModal();
    else el.open = true;
  });
  tellsModal = el.matches(":modal");
}

/**
 * Runs `show`, as which the browser would focus the first control in `el`, and scroll to it past the
 * start of what does not fit the window.
 */
function withoutFocus(el: HTMLElement, show: () => void): void {
  const inside = [...el.children].filter((child) => !child.hasAttribute("inert"));
  for (const child of inside) child.setAttribute("inert", "");
  show();
  for (const child of inside) child.removeAttribute("inert");
}

function hide(el: HTMLDialogElement): void {
  if (!el.open) return;
  if (el.close) el.close();
  else el.open = false;
}

const isUp = ({ dialog }: Surface): boolean => !dialog || isModal(dialog);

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
          if (!surface?.open || isSeen(surface) === up().includes(surface)) continue;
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
  open && !isGone(el) && isDisplayed(el) && isDisplayed(boxAround(el), true);

/** The nearest element around `el` that has a box, which what the title and content are in has not. */
function boxAround(el: HTMLElement): HTMLElement {
  const around = el.parentElement;
  if (!around) return el;
  return getComputedStyle(around).display === "contents" ? boxAround(around) : around;
}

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
  const down = up().filter((surface) => isOwn(surface) && !isSeen(surface));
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
    const was = isRedrawn && redrawn[i];
    if (was) takeOver(surface, was);
    else bringUp(surface, last);
  }
  for (const surface of down) takeDown(surface);
  for (const surface of closed) for (const other of up()) leaveFrom(other, surface);
  for (const surface of asked) if (!surface.el.isConnected) asked.delete(surface);
  if (up().some(isOwn) || asked.size > 0) watchPage();
  else leavePage();
  seatAbove();
  holdPage(dialogs().length > 0);
  raise();
  if (closed.some(hasUser)) giveBack(closed);
}

/** Has the surface, which a render drew for `was`, stand where that stood. */
function takeOver(surface: Surface, was: Surface): void {
  surface.from = was.from;
  up().splice(up().indexOf(was), 1, surface);
}

/** Keeps the page where it is scrolled to, for as long as a dialog is over it. */
function holdPage(hold: boolean): void {
  const page: Page = document;
  if (!hold) page.kumikiLetGo?.();
  if (hold === !!page.kumikiLetGo) return;
  const { body, documentElement: html } = page;
  // The one of the two whose `overflow` is the window's.
  const own = getComputedStyle(html).overflow;
  const { style } = own && own !== "visible" ? html : body;
  // The first says nothing where the page has set one of the others alone.
  const { overflow, overflowX, overflowY } = style;
  const { scrollbarGutter } = html.style;
  // So that nothing moves as the scrollbar goes.
  if (window.innerWidth > html.clientWidth) html.style.scrollbarGutter = "stable";
  style.overflow = "hidden";
  page.kumikiLetGo = () => {
    page.kumikiLetGo = undefined;
    Object.assign(style, { overflow, overflowX, overflowY });
    html.style.scrollbarGutter = scrollbarGutter;
  };
}

function bringUp(surface: Surface, last: Opener | undefined): void {
  if (last && !surface.el.contains(last.el)) surface.from = last;
  surface.holds = surface.el.contains(focused() ?? null);
  // It is where the user scrolled it to as it was open before.
  if (!surface.holds) surface.el.scrollTop = 0;
  const over = isAsking(surface) ? -1 : up().findIndex(isAsking);
  up().splice(over === -1 ? up().length : over, 0, surface);
}

function takeDown(surface: Surface): void {
  const at = up().indexOf(surface);
  if (at !== -1) up().splice(at, 1);
  if (surface.open) asked.add(surface);
  putDown(surface);
  for (const above of aboveIn(surface.el)) (above.kumikiHome ?? document.body).append(above);
}

/** Has `other` give the focus to what `closed` would have given it to, where it had it from that. */
function leaveFrom(other: Surface, closed: Surface): void {
  if (other.from && closed.el.contains(other.from.el)) other.from = closed.from;
}

/** Whether the user goes where it goes: one that is not modal may close with them elsewhere. */
const hasUser = ({ dialog, holds }: Surface): boolean => !!dialog || holds;

/** What the user was in before any of `closed`, one of which may have opened from another. */
function lastFrom(closed: readonly Surface[]): Opener | undefined {
  const downwards = [...closed].reverse();
  let from = downwards.find(hasUser)?.from;
  for (const { el, from: earlier } of downwards) {
    if (from && el.contains(from.el)) from = earlier;
  }
  return from;
}

/** Closes the dialog of the surface, and leaves it to {@link giveBack} who gets the focus. */
function putDown({ el, dialog }: Surface): void {
  if (!dialog) {
    lower(el);
    return;
  }
  const user = focused();
  quietly([dialog], () => {
    hide(dialog);
    const given = focused();
    if (given === user) return;
    if (user && !dialog.contains(user)) user.focus({ preventScroll: true });
    else given?.blur();
    endKey();
  });
}

/**
 * Puts the dialogs over the page in their order, where one is not, and the user in the uppermost:
 * where they were in it, or else in its first control.
 */
function raise(): void {
  const stack = dialogs().filter((el) => el.isConnected);
  const lowest = stack.findIndex((el) => !isModal(el));
  const top = stack.at(-1);
  if (lowest !== -1 && top) raiseDialogs(stack, lowest, top);
  raisePopovers(top, lowest !== -1);
}

function raiseDialogs(stack: readonly HTMLDialogElement[], lowest: number, top: HTMLElement): void {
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

const isRaised = (el: HTMLElement): boolean => el.matches(":popover-open");

/**
 * Puts the popovers that are placed beside a tile over the page too, for nothing there to cut them off
 * or to cover them. One outside the uppermost dialog stays in the page, which that covers.
 */
function raisePopovers(top: HTMLElement | undefined, isOver: boolean): void {
  // A browser that cannot place one in the window leaves it beside its tile, which needs no script.
  if (!("showPopover" in HTMLElement.prototype && CSS.supports("anchor-scope", "--a"))) return;
  // Another copy of the runtime brings up its own, an earlier version not at all.
  const placed = up().flatMap((surface) => {
    const { el, dialog } = surface;
    return dialog || !el.dataset.placement || !isOwn(surface) ? [] : el;
  });
  const over = placed.filter((el) => el.isConnected && (!top || top.contains(el)));
  const lowest = isOver ? 0 : over.findIndex((el) => !isRaised(el));
  for (const el of placed) if (!over.includes(el)) lower(el);
  if (lowest === -1) return;
  for (const el of over.slice(lowest)) {
    lower(el);
    el.popover = "manual";
    withoutFocus(el, () => el.showPopover());
  }
}

function lower(el: HTMLElement): void {
  el.removeAttribute("popover");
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
  const roots = [...up(), ...asked].map(({ el }) => el.getRootNode());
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
    control.focus({ preventScroll: !control.autofocus });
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
  const user = focused();
  if (user) for (const surface of up()) surface.holds = surface.el.contains(user);
}

/** What is above any dialog, with where it stands while none is up. */
type Above = Element & { kumikiHome?: Element };

const aboveIn = (el: Element): Above[] => [...el.querySelectorAll<Above>(`:scope > [${ABOVE}]`)];

/** Keeps what is above any dialog in the uppermost one, where alone the user can reach it. */
function seatAbove(): void {
  const top = dialogs().at(-1);
  if (!top) return;
  const above = [...document.querySelectorAll<Above>(`[${ABOVE}]`), ...dialogs().flatMap(aboveIn)];
  for (const el of new Set(above)) {
    const at = el.parentElement;
    if (at === top) continue;
    if (at && !(at instanceof HTMLDialogElement)) el.kumikiHome = at;
    top.append(el);
  }
}

/** Tells of a surface that leaves the page, moves in it or is hidden, and of what comes above it. */
const watcher =
  typeof MutationObserver === "undefined"
    ? undefined
    : new MutationObserver(() => {
        const isSettled = up().every(
          (surface) => !isOwn(surface) || (isSeen(surface) && isUp(surface)),
        );
        if (isSettled && ![...asked].some(isSeen)) seatAbove();
        else follow();
      });

const WATCHED = { childList: true, subtree: true, attributeFilter: [LEAVING, "class", "style"] };

const watched = new Set<Node>();

function watchPage(): void {
  for (const node of [
    document,
    ...[...up().filter(isOwn), ...asked].map(({ el }) => el.getRootNode()),
  ]) {
    if (watched.has(node)) continue;
    watched.add(node);
    watcher?.observe(node, WATCHED);
    // A `<details>` that closes leaves what is in it its size.
    node.addEventListener("toggle", followSoon, { capture: true });
  }
  // Safari on a phone makes a click of a tap only where something up to the body hears clicks.
  for (const el of document.body.children) el.addEventListener("click", hear);
}

function leavePage(): void {
  watcher?.disconnect();
  for (const node of watched) node.removeEventListener("toggle", followSoon, { capture: true });
  watched.clear();
  for (const el of document.body.children) el.removeEventListener("click", hear);
}

const hear = (): void => {};

/** The control the focus has just left, before anything else has it. */
let left: HTMLElement | undefined;

let listening = false;

function listenToPage(): void {
  if (listening) return;
  listening = true;
  listenForLeft(document);
  for (const type of ["pointerdown", "pointerup"] as const) {
    document.addEventListener(type, notePress, { capture: true });
  }
  for (const type of ["keydown", "click"] as const) {
    document.addEventListener(type, noteReached, { capture: true });
  }
  document.addEventListener("click", noteLabel, { capture: true });
  document.addEventListener("keydown", closeOnEscape);
  document.addEventListener("click", closeOnOutside);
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

/** Whether the pointer was outside of a surface. */
type Outside = (surface: Surface) => boolean;

/** Where the pointer went down, over which surfaces, and where it came up. */
let pressed:
  | { readonly points: readonly Outside[]; readonly surfaces: readonly Surface[] }
  | undefined;

function notePress(press: PointerEvent): void {
  const point = outsideAt(press);
  if (press.type === "pointerdown") pressed = { points: [point], surfaces: [...up()] };
  else if (pressed) pressed = { ...pressed, points: [...pressed.points, point] };
}

/** Of a dialog, only its own backdrop is outside, which an event is told of as on the dialog itself. */
function outsideAt(e: MouseEvent): Outside {
  const path = e.composedPath();
  const [target] = path;
  // That of a click that no pointer made is nowhere.
  const box =
    target instanceof HTMLDialogElement && (e.type !== "click" || e.detail > 0)
      ? target.getBoundingClientRect()
      : undefined;
  const isInBox =
    !!box &&
    e.clientX >= box.left &&
    e.clientX <= box.right &&
    e.clientY >= box.top &&
    e.clientY <= box.bottom;
  return ({ el, dialog }) => (dialog ? target === el && !isInBox : !path.includes(el));
}

/** An event, and the surfaces it could reach before a reducer on it ran, the uppermost first. */
let reached: { readonly event: Event; readonly surfaces: readonly Surface[] } | undefined;

function noteReached(event: Event): void {
  const modal = dialogs().at(-1);
  // The page's own dialog or a toast, which takes the event itself.
  const other = event
    .composedPath()
    .find((at) => at instanceof Element && at.matches(`dialog, [${ABOVE}]`) && !isSurface(at));
  const reaches = ({ el }: Surface): boolean =>
    (!modal || modal.contains(el)) && (!other || (other as Element).contains(el));
  reached = { event, surfaces: up().filter(reaches).reverse() };
}

const isSurface = (at: Element): boolean => up().some(({ el }) => el === at);

const reachedBy = (event: Event): readonly Surface[] =>
  reached?.event === event ? reached.surfaces : [];

/** Keeps the rest of a key press from the control that has got the focus while the key went down. */
function endKey(): void {
  if (reached?.event.type === "keydown") reached.event.preventDefault();
}

function closeOnEscape(key: KeyboardEvent): void {
  if (key.key !== "Escape" || key.isComposing || key.defaultPrevented) return;
  const surface = reachedBy(key).find(({ dialog, closing }) => dialog || closing());
  if (!surface) return;
  // The browser would close the dialog itself, if not at once then on the next press.
  key.preventDefault();
  if (surface.open && !key.repeat) surface.closing()?.();
}

/** The control of the label that is clicked, which the browser clicks for it next. */
let labelled: EventTarget | null | undefined;

function noteLabel(click: MouseEvent): void {
  const path = click.composedPath();
  if (path[0] === labelled) reached = undefined;
  const label = path.find((at) => at instanceof HTMLLabelElement);
  labelled = path[0] === label?.control ? undefined : label?.control;
  setTimeout(() => {
    labelled = undefined;
  });
}

/**
 * Asks each surface the click is outside of to close, and a modal on whose backdrop alone it is. A
 * press that began or ended in one, as when a text is selected, is a click on what is around both,
 * and one that is up only since the press is not asked.
 */
function closeOnOutside(click: MouseEvent): void {
  const press = click.detail > 0 ? pressed : undefined;
  const points = [outsideAt(click), ...(press?.points ?? [])];
  let closed = false;
  for (const surface of reachedBy(click)) {
    const { dialog, closing, open } = surface;
    if (!open || !isOwn(surface) || isAsking(surface)) continue;
    if (press && !press.surfaces.includes(surface)) continue;
    if (dialog && closed) continue;
    const close = points.every((isOutside) => isOutside(surface)) && closing();
    if (!close) continue;
    closed = true;
    close();
  }
}
