import {
  activeIn,
  type Drawn,
  type DrawnView,
  domPath,
  elementAtPath,
  type GiveFocusBack,
  LEAVING,
} from "./core.ts";
import { nodesOf } from "./tile-lookup.ts";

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
  // What a pass hides is as gone as what it takes away.
  if (!isShown(el)) {
    if (activeIn(el) === el) el.blur();
    return undefined;
  }
  const typing = el === same && isTyped(el) ? stillTyped(snap, el, before, now) : undefined;
  if (typing && isTyped(el) && el.value !== typing.text) el.value = typing.text;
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

type TypedIn = HTMLInputElement | HTMLTextAreaElement;

const isTyped = (el: EventTarget | null): el is TypedIn => {
  const tag = (el as Element | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA";
};

/** What a control holds that its user typed, and what it held when a `change` last told of it. */
type Typing = { readonly told: string | undefined; readonly text: string };

/** The controls with something typed in them that no `change` has told of. */
const TYPED = new WeakMap<Element, Typing>();
/** What a control held ahead of the input that is about to change it. */
const HELD = new WeakMap<Element, string>();
const FOLLOWED = new WeakSet<Element>();

/**
 * Follows what is typed in `view`. A browser fires `change` for it as the user leaves the control,
 * and some do as a pass takes the control away or moves it, where no reducer is to hear of it, and
 * others then never do.
 */
function followTyping(view: HTMLElement): void {
  if (FOLLOWED.has(view)) return;
  FOLLOWED.add(view);
  const capture = { capture: true };
  view.addEventListener(
    "beforeinput",
    ({ target }) => {
      if (isTyped(target)) HELD.set(target, target.value);
    },
    capture,
  );
  view.addEventListener(
    "input",
    ({ target }) => {
      if (!isTyped(target)) return;
      const told = TYPED.get(target)?.told ?? HELD.get(target);
      TYPED.set(target, { told, text: target.value });
    },
    capture,
  );
  view.addEventListener(
    "change",
    ({ target }) => {
      if (isTyped(target)) TYPED.delete(target);
    },
    capture,
  );
}

/** What is typed in `el` and untold, unless the program has given it another text since. */
function untoldIn(el: Element): Typing | undefined {
  const typing = TYPED.get(el);
  const untold = typing && typing.text !== typing.told && isTyped(el) && el.value === typing.text;
  return untold ? typing : undefined;
}

/**
 * What the user has typed and `el` is to tell of: the pass drew the control with it, or with the
 * very text it was drawn with ahead of the typing. Any other text is the program's, which a browser
 * tells of no more than of the text a field starts with.
 */
function stillTyped(
  { el: old, untold }: FocusSnapshot,
  el: TypedIn,
  before: Drawn,
  now: DrawnView,
): Typing | undefined {
  if (!untold || el.value === untold.text) return untold;
  // A slot has what is typed in a control bound to it, but for what the slot refuses.
  if (el.dataset.kumikiBind !== undefined) return undefined;
  return drawnText(before, old) === drawnText(now, el) ? untold : undefined;
}

function drawnText(drawn: Drawn, el: Element): string | undefined {
  const node = nodesOf(drawn, new Set(elementsAround(el))).at(-1);
  return node && "value" in node ? String(node.value ?? "") : undefined;
}

function elementsAround(el: Element): Element[] {
  const around: Element[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) around.push(at);
  return around;
}

const TO_TELL = new WeakMap<Element, AbortController>();

/**
 * Tells of `typing`, done in `el` before the pass moved it or in the control it is drawn for, once
 * the user leaves `el` or presses Enter in it. That is when a browser tells of what is typed, and
 * it takes the text `el` has by now for the one it started with.
 */
function tellWhenLeft(el: TypedIn, typing: Typing): void {
  TO_TELL.get(el)?.abort();
  TYPED.set(el, typing);
  const settled = new AbortController();
  TO_TELL.set(el, settled);
  const once = { capture: true, signal: settled.signal };
  const tell = (): void => {
    settled.abort();
    // The browser tells of a text that is typed on, and nothing of one the program puts in.
    if (el.value === typing.text) tellChange(el);
  };
  el.addEventListener("change", () => settled.abort(), once);
  el.addEventListener("blur", tell, once);
  if (el.tagName !== "INPUT") return;
  el.addEventListener(
    "keypress",
    (e) => {
      if ((e as KeyboardEvent).key === "Enter") tell();
    },
    once,
  );
}

const tellChange = (el: HTMLElement): void => {
  el.dispatchEvent(new Event("change", { bubbles: true }));
};

/** Tells `el` that its user is not in it any more: the pass disabled it, so no browser will. */
function putOut(el: HTMLElement, typing: Typing | undefined): void {
  if (typing) tellChange(el);
  el.dispatchEvent(new FocusEvent("blur"));
}
