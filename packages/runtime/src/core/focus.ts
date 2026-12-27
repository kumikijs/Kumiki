/** Where focus and the caret were inside a view before a pass that may rebuild its controls. */
export type FocusSnapshot = {
  el: Element;
  bind: string | undefined;
  id: string | undefined;
  path: number[];
  selStart: number | null;
  selEnd: number | null;
  hasSelection: boolean;
};

/** The element with the focus in the document or shadow root that holds `node`. */
function activeIn(node: Node): Element | null {
  const root = node.getRootNode();
  return "activeElement" in root ? (root as Document | ShadowRoot).activeElement : null;
}

export const holdsFocus = (view: HTMLElement): boolean => view.contains(activeIn(view));

/** Whether anything in the page has the focus. */
export function pageHoldsFocus(): boolean {
  const active = document.activeElement;
  return active !== null && active !== document.body;
}

/** A control with `auto-focus` in a view. It is the same one while a pass patches its element, or rebuilds it where it stood. */
export type AutoFocusControl = {
  el: HTMLElement;
  /** Its tile, its `id` and what it is bound to, whichever row of a list it is in. */
  what: string;
  displayed: boolean;
  /** The elements from the view's root down to `el`, and each one's place in the one before. */
  chain: readonly Element[];
  path: readonly number[];
};

let marked = false;

/** Marks `el` as a control with `auto-focus`, or as one without. */
export function markAutoFocus(el: HTMLElement, on: boolean): void {
  marked ||= on;
  el.toggleAttribute("autofocus", on);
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

function autoFocusControls(view: HTMLElement): AutoFocusControl[] {
  if (!marked) return [];
  return Array.from(view.querySelectorAll<HTMLElement>("[autofocus]"), (el) => {
    const chain = chainOf(el, view);
    const displayed = chain.every((at) => (at as HTMLElement).style.display !== "none");
    return { el, what: whatIs(el), displayed, chain, path: domPath(el, view) };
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
export function trackAutoFocus(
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
export function focusFirst(controls: readonly AutoFocusControl[]): void {
  controls.some(takesFocus);
}

const holdsFocusState = (el: Element): boolean =>
  el.tagName === "INPUT" ||
  el.tagName === "TEXTAREA" ||
  el.tagName === "SELECT" ||
  (el as HTMLElement).isContentEditable === true;

export function snapshotFocus(view: HTMLElement): FocusSnapshot | null {
  const active = activeIn(view);
  if (!active || !holdsFocusState(active) || !view.contains(active)) return null;
  const el = active as HTMLInputElement;
  const hasSelection = el.tagName === "INPUT" || el.tagName === "TEXTAREA";
  return {
    el,
    bind: el.dataset.kumikiBind ?? undefined,
    id: el.id || undefined,
    path: domPath(el, view),
    selStart: hasSelection ? el.selectionStart : null,
    selEnd: hasSelection ? el.selectionEnd : null,
    hasSelection,
  };
}

/**
 * Refocus the control the snapshot names: by bind, then by id, then the focused element itself while the pass kept it in the view, and only then by its position.
 * The position is the last resort because an element that is not a tile, such as a fieldset's `<legend>`, can come and go in front of the control.
 */
export function restoreFocus(snap: FocusSnapshot, view: HTMLElement): void {
  // A marker can hold a quoted index key (`notes["a"]`), so it is compared as a
  // string rather than spliced into a selector.
  const byBind = snap.bind
    ? [...view.querySelectorAll<HTMLElement>("[data-kumiki-bind]")].filter(
        (e) => e.dataset.kumikiBind === snap.bind,
      )
    : null;
  let found: Element | null =
    byBind?.length === 1
      ? (byBind[0] ?? null)
      : snap.id
        ? view.querySelector(`#${CSS.escape(snap.id)}`)
        : null;
  found ??= view.contains(snap.el) ? snap.el : elementAtPath(snap.path, view);
  if (!found || !holdsFocusState(found)) return;
  const el = found as HTMLElement;
  el.focus();
  if (!snap.hasSelection || snap.selStart === null || snap.selEnd === null) return;
  try {
    (el as HTMLInputElement).setSelectionRange(snap.selStart, snap.selEnd);
  } catch {
    // Some input types reject setSelectionRange; focus has already landed.
  }
}

function domPath(el: Element, root: Element): number[] {
  const path: number[] = [];
  let cur: Element | null = el;
  while (cur && cur !== root) {
    const parent: Element | null = cur.parentElement;
    if (!parent) break;
    path.unshift(Array.prototype.indexOf.call(parent.children, cur));
    cur = parent;
  }
  return path;
}

function elementAtPath(path: number[], root: Element): Element | null {
  let cur: Element | null = root;
  for (const idx of path) {
    if (!cur) return null;
    cur = cur.children[idx] ?? null;
  }
  return cur;
}
