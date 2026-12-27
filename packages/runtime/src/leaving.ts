import {
  forgetRefusedBindsWithin,
  getRenderingApp,
  type LeavingTiles,
  type SeatedTile,
} from "./core.ts";

type Exit = SeatedTile & { readonly animation: Animation };

type Box = { readonly at: DOMRect; readonly width: string; readonly height: string };

/** On a tile drawn past its entry, as a theme switch draws one that was there already. */
export const SETTLED = "data-kumiki-settled";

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
 * The animation `el` comes in with. There is none where the person prefers reduced motion, where
 * `el` is not drawn, or in a DOM without animations.
 */
function transitionOf(el: HTMLElement): Animation | undefined {
  return el
    .getAnimations?.()
    .find((a) => TRANSITION_KEYFRAMES.test((a as CSSAnimation).animationName));
}

/** The animation that takes `el` out when run backwards, unless nothing of `el` has shown yet. */
export function exitOf(el: HTMLElement): Animation | undefined {
  const animation = transitionOf(el);
  const shown = el.hasAttribute(SETTLED) || Number(animation?.currentTime) > 0;
  return shown ? animation : undefined;
}

export function leave(host: Element, gone: readonly SeatedTile[], entering: boolean): LeavingTiles {
  const exits = gone.flatMap((tile) => {
    const animation = exitOf(tile.el);
    return animation ? [{ ...tile, animation, box: entering ? boxOf(tile.seat) : undefined }] : [];
  });
  return {
    holds: (seat) => exits.some((exit) => exit.seat === seat),
    play(entered) {
      const playing = PLAYING.get(host) ?? new Set();
      for (const tile of entered) comeBack(tile, playing);
      if (exits.length === 0) return;
      PLAYING.set(host, playing);
      for (const exit of exits) playing.add(exit);
      const leavers = new Set<Element | null>([...playing].map(({ seat }) => seat));
      const newcomers = new Set<Element | null>(entered.map(({ seat }) => seat));
      for (const exit of exits) {
        retire(exit.seat);
        let next = exit.seat.nextElementSibling;
        while (leavers.has(next)) next = next?.nextElementSibling ?? null;
        if (exit.box && newcomers.has(next)) pin(exit.seat, exit.box);
        playOut(exit, playing);
      }
    },
  };
}

/** A tile that returns before it is out goes on from what it still showed, in its new element. */
function comeBack({ name, el }: SeatedTile, playing: Set<Exit>): void {
  for (const exit of playing) {
    if (exit.name !== name) continue;
    const { currentTime } = exit.animation;
    remove(exit, playing);
    const animation = transitionOf(el);
    if (animation) animation.currentTime = currentTime;
  }
}

/** Leaves `seat` to be seen and nothing more: no input, no focus, no name another element has. */
function retire(seat: HTMLElement): void {
  const app = getRenderingApp();
  if (app) forgetRefusedBindsWithin(app, seat);
  for (const type of TILE_EVENTS) {
    seat.addEventListener(type, (e) => e.stopImmediatePropagation(), { capture: true });
  }
  seat.inert = true;
  seat.setAttribute("aria-hidden", "true");
  for (const el of [seat, ...seat.querySelectorAll("*")]) {
    if (!(el instanceof HTMLElement)) continue;
    el.removeAttribute("id");
    delete el.dataset.kumikiBind;
    // Of no form, so none waits for it, sends it, or has its radios unchecked by it.
    if ("form" in el) el.setAttribute("form", "");
    if (el instanceof HTMLInputElement && el.type === "radio") el.removeAttribute("name");
  }
}

function boxOf(seat: HTMLElement): Box | undefined {
  const { position, display, width, height } = getComputedStyle(seat);
  const placed = position === "absolute" || position === "fixed" || display.startsWith("table-");
  return placed ? undefined : { at: seat.getBoundingClientRect(), width, height };
}

/** Keeps `seat` where it was while the tile that takes its place is laid out there. */
function pin(seat: HTMLElement, { at, width, height }: Box): void {
  const { style } = seat;
  style.position = "absolute";
  style.inset = "0 auto auto 0";
  style.margin = "0";
  style.width = width;
  style.height = height;
  const now = seat.getBoundingClientRect();
  style.top = `${at.top - now.top}px`;
  style.left = `${at.left - now.left}px`;
}

function playOut(exit: Exit, playing: Set<Exit>): void {
  const { el, animation } = exit;
  if (el.hasAttribute(SETTLED)) {
    el.removeAttribute(SETTLED);
    // Its delay, long past until now, takes effect when the style is read.
    el.getAnimations();
    animation.finish();
  }
  animation.reverse();
  const out = (): void => remove(exit, playing);
  animation.finished.then(out, out);
}

function remove(exit: Exit, playing: Set<Exit>): void {
  playing.delete(exit);
  exit.seat.remove();
}
