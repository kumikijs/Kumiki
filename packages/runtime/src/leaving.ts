import {
  type DrawnTile,
  forgetRefusedBindsWithin,
  getRenderingApp,
  hostIn,
  LEAVING,
  type LeavingTiles,
  ownName,
  replaceDrawn,
  type SeatedTile,
  seatOf,
  seatsIn,
} from "./core.ts";

type Exit = SeatedTile & { readonly animation: Animation };

type Box = { readonly at: DOMRect; readonly width: string; readonly height: string };

/** On a tile drawn past its entry, as a theme switch draws one that was there already. */
export const SETTLED = "data-kumiki-settled";

/** On every tile with a transition, whichever it is. */
export const ANIMATED = "kumiki-anim";

/** The keyframes a `transition` plays, as against a `motion`'s or the page's own. */
const TRANSITION_KEYFRAMES = /^kumiki-(fade|slide-up|slide-down)$/;

/** Every event a tile listens for, none of which a leaving one answers. */
const TILE_EVENTS = [
  "blur",
  "change",
  "click",
  "compositionend",
  "focus",
  "input",
  "keydown",
  "mouseenter",
  "submit",
];

/** The tiles still playing out in each parent. */
const PLAYING = new WeakMap<Element, Set<Exit>>();

/**
 * The animation each tile in `host` comes in with. There is none where the person prefers reduced
 * motion, where a tile is not drawn, or in a DOM without animations. Read at once for all, since
 * the browser goes through every animation on the page for each element asked.
 */
function transitionsIn(host: Element): Map<Element, Animation> {
  const found = new Map<Element, Animation>();
  for (const animation of host.getAnimations?.({ subtree: true }) ?? []) {
    if (!TRANSITION_KEYFRAMES.test((animation as CSSAnimation).animationName)) continue;
    const { target } = animation.effect as KeyframeEffect;
    if (target) found.set(target, animation);
  }
  return found;
}

/** Whether anything of `el` has shown yet, which going out takes back. */
const hasShown = (el: HTMLElement, animation: Animation): boolean =>
  el.hasAttribute(SETTLED) || Number(animation.currentTime) > 0;

export function leave(host: Element, gone: readonly SeatedTile[], replaced: boolean): LeavingTiles {
  const animated = gone.filter(({ el }) => el.classList.contains(ANIMATED));
  const running = animated.length > 0 ? transitionsIn(host) : new Map<Element, Animation>();
  const exits = animated.flatMap((tile): Exit[] => {
    const animation = running.get(tile.el);
    return animation && hasShown(tile.el, animation) ? [{ ...tile, animation }] : [];
  });
  const playing = PLAYING.get(host) ?? new Set<Exit>();
  const earlier = [...playing];
  for (const exit of exits) playing.add(exit);
  if (playing.size > 0) PLAYING.set(host, playing);
  const boxes = new Map(replaced ? [...playing].map(({ seat }) => [seat, boxOf(seat)]) : []);
  // Before anything comes in, so that no radio does into the group of one that leaves.
  for (const { seat } of exits) retire(seat);
  return {
    holds: (node) => (node as Partial<HTMLElement>).hasAttribute?.(LEAVING) ?? false,
    play(entered, taking) {
      comeBack(host, entered, earlier, playing);
      pinUnder(taking, boxes);
      playOut(exits, playing);
    },
  };
}

export function swapChildren(from: DrawnTile, to: DrawnTile): void {
  const host = hostIn(from.el);
  const freshHost = hostIn(to.el);
  if (!host || !freshHost) {
    replaceDrawn(from.el, to.el.childNodes);
    return;
  }
  const gone = seatedIn(from, host);
  const entered = seatedIn(to, freshHost);
  // What its renderer draws around the children, and may draw instead of them.
  const drawn = [...freshHost.childNodes];
  const around =
    host.childNodes.length - gone.length - host.querySelectorAll(`:scope > [${LEAVING}]`).length;
  const first = entered[0]
    ? drawn.indexOf(entered[0].seat)
    : drawn.length > around
      ? 0
      : drawn.length;
  const taking = drawn.slice(first);
  const leaving = leave(host, gone, taking.length > 0);
  if (![...host.childNodes].some(leaving.holds)) {
    replaceDrawn(from.el, to.el.childNodes);
  } else {
    for (const node of [...host.childNodes]) if (!leaving.holds(node)) node.remove();
    host.prepend(...drawn.slice(0, first));
    host.append(...taking);
  }
  leaving.play(entered, taking);
}

