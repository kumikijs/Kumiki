import { type AppShape, activeIn, valueEqual } from "./core.ts";

const EDITABLE = "[data-kumiki-tile='editable']";
const CONTROLS = `input, textarea, select, ${EDITABLE}`;

type Field = HTMLInputElement | HTMLTextAreaElement;

const typeOf = (el: Element): string | undefined => (el as Partial<Field>).type;
const isEditable = (el: Element): boolean => el.matches(EDITABLE);
const isSelect = (el: Element): el is HTMLSelectElement => el.tagName === "SELECT";
const isArea = (el: Element): el is HTMLTextAreaElement => el.tagName === "TEXTAREA";
const isBox = (el: Element): boolean => typeOf(el) === "checkbox" || typeOf(el) === "radio";
const isFile = (el: Element): boolean => typeOf(el) === "file";

/** What a control is known by before and after the start. Those alike are told apart by their order. */
function nameOf(el: Element): string {
  const told = ["type", "id", "name", "data-kumiki-bind"].map((name) => el.getAttribute(name));
  const choice = typeOf(el) === "radio" ? el.getAttribute("value") : null;
  return JSON.stringify([el.tagName, ...told, choice]);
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
  if (isSelect(el)) return el.selectedOptions[0] !== servedOption(el);
  if (isArea(el)) return el.value !== el.defaultValue;
  const input = el as HTMLInputElement;
  // The radio that a choice cleared says nothing: the one chosen does.
  if (isBox(el))
    return input.checked !== input.defaultChecked && (input.checked || input.type !== "radio");
  return isFile(el) ? !!input.files?.length : input.value !== servedValue(input);
}

/** Puts in `el` what `was` holds, unless it is an option `el` does not have. */
function enter(el: HTMLElement, was: HTMLElement): boolean {
  if (isEditable(el)) el.textContent = was.textContent;
  else if (isBox(el)) (el as HTMLInputElement).checked = (was as HTMLInputElement).checked;
  else if (isFile(el)) (el as HTMLInputElement).files = (was as HTMLInputElement).files;
  else {
    const { value } = was as Field;
    if (isSelect(el) && ![...el.options].some((option) => option.value === value)) return false;
    (el as Field).value = value;
  }
  return true;
}

/** Puts the caret, or the selection, in another control where it stands in `el` now. */
function caretOf(el: HTMLElement): (into: HTMLElement) => void {
  if (!isEditable(el)) {
    const { selectionStart: start, selectionEnd: end } = el as Field;
    // An input of another type than text has none.
    if (typeof start !== "number") return () => {};
    return (into) => (into as Field).setSelectionRange(start, end);
  }
  const before = document.createRange();
  before.selectNodeContents(el);
  const caret = document.getSelection();
  if (caret?.focusNode && el.contains(caret.focusNode)) {
    before.setEnd(caret.focusNode, caret.focusOffset);
  }
  const offset = before.toString().length;
  return (into) => {
    const text = into.firstChild;
    document.getSelection()?.collapse(text ?? into, Math.min(offset, into.textContent.length));
  };
}

const fire = (el: HTMLElement, type: string): boolean =>
  el.dispatchEvent(new Event(type, { bubbles: true }));

/** Sends `field` the `change` that a browser sends, as a field is left, only for what was typed there. */
function changeOnLeaving(field: Field): void {
  const { value } = field;
  const left = (): void => {
    if (field.value === value) fire(field, "change");
  };
  field.addEventListener("blur", left, { once: true, capture: true });
}

/**
 * Notes what a visitor entered in the controls served in `view`, and answers what hands it, once
 * the app has started, to the controls that took their place. It arrives as the events of an entry
 * made then, so a bound slot, or a reducer on the control, takes it as it takes any other.
 *
 * `served` is the slots the markup was drawn from, where the server sent them.
 */
export function keepEntries(
  app: AppShape,
  view: HTMLElement,
  served: Record<string, unknown> | undefined,
): () => void {
  const controls = controlsIn(view);
  const focused = activeIn(view);
  const entries = controls.flatMap(({ el: was, name }) => {
    if (!isEditable(was) && !touched(was)) return [];
    const peers = alike(controls, name);
    const caret = was === focused ? caretOf(was) : undefined;
    return { was, name, nth: peers.indexOf(was), of: peers.length, caret };
  });
  /**
   * Whether the text of an editable is still drawn from what the server drew it from. A browser
   * keeps no record of the text it was served, so only then is a difference the visitor's.
   */
  const drawnAlike = (editable: HTMLElement): boolean => {
    if (!served) return false;
    const bind = editable.dataset.kumikiBind?.match(/^[^.[]+/);
    return (bind ?? Object.keys(served)).every((slot) =>
      valueEqual(served[slot], app.live?.[slot]),
    );
  };
  return () => {
    const kept = entries.filter(({ was }) => !isEditable(was) || drawnAlike(was));
    for (const { was, name, nth, of, caret } of kept) {
      const peers = alike(controlsIn(view), name);
      const el = peers.length === of ? peers[nth] : undefined;
      if (!el || el.matches(":disabled") || (el as Partial<Field>).readOnly) continue;
      const entered = !isEditable(el) || el.textContent !== was.textContent;
      if (entered && !enter(el, was)) continue;
      const inUse = caret && activeIn(view) === el;
      if (inUse) caret(el);
      if (!entered) continue;
      fire(el, "input");
      const typing = inUse && !isBox(el) && !isFile(el) && typeOf(el) !== "range" && !isSelect(el);
      if (typing) changeOnLeaving(el as Field);
      else fire(el, "change");
    }
  };
}
