import {
  type AppShape,
  appendStyleNode,
  ensureStyleNode,
  findStyleNode,
  type MotionImpl,
  type TileProps,
} from "./core.ts";
import { exitOf, leave, SETTLED } from "./leaving.ts";

const TRANSITION_CSS = `
@keyframes kumiki-fade { from { opacity: 0 } to { opacity: 1 } }
@keyframes kumiki-slide-up { from { transform: translateY(8px); opacity: 0 } to { transform: translateY(0); opacity: 1 } }
@keyframes kumiki-slide-down { from { transform: translateY(-8px); opacity: 0 } to { transform: translateY(0); opacity: 1 } }
.kumiki-anim { animation-fill-mode: both; animation-timing-function: ease; animation-duration: 300ms; }
.kumiki-anim-fade { animation-name: kumiki-fade; }
.kumiki-anim-slide-up { animation-name: kumiki-slide-up; }
.kumiki-anim-slide-down { animation-name: kumiki-slide-down; }
.kumiki-anim-fast { animation-duration: 150ms; }
.kumiki-anim-normal { animation-duration: 300ms; }
.kumiki-anim-slow { animation-duration: 600ms; }
`;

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
  return [
    "kumiki-anim",
    `kumiki-anim-${t}`,
    ...(typeof d === "string" ? [`kumiki-anim-${d}`] : []),
  ];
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
    `.${cls} { animation-name: ${cls}; animation-duration: ${motionDuration(s.duration)}; animation-timing-function: ${easing}; animation-iteration-count: ${iteration}; animation-direction: ${direction}; animation-fill-mode: both; }`,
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
  el.classList.add("kumiki-motion", `kumiki-motion-${m}`);
  settle(el);
}

/** The animations an app's `motion` and `transition` props name. */
export const motion: MotionImpl = {
  ensureStyles: ensureMotionStyles,
  setSettling,
  applyMotion,
  applyTransition,
  patchTransition,
  playsOut: (el) => exitOf(el) !== undefined,
  leave,
};