/** The children of a tile that stand in `host`, as far as its renderer has drawn them. */
function seatedIn({ el, children, map }: DrawnTile, host: Element): SeatedTile[] {
  const seats = seatsIn(el);
  return children.flatMap((child) => {
    const childEl = child && map.get(child);
    const seat = childEl && seatOf(childEl, host, seats);
    return seat ? [{ name: ownName(child), el: childEl, seat }] : [];
  });
}

/** A tile that returns before it is out goes on from what it still showed, in its new element. */
function comeBack(
  host: Element,
  entered: readonly SeatedTile[],
  earlier: readonly Exit[],
  playing: Set<Exit>,
): void {
  if (earlier.length === 0) return;
  const back = new Map(entered.map(({ name, el }) => [name, el]));
  const reached = earlier.flatMap((exit) => {
    const el = back.get(exit.name);
    if (!el) return [];
    const { currentTime } = exit.animation;
    remove(exit, playing);
    return [{ el, currentTime }];
  });
  if (reached.length === 0) return;
  const running = transitionsIn(host);
  for (const { el, currentTime } of reached) {
    const animation = running.get(el);
    // One that is off the page already has reached no time.
    if (animation && currentTime !== null) animation.currentTime = currentTime;
  }
}

/** Leaves `seat` to be seen and nothing more: no input, no focus, no name another element has. */
function retire(seat: HTMLElement): void {
  const app = getRenderingApp();
  if (app) forgetRefusedBindsWithin(app, seat);
  for (const type of TILE_EVENTS) {
    seat.addEventListener(type, (e) => e.stopImmediatePropagation(), { capture: true });
  }
  seat.setAttribute(LEAVING, "");
  seat.inert = true;
  seat.setAttribute("aria-hidden", "true");
  for (const el of [seat, ...seat.querySelectorAll("*")]) {
    if (!(el instanceof HTMLElement)) continue;
    el.removeAttribute("id");
    delete el.dataset.kumikiBind;
    // Out of its group before its form: a radio with a name joins the group that is in no form,
    // and unchecks the one that is chosen there.
    if (el instanceof HTMLInputElement && el.type === "radio") el.removeAttribute("name");
    // Of no form, so none waits for it or sends it.
    if ("form" in el) el.setAttribute("form", "");
  }
}

function boxOf(seat: HTMLElement): Box | undefined {
  const { position, display, width, height } = getComputedStyle(seat);
  const placed = position === "absolute" || position === "fixed" || display.startsWith("table-");
  return placed ? undefined : { at: seat.getBoundingClientRect(), width, height };
}

/** Keeps each leaving tile that stood where a node `taking` a place now does where it was. */
function pinUnder(taking: readonly Node[], boxes: Map<HTMLElement, Box | undefined>): void {
  const pinned: { seat: HTMLElement; at: DOMRect }[] = [];
  for (const node of taking) {
    let seat = node.previousSibling as HTMLElement | null;
    while (seat && boxes.has(seat)) {
      const box = boxes.get(seat);
      if (box) {
        const { style } = seat;
        style.position = "absolute";
        style.inset = "0 auto auto 0";
        style.margin = "0";
        style.width = box.width;
        style.height = box.height;
        pinned.push({ seat, at: box.at });
      }
      seat = seat.previousSibling as HTMLElement | null;
    }
  }
  // Read before any of them moves, so that the page is laid out once.
  const moves = pinned.map(({ seat, at }) => {
    const now = seat.getBoundingClientRect();
    return { seat, top: at.top - now.top, left: at.left - now.left };
  });
  for (const { seat, top, left } of moves) {
    seat.style.top = `${top}px`;
    seat.style.left = `${left}px`;
  }
}

function playOut(exits: readonly Exit[], playing: Set<Exit>): void {
  const settled = exits.filter(({ el }) => el.hasAttribute(SETTLED));
  for (const { el } of settled) el.removeAttribute(SETTLED);
  // The delay of these, long past until now, takes effect when a style is read.
  if (settled[0]) getComputedStyle(settled[0].el).animationDelay;
  for (const { animation } of settled) animation.finish();
  for (const exit of exits) {
    exit.animation.reverse();
    const out = (): void => remove(exit, playing);
    exit.animation.finished.then(out, out);
    whenUp(exit.animation, out);
  }
}

/** Tells of the end by a timer too, since a busy browser may draw no frame that would tell of it. */
function whenUp(animation: Animation, out: () => void): void {
  setTimeout(() => {
    if (animation.playState === "finished") out();
    else if (animation.playState === "running") whenUp(animation, out);
  }, Number(animation.currentTime) + 100);
}

function remove(exit: Exit, playing: Set<Exit>): void {
  playing.delete(exit);
  exit.seat.remove();
}
