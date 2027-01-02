import type { Drawn, DrawnView } from "./core.ts";
import { nodesOf } from "./tile-lookup.ts";

export type TypedIn = HTMLInputElement | HTMLTextAreaElement;

export const isTyped = (el: EventTarget | null): el is TypedIn => {
  const tag = (el as Element | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA";
};

/** What a control holds that its user typed, and what it held when a `change` last told of it. */
export type Typing = { readonly told: string | undefined; readonly text: string };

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
export function followTyping(view: HTMLElement): void {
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
export function untoldIn(el: Element): Typing | undefined {
  const typing = TYPED.get(el);
  const untold = typing && typing.text !== typing.told && isTyped(el) && el.value === typing.text;
  return untold ? typing : undefined;
}

/**
 * What the user has typed and `el` is to tell of: the pass drew the control with it, or with the
 * very text the one in `around` was drawn with ahead of the typing. Any other text is the program's, which a browser
 * tells of no more than of the text a field starts with.
 */
export function stillTyped(
  { around, untold }: { around: readonly Element[]; untold: Typing | undefined },
  el: TypedIn,
  before: Drawn,
  now: DrawnView,
): Typing | undefined {
  if (!untold || el.value === untold.text) return untold;
  // A slot has what is typed in a control bound to it, but for what the slot refuses.
  if (el.dataset.kumikiBind !== undefined) return undefined;
  return drawnText(before, around) === drawnText(now, elementsAround(el)) ? untold : undefined;
}

/** The text that the innermost tile of `around` was drawn with. */
function drawnText(drawn: Drawn, around: readonly Element[]): string | undefined {
  const node = nodesOf(drawn, new Set(around)).at(-1);
  return node && "value" in node ? String(node.value ?? "") : undefined;
}

/** The elements around `el` and itself, outermost first, from under `view` down where it is given. */
export function elementsAround(el: Element, view?: Element): Element[] {
  const around: Element[] = [];
  for (let at: Element | null = el; at && at !== view; at = at.parentElement) around.unshift(at);
  return around;
}

const TO_TELL = new WeakMap<Element, AbortController>();

/**
 * Tells of `typing`, done in `el` before the pass moved it or in the control it is drawn for, once
 * the user leaves `el` or presses Enter in it. That is when a browser tells of what is typed, and
 * it takes the text `el` has by now for the one it started with.
 */
export function tellWhenLeft(el: TypedIn, typing: Typing): void {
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

export const tellChange = (el: HTMLElement): void => {
  el.dispatchEvent(new Event("change", { bubbles: true }));
};
