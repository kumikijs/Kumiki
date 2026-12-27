import {
  type AppShape,
  appendStyleNode,
  ensureStyleNode,
  findStyleNode,
  type MotionImpl,
  type TileProps,
} from "./core.ts";
import { ANIMATED, leave, SETTLED, swapChildren } from "./leaving.ts";

/**
 * Each way in starts from what it names and ends at whatever the tile shows by itself, which its own
 * styles and a motion under it decide.
 */
const TRANSITION_CSS = `
@keyframes kumiki-fade { from { opacity: 0 } }
@keyframes kumiki-slide-up { from { transform: translateY(8px); opacity: 0 } }
@keyframes kumiki-slide-down { from { transform: translateY(-8px); opacity: 0 } }
.kumiki-anim { --kumiki-way-in: var(--kumiki-transition) var(--kumiki-transition-time) ease both; --kumiki-transition-time: 300ms; animation: var(--kumiki-way-in); }
.kumiki-anim-fade { --kumiki-transition: kumiki-fade; }
.kumiki-anim-slide-up { --kumiki-transition: kumiki-slide-up; }
.kumiki-anim-slide-down { --kumiki-transition: kumiki-slide-down; }
.kumiki-anim-fast { --kumiki-transition-time: 150ms; }
.kumiki-anim-slow { --kumiki-transition-time: 600ms; }
.kumiki-anim.kumiki-motion, .kumiki-anim[data-kumiki-tile="spinner"] { animation: var(--kumiki-motion), var(--kumiki-way-in); }
:where(.kumiki-anim-slide-up, .kumiki-anim-slide-down):where(a, code, label, span) { display: inline-block; }
`;

/** On every tile with a motion, whichever it is. */
const MOVING = "kumiki-motion";

let settling = false;

/** While on, freshly built animated tiles skip their entry animation (a theme repaint rebuilds them all). */
function setSettling(on: boolean): void {
  settling = on;
}

function settle(el: HTMLElement): void {
  if (settling) el.setAttribute(SETTLED, "");
}

function transitionClasses(props?: TileProps): string[] {
  const t = props?.transition;
  if (typeof t !== "string") return [];
  const d = props?.transition_duration;
  return [ANIMATED, `kumiki-anim-${t}`, ...(typeof d === "string" ? [`kumiki-anim-${d}`] : [])];
}

function applyTransition(el: HTMLElement, props?: TileProps): void {
  const classes = transitionClasses(props);
  if (classes.length === 0) return;
  ensureStyleNode("kumiki-animations", TRANSITION_CSS);
  settle(el);
  el.classList.add(...classes);
}

function patchTransition(
  el: HTMLElement,
  before: TileProps | undefined,
  after: TileProps | undefined,
): void {
  const was = transitionClasses(before);
  const now = transitionClasses(after);
  if (was.join() === now.join()) return;
  el.classList.remove(...was);
  applyTransition(el, after);
  // It is on the page already, so another way in is not one to play.
  if (now.length > 0) el.setAttribute(SETTLED, "");
}

function motionDuration(d: unknown): string {
  if (typeof d === "number") return `${d}ms`;
  if (d === "fast") return "150ms";
  if (d === "slow") return "600ms";
  return "300ms";
}

function motionStopCss(stop: unknown): string {
  const s = (stop ?? {}) as Record<string, unknown>;
  const decls: string[] = [];
  const transform: string[] = [];
  if (typeof s.opacity === "number") decls.push(`opacity: ${s.opacity}`);
  if (typeof s["translate-x"] === "number") transform.push(`translateX(${s["translate-x"]}px)`);
  if (typeof s["translate-y"] === "number") transform.push(`translateY(${s["translate-y"]}px)`);
  if (typeof s.scale === "number") transform.push(`scale(${s.scale})`);
  if (typeof s.rotate === "number") transform.push(`rotate(${s.rotate}deg)`);
  if (transform.length > 0) decls.push(`transform: ${transform.join(" ")}`);
  return decls.join("; ");
}

function motionCss(name: string, spec: unknown): string {
  const s = (spec ?? {}) as Record<string, unknown>;
  const kf = (s.keyframes ?? {}) as Record<string, unknown>;
  const from = motionStopCss(kf.from);
  const to = motionStopCss(kf.to);
  const easing = typeof s.easing === "string" ? s.easing : "ease";
  const iteration =
    s.iteration === "infinite"
      ? "infinite"
      : typeof s.iteration === "number"
        ? String(s.iteration)
        : "1";
  const direction = typeof s.direction === "string" ? s.direction : "normal";
  const cls = `kumiki-motion-${name}`;
  return [
    `@keyframes ${cls} { from { ${from} } to { ${to} } }`,
    `.${cls} { --kumiki-motion: ${cls} ${motionDuration(s.duration)} ${easing} ${iteration} ${direction} both; animation: var(--kumiki-motion); }`,
  ].join("\n");
}

function ensureMotionStyles(app: AppShape): void {
  const motions = app.motions ?? {};
  const rules = Object.entries(motions).map(([name, spec]) => motionCss(name, spec));
  rules.push(
    `@media (prefers-reduced-motion: reduce) { .kumiki-motion, .kumiki-anim { animation: none !important } }`,
    `[${SETTLED}] { animation-delay: -99999s !important }`,
  );
  let style = findStyleNode("kumiki-motions");
  if (!style) {
    style = document.createElement("style");
    style.id = "kumiki-motions";
    appendStyleNode(style);
  }
  style.textContent = rules.join("\n");
}

function applyMotion(el: HTMLElement, props?: TileProps): void {
  if (!props) return;
  const m = props.motion;
  if (typeof m !== "string") return;
  el.classList.add(MOVING, `kumiki-motion-${m}`);
  settle(el);
}

function settleWithin(seat: HTMLElement): void {
  for (const el of [seat, ...seat.querySelectorAll(`.${ANIMATED}, .${MOVING}`)]) {
    if (el.matches(`.${ANIMATED}, .${MOVING}`)) el.setAttribute(SETTLED, "");
  }
}

/** The animations an app's `motion` and `transition` props name. */
export const motion: MotionImpl = {
  ensureStyles: ensureMotionStyles,
  setSettling,
  applyMotion,
  applyTransition,
  patchTransition,
  settle: settleWithin,
  leave,
  swapChildren,
};
