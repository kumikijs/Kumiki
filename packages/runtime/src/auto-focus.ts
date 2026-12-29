import {
  type AutoFocusControl,
  type AutoFocusRuns,
  activeIn,
  domPath,
  elementAtPath,
  type PassFocus,
} from "./core.ts";

const holdsFocus = (view: HTMLElement): boolean => view.contains(activeIn(view));

/** Whether anything in the page has the focus. */
function pageHoldsFocus(): boolean {
  const active = document.activeElement;
  return active !== null && active !== document.body;
}

function chainOf(el: Element, view: Element): Element[] {
  const chain: Element[] = [];
  for (let at: Element | null = el; at && at !== view; at = at.parentElement) chain.unshift(at);
  return chain;
}

function whatIs(el: HTMLElement): string {
  const tile = el.closest<HTMLElement>("[data-kumiki-tile]") ?? el;
  const bind = el.dataset.kumikiBind?.replace(/\[\d+\]/g, "[]");
  return JSON.stringify([tile.dataset.kumikiTile, tile.id, bind]);
}

/** Whether no element of `chain` is hidden: by its own style, or by the rule a `hidden` tile has. */
const isDisplayed = (chain: readonly Element[]): boolean =>
  chain.every((at) => {
    const { style, dataset } = at as HTMLElement;
    return (
      style.display !== "none" &&
      (dataset.kumikiStyle === undefined || getComputedStyle(at).display !== "none")
    );
  });

function autoFocusControls(view: HTMLElement): AutoFocusControl[] {
  return Array.from(view.querySelectorAll<HTMLElement>("[autofocus]"), (el) => {
    const chain = chainOf(el, view);
    return {
      el,
      what: whatIs(el),
      displayed: isDisplayed(chain),
      chain,
      path: domPath(el, view),
    };
  });
}

/** The element that stands where the outermost one a pass replaced around `control` stood. */
function rebuiltAround(control: AutoFocusControl, view: HTMLElement): Element | null {
  const replaced = control.chain.findIndex((el) => !view.contains(el));
  return replaced === -1 ? null : elementAtPath(control.path.slice(0, replaced + 1), view);
}

/**
 * The controls with `auto-focus` a pass left in `view`, which held `before` ahead of it, and those
 * of them it brought on screen. Both are in document order.
 */
function trackAutoFocus(
  view: HTMLElement,
  before: readonly AutoFocusControl[],
): { controls: AutoFocusControl[]; shown: AutoFocusControl[] } {
  const now = autoFocusControls(view);
  const gone = new Map(before.map((c) => [c.el, c]));
  const same = new Map<AutoFocusControl, AutoFocusControl>();
  for (const c of now) {
    const was = gone.get(c.el);
    if (was?.what !== c.what) continue;
    same.set(c, was);
    gone.delete(c.el);
  }
  for (const was of gone.values()) {
    const around = rebuiltAround(was, view);
    const c = now.find((c) => c.what === was.what && !same.has(c) && around?.contains(c.el));
    if (c) same.set(c, was);
  }
  const shown: AutoFocusControl[] = [];
  const controls = now.map((c) => {
    const was = same.get(c);
    const control = was ?? c;
    if (c.displayed && !was?.displayed) shown.push(control);
    return Object.assign(control, c);
  });
  return { controls, shown };
}

function takesFocus(control: AutoFocusControl): boolean {
  const { el, displayed } = control;
  if (!displayed) return false;
  // Heard ahead of the reducer its focus runs, which can rebuild it at once.
  let took = false;
  const noteFocus = (): void => {
    took = el.isConnected;
  };
  el.addEventListener("focus", noteFocus, { capture: true });
  el.focus();
  el.removeEventListener("focus", noteFocus, { capture: true });
  if (took || activeIn(el) === el) return true;
  // A reducer the blur of another control ran has rebuilt it before the focus came.
  return control.el !== el && takesFocus(control);
}

/** Focuses the first of `controls` that takes focus: one that is disabled or not displayed does not. */
function focusFirst(controls: readonly AutoFocusControl[]): void {
  controls.some(takesFocus);
}

/** Gives the focus to the controls with `auto-focus` in the views of one mount. */
export function startAutoFocus(isDisposed: () => boolean): AutoFocusRuns {
  /** The path of the route the last pass over each view painted, and the controls it left. */
  const painted = new WeakMap<object, { path: string; controls: readonly AutoFocusControl[] }>();
  /** The controls to try for the focus, those the newest render brought on screen first. */
  let awaiting: readonly AutoFocusControl[] = [];
  /** How many runs of the app are under way, each inside another. The mount is the first. */
  let runs = 1;
  const settle = (): void => {
    if (runs > 0 || isDisposed()) return;
    const controls = awaiting;
    awaiting = [];
    focusFirst(controls);
  };
  return {
    beginPass(view, hydrating) {
      const { target } = view;
      const held = holdsFocus(target);
      // One that a resized window has shown or hidden since is not shown by this pass.
      for (const control of painted.get(view)?.controls ?? []) {
        control.displayed = isDisplayed(control.chain);
      }
      return (path) => {
        const last = painted.get(view);
        const { controls, shown } = trackAutoFocus(
          target,
          last?.path === path ? last.controls : [],
        );
        painted.set(view, { path, controls });
        // The user may already be in the served page.
        return { shown: hydrating && pageHoldsFocus() ? [] : shown, held };
      };
    },
    owe(passes: readonly PassFocus[]) {
      // The view the user is in comes first.
      const inTurn = [...passes].sort((a, b) => Number(b.held) - Number(a.held));
      awaiting = [...inTurn.flatMap((pass) => pass.shown), ...awaiting];
    },
    settle,
    asRun(body) {
      runs++;
      try {
        body();
      } finally {
        runs--;
        settle();
      }
    },
    endMount() {
      runs--;
    },
  };
}
