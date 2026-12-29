import { type AppShape, activeIn, type ParsedRoute, valueEqual } from "./core.ts";
import { INPUT_STATE } from "./tiles/input/_shared.ts";
import { textIn } from "./tiles/input/editable.ts";

const EDITABLE = "[data-kumiki-tile='editable']";
const CONTROLS = `input, textarea, select, ${EDITABLE}`;

type Field = HTMLInputElement | HTMLTextAreaElement;

const typeOf = (el: Element): string | undefined => (el as Partial<Field>).type;
const isEditable = (el: Element): boolean => el.matches(EDITABLE);
const isSelect = (el: Element): el is HTMLSelectElement => el.tagName === "SELECT";
const isArea = (el: Element): el is HTMLTextAreaElement => el.tagName === "TEXTAREA";
const isBox = (el: Element): boolean => typeOf(el) === "checkbox" || typeOf(el) === "radio";
const isFile = (el: Element): boolean => typeOf(el) === "file";

const isLocked = (el: Element): boolean =>
  el.matches(":disabled, [contenteditable='false']") || (el as Partial<Field>).readOnly === true;

/** The types a browser sends a `change` for as the field is left, and not with each `input`. */
const TYPED_IN = ["text", "search", "url", "tel", "email", "password", "number"];
const isTypedIn = (el: Element): el is Field =>
  isArea(el) || (el.tagName === "INPUT" && TYPED_IN.includes(typeOf(el) ?? ""));

const tileOf = (el: Element): Element => el.closest("[data-kumiki-tile]") ?? el;

/** What a control is known by before and after the start. Those alike are told apart by their order. */
function nameOf(el: HTMLElement): string {
  const bound = el.dataset.kumikiBind;
  // A radio with a `bind` and no `group` is served with a `name` that the mounted one does not have.
  const name = bound === undefined ? el.getAttribute("name") : null;
  const choice = typeOf(el) === "radio" ? el.getAttribute("value") : null;
  return JSON.stringify([el.tagName, el.getAttribute("type"), el.id, bound, name, choice]);
}

type Named = { el: HTMLElement; name: string };

const controlsIn = (view: HTMLElement): Named[] =>
  Array.from(view.querySelectorAll<HTMLElement>(CONTROLS), (el) => ({ el, name: nameOf(el) }));

const alike = (controls: readonly Named[], name: string): HTMLElement[] =>
  controls.flatMap((control) => (control.name === name ? control.el : []));

/** The value a browser shows for the attributes of `el`, such as one its `max` holds back. */
function servedValue(el: HTMLInputElement): string {
  const untouched = document.createElement("input");
  for (const name of ["type", "multiple", "min", "max", "step", "value"]) {
    const given = el.getAttribute(name);
    if (given !== null) untouched.setAttribute(name, given);
  }
  return untouched.value;
}

/** The option a browser shows in a `<select>` nobody has touched. */
function servedOption(el: HTMLSelectElement): HTMLOptionElement | undefined {
  const options = [...el.options];
  return (
    options.filter((option) => option.defaultSelected).pop() ??
    options.find((option) => !option.disabled)
  );
}

function touched(el: HTMLElement): boolean {
  if (isEditable(el)) return textIn(el) !== (el.dataset.kumikiText ?? textIn(el));
  if (isSelect(el)) return el.selectedOptions[0] !== servedOption(el);
  if (isArea(el)) return el.value !== el.defaultValue;
  const input = el as HTMLInputElement;
  // The radio that a choice cleared says nothing: the one chosen does.
  if (isBox(el))
    return input.checked !== input.defaultChecked && (input.checked || input.type !== "radio");
  return isFile(el) ? !!input.files?.length : input.value !== servedValue(input);
}

/**
 * Whether what `el` holds may be what the page held when it was left: as the visitor comes back,
 * Safari gives a textarea and a select the state of the one that had its place among them, even
 * where they are served `autocomplete="off"`.
 */
function mayBeAnothers(el: HTMLElement, controls: readonly Named[]): boolean {
  if (!isArea(el) && !isSelect(el)) return false;
  const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  const among = controls.filter((control) => control.el.tagName === el.tagName);
  return visit?.type === "back_forward" && among.length > 1;
}

/** Puts in `el` what `was` holds, and answers whether `el` showed anything else until then. */
function enter(el: HTMLElement, was: HTMLElement): boolean {
  if (isEditable(el)) {
    const changes = textIn(el) !== textIn(was);
    // The nodes, as each line typed is an element of its own.
    el.replaceChildren(...was.childNodes);
    return changes;
  }
  const [to, from] = [el, was] as [HTMLInputElement, HTMLInputElement];
  if (isFile(el)) {
    to.files = from.files;
    return true;
  }
  if (isBox(el)) {
    const changes = to.checked !== from.checked;
    to.checked = from.checked;
    return changes;
  }
  const { value } = from;
  if (to.value === value) return false;
  if (isSelect(el) && ![...el.options].some((option) => option.value === value)) return false;
  to.value = value;
  return true;
}

