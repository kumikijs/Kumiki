import {
  activeIn,
  type Drawn,
  type DrawnView,
  domPath,
  elementAtPath,
  type GiveFocusBack,
  LEAVING,
} from "./core.ts";
import {
  followTyping,
  isTyped,
  stillTyped,
  type TypedIn,
  type Typing,
  tellChange,
  tellWhenLeft,
  untoldIn,
} from "./typed-text.ts";

/** Notes which control in `view` has the focus, where its caret is and what is typed in it. */
export function keepFocus(view: HTMLElement): GiveFocusBack | undefined {
  followTyping(view);
  const focus = snapshotFocus(view);
  return focus ? (before, now) => restoreFocus(focus, before, now) : undefined;
}

/** Where focus and the caret were inside a view before a pass that may rebuild its controls. */
type FocusSnapshot = {
  el: HTMLElement;
  bind: string | undefined;
  id: string | undefined;
  path: number[];
  selStart: number | null;
  selEnd: number | null;
  hasSelection: boolean;
  untold: Typing | undefined;
};

const holdsFocusState = (el: Element): el is HTMLElement =>
  el.tagName === "INPUT" ||
  el.tagName === "TEXTAREA" ||
  el.tagName === "SELECT" ||
  (el as HTMLElement).isContentEditable === true;

function snapshotFocus(view: HTMLElement): FocusSnapshot | null {
  const active = activeIn(view);
  if (!active || !holdsFocusState(active) || !view.contains(active)) return null;
  const el = active as HTMLInputElement;
  const hasSelection = isTyped(el);
  return {
    el,
    bind: el.dataset.kumikiBind ?? undefined,
    id: el.id || undefined,
    path: domPath(el, view),
    selStart: hasSelection ? el.selectionStart : null,
    selEnd: hasSelection ? el.selectionEnd : null,
    hasSelection,
    untold: untoldIn(el),
  };
}

/**
 * Refocus the control the snapshot names: by bind, then by id, then the focused element itself while the pass kept it in the view, and only then by its position.
 * The position is the last resort because an element that is not a tile, such as a fieldset's `<legend>`, can come and go in front of the control.
 */
function restoreFocus(
  snap: FocusSnapshot,
  before: Drawn,
  now: DrawnView,
): (() => void) | undefined {
  const view = now.target;
  const kept = view.contains(snap.el) && !snap.el.closest(`[${LEAVING}]`);
  const same = namedAlike(snap, view) ?? (kept ? snap.el : undefined);
  const el = same ?? elementAtPath(snap.path, view);
  if (!el || !holdsFocusState(el)) return undefined;
  const typing = el === same && isTyped(el) ? stillTyped(snap, el, before, now) : undefined;
  if (typing && isTyped(el) && el.value !== typing.text) el.value = typing.text;
  // What a pass hides is as gone as what it takes away, until it is shown again.
  if (!isShown(el)) {
    if (activeIn(el) === el) el.blur();
    if (typing) tellWhenLeft(el as TypedIn, typing);
    return undefined;
  }
  const stayed = activeIn(el) === el;
  if (isDisabled(el)) el.blur();
  else el.focus();
  if (activeIn(el) !== el) return el === same ? () => putOut(el, typing) : undefined;
  if (typing && !stayed) tellWhenLeft(el as TypedIn, typing);
  if (snap.hasSelection && snap.selStart !== null && snap.selEnd !== null) {
    try {
      (el as HTMLInputElement).setSelectionRange(snap.selStart, snap.selEnd);
    } catch {
      // Some input types reject setSelectionRange; focus has already landed.
    }
  }
  return undefined;
}

function namedAlike({ bind, id }: FocusSnapshot, view: Element): HTMLElement | undefined {
  // A marker can hold a quoted index key (`notes["a"]`), so it is compared as a
  // string rather than spliced into a selector.
  const byBind = bind
    ? [...view.querySelectorAll<HTMLElement>("[data-kumiki-bind]")].filter(
        (e) => e.dataset.kumikiBind === bind,
      )
    : [];
  if (byBind.length === 1) return byBind[0];
  return (id && view.querySelector<HTMLElement>(`#${CSS.escape(id)}`)) || undefined;
}

const isShown = (el: HTMLElement): boolean => el.checkVisibility?.() ?? true;

const isDisabled = (el: HTMLElement): boolean => el.matches(":disabled, [contenteditable='false']");

/** Tells `el` that its user is not in it any more: the pass disabled it, so no browser will. */
function putOut(el: HTMLElement, typing: Typing | undefined): void {
  if (typing) tellChange(el);
  el.dispatchEvent(new FocusEvent("blur"));
}
