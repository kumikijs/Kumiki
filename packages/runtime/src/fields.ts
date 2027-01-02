import {
  activeIn,
  bindLabel,
  bindPathStartsWith,
  entryAt,
  type Fields,
  type FieldsHost,
  getRenderingApp,
  type PathSegment,
  pageState,
  refusedBindShown,
  type TileNode,
  valueEqual,
  type WrittenPlace,
} from "./core.ts";
import { type FieldPlace, type FieldTree, relateFields } from "./relate-fields.ts";
import { INPUT_STATE, showWhatIsDrawn } from "./tiles/input/_shared.ts";

const EDITABLE = "[data-kumiki-tile='editable']";

/** The numbers of the views on the page, each in the ids of its own. */
const NUMBERS = /* @__PURE__ */ pageState("fieldViews", () => new Set<number>());

/** What `value` holds at `path`. */
const valueAt = (value: unknown, path: readonly PathSegment[]): unknown =>
  path.reduce(
    (held, step) => (held && typeof held === "object" ? entryAt(held, step) : undefined),
    value,
  );

/** The place the control `el` is bound to, if any. */
function placeOf(el: EventTarget | null): FieldPlace | undefined {
  const { bind, bindPath = [] } = INPUT_STATE.get(el as HTMLElement) ?? {};
  return bind === undefined ? undefined : { slot: bind, path: bindPath };
}

const overlaps = (a: WrittenPlace, b: WrittenPlace): boolean =>
  a.slot === b.slot && (bindPathStartsWith(a.path, b.path) || bindPathStartsWith(b.path, a.path));

/** Follows what the user of a view does in its fields, for what the fields say of themselves. */
export function startFields({ app, view, elementOf }: FieldsHost): Fields {
  let number = 0;
  while (NUMBERS.has(number)) number++;
  NUMBERS.add(number);
  const listening = new AbortController();
  const { signal } = listening;
  const listen = (type: string, hear: (e: Event) => void, capture = true): void =>
    view.addEventListener(type, hear, { capture, signal });

  /** The controls their user has entered something in, and not left since. */
  const entered = new Set<HTMLElement>();
  /** The places the user is through with, and those of them that the page is yet to say so of. */
  const done = new Map<string, FieldPlace>();
  const owed = new Map<string, FieldPlace>();
  let isPressed = false;
  let released = new AbortController();
  let drawn: FieldTree | undefined;
  /** What the slots held as the page was last drawn. */
  let held: Record<string, unknown> = {};

  const owe = (place: FieldPlace | undefined): void => {
    if (place) owed.set(bindLabel(place.slot, place.path), place);
  };
  const tell = (): void => {
    if (isPressed || signal.aborted) return;
    const news = [...owed].filter(([label]) => !done.has(label));
    owed.clear();
    for (const [label, place] of news) done.set(label, place);
    if (news.length > 0) app._rerender();
  };
  const release = (e: Event): void => {
    if ((e as KeyboardEvent).repeat) return;
    released.abort();
    setTimeout(() => {
      isPressed = false;
      tell();
    });
  };
  /** A render that takes a control off the page, or moves it, is not its user leaving it. */
  const isUsers = (): boolean => getRenderingApp() === undefined;
  const submitted = (form: EventTarget | null): void => {
    for (const [node, places] of drawn?.forms ?? []) {
      if (elementOf(node) === form) for (const place of places.values()) owe(place);
    }
    isPressed = false;
    tell();
  };

  listen("input", ({ target }) => {
    for (const el of entered) if (!el.isConnected) entered.delete(el);
    entered.add(target as HTMLElement);
  });
  listen("change", ({ target }) => {
    const el = target as HTMLElement;
    if (!isUsers()) return;
    entered.delete(el);
    owe(placeOf(el));
    // The press that opens the list of a `<select>` may end in the list, which tells the page nothing.
    if (activeIn(el) === el) isPressed = false;
  });
  listen("focusout", ({ target }) => {
    const el = target as HTMLElement;
    // The window the page is in can be left as well, with the focus where it was.
    if (!isUsers() || activeIn(el) === el || !entered.delete(el)) return;
    owe(placeOf(el));
  });
  // Once the control has told its slot.
  for (const type of ["change", "focusout"]) listen(type, tell, false);
  listen("submit", ({ target }) => submitted(target));
  // What a browser sends each control that keeps a form from being submitted, in place of that.
  listen("invalid", ({ target }) => submitted((target as HTMLInputElement).form));
  // A field is left as the pointer goes down on a button. The button has to be there still as the
  // pointer comes up, or nothing is clicked.
  listen("pointerdown", () => {
    isPressed = true;
    released.abort();
    released = new AbortController();
    // A list or a menu that the browser opens may take the release, and tell the page nothing.
    for (const type of ["pointerup", "pointercancel", "keydown"]) {
      window.addEventListener(type, release, { capture: true, signal: released.signal });
    }
  });

  // As its user comes back to a page, a browser puts in its controls what those in their places
  // held as it was left. It has by now, and tells nobody.
  const pageShown = (): void => {
    for (const el of view.querySelectorAll<HTMLElement>("input, textarea, select")) {
      if (!entered.has(el)) showWhatIsDrawn(el);
    }
  };
  window.addEventListener("pageshow", pageShown, { once: true });

  listen(
    "click",
    (e) => {
      const label = (e.target as Element).closest<HTMLLabelElement>("label[for]");
      if (!label || e.defaultPrevented) return;
      const fields = view.querySelectorAll<HTMLElement>(EDITABLE);
      // A browser moves the focus to a form control alone.
      [...fields].find((field) => field.id === label.htmlFor)?.focus();
    },
    false,
  );

  /** Whether writing `places` has put what stands at `place` back to what it was at the start. */
  const isBack = ({ slot, path }: FieldPlace, places: readonly WrittenPlace[]): boolean => {
    const within = places.filter((at) => overlaps(at, { slot, path }));
    if (within.length === 0) return false;
    const now = app.live[slot];
    const first = app.slots[slot]?.value;
    const isFirst = (at: readonly PathSegment[]) =>
      valueEqual(valueAt(now, at), valueAt(first, at));
    if (!isFirst(path)) return false;
    const isMoved = !valueEqual(valueAt(held[slot], path), valueAt(now, path));
    const wasRefused = refusedBindShown(app, slot, view, now, path) !== undefined;
    return isMoved || wasRefused || within.some((at) => isFirst(at.path));
  };

  return {
    relate: (tree: TileNode) => {
      drawn = relateFields(tree, `kumiki${number || ""}`, done);
      held = { ...app.live };
      const labels = new Set([...drawn.controls, ...drawn.messages].map(({ label }) => label));
      for (const label of done.keys()) if (!labels.has(label)) done.delete(label);
    },
    written: (places) => {
      for (const [label, place] of [...done, ...owed]) {
        if (!isBack(place, places)) continue;
        done.delete(label);
        owed.delete(label);
      }
      for (const el of entered) {
        const place = placeOf(el);
        if (place && isBack(place, places)) entered.delete(el);
      }
    },
    stop: () => {
      listening.abort();
      released.abort();
      window.removeEventListener("pageshow", pageShown);
      NUMBERS.delete(number);
    },
  };
}