/** Puts the caret, or the selection, where it stands in `el` now in the control that took its place. */
function caretOf(el: HTMLElement): (into: HTMLElement) => void {
  if (isEditable(el)) {
    const caret = document.getSelection();
    const { anchorNode, anchorOffset = 0, focusNode, focusOffset = 0 } = caret ?? {};
    if (!anchorNode || !focusNode || !el.contains(anchorNode) || !el.contains(focusNode)) {
      return () => {};
    }
    const now = (node: Node, into: Node): Node => (node === el ? into : node);
    return (into) =>
      caret?.setBaseAndExtent(
        now(anchorNode, into),
        anchorOffset,
        now(focusNode, into),
        focusOffset,
      );
  }
  const { selectionStart: start, selectionEnd: end } = el as Field;
  // An input of another type than text has none.
  if (typeof start !== "number") return () => {};
  return (into) => (into as Field).setSelectionRange(start, end);
}

const fire = (el: HTMLElement, type: string): boolean =>
  el.dispatchEvent(new Event(type, { bubbles: true }));

/**
 * Sends `field` the `change` that a browser sends, as the field is left or its form submitted, only
 * for what was typed there.
 */
function changeOnLeaving(field: Field): void {
  const { value } = field;
  const sent = new AbortController();
  const left = (): void => {
    sent.abort();
    if (field.value === value) fire(field, "change");
  };
  const options = { capture: true, signal: sent.signal };
  field.addEventListener("blur", left, options);
  field.form?.addEventListener("submit", left, options);
  if (isArea(field)) return;
  // `keypress`, as Enter submits the form right after it, and one that ends a composition sends none.
  const pressed = (e: Event): void => {
    if ((e as KeyboardEvent).key === "Enter") left();
  };
  field.addEventListener("keypress", pressed, options);
}

/** What tells a control from those alike: what it hands a reducer, but its value, and its label. */
function toldBy(el: HTMLElement): Record<string, unknown> {
  const { value: _, ...data } = INPUT_STATE.get(el)?.el ?? {};
  const label = isBox(el) ? tileOf(el).textContent : null;
  return { data, label, aria: el.getAttribute("aria-label") };
}

/** A control that took the place of one entered in, its place among those alike, and what it is told by. */
type Seat = { el: HTMLElement; name: string; nth: number; told: Record<string, unknown> };

/**
 * The control that stands for the row `seat` stood for, once other entries have run reducers. One
 * that moved went with its `key`. In a list with none, each control stays and is given another row.
 */
function seatNow(view: HTMLElement, { el, name, nth, told }: Seat): HTMLElement | undefined {
  const peers = alike(controlsIn(view), name);
  const at = peers.indexOf(el);
  if (at !== -1 && at !== nth) return el;
  const same = (peer: HTMLElement): boolean => valueEqual(toldBy(peer), told);
  return at !== -1 && same(el) ? el : peers.find(same);
}

/**
 * Notes what a visitor entered in the controls served in `view`, and answers what hands it, once
 * the app has started, to the controls that took their place. It arrives as the events of an entry
 * made then, so a bound slot, or a reducer on the control, takes it as it takes any other.
 */
export function keepEntries(app: AppShape, view: HTMLElement): () => void {
  const page = (): string | undefined => (app.live?.route as ParsedRoute | undefined)?.path;
  const servedPage = page();
  const controls = controlsIn(view);
  const focused = activeIn(view);
  const entries = controls.flatMap(({ el: was, name }) => {
    if (!touched(was) || mayBeAnothers(was, controls)) return [];
    const peers = alike(controls, name);
    const caret = was === focused ? caretOf(was) : undefined;
    return { was, name, nth: peers.indexOf(was), of: peers.length, caret };
  });
  return () => {
    if (entries.length === 0) return;
    const drawn = controlsIn(view);
    const seated = entries.flatMap(({ of, ...entry }) => {
      const peers = alike(drawn, entry.name);
      const el = peers.length === of ? peers[entry.nth] : undefined;
      return el ? { ...entry, el, told: toldBy(el) } : [];
    });
    for (const { was, caret, ...seat } of seated) {
      // The start of the app, or an entry before this one, may have moved to another page.
      if (page() !== servedPage) return;
      const el = seatNow(view, seat);
      if (!el || isLocked(el)) continue;
      const entered = enter(el, was);
      const inUse = caret && activeIn(view) === el;
      if (inUse) caret(el);
      if (!entered) continue;
      fire(el, "input");
      if (isEditable(el)) continue;
      if (inUse && isTypedIn(el)) changeOnLeaving(el);
      else fire(el, "change");
    }
  };
}
