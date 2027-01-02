import type {
  BindReader,
  BindSegment,
  EventHandler,
  MountedApp,
  TilePatcher,
  TileProps,
  TileRenderer,
} from "../../core.ts";
import {
  _setPathHelper,
  activeIn,
  attrValue,
  bindLabel,
  entryKey,
  eventPayload,
  getRenderingApp,
  isRefused,
  noteBindWrite,
  pageState,
  resolveApp,
  settleComposed,
  warnUnresolvedEvent,
  wrapControl,
} from "../../core.ts";

/** The app owning the mount tree `el` sits in; warns once when there is none. */
export function liveApp(el: Element): MountedApp | undefined {
  const app = resolveApp(el);
  if (!app) warnUnresolvedEvent(el, "bind write-back");
  return app;
}

export function writeBind(
  app: MountedApp,
  el: HTMLElement,
  slotName: string,
  bindPath: BindSegment[] | undefined,
  written: unknown,
  unread?: BindReader["as"],
): void {
  const next =
    bindPath && bindPath.length > 0
      ? _setPathHelper(app.live[slotName] ?? {}, bindPath, written)
      : written;
  const accepted =
    unread === undefined && app._setSlot(slotName, next, bindPath, { control: el, written });
  const composing = !accepted && IME_COMPOSING.has(el);
  noteBindWrite(app, el, slotName, written, accepted, bindPath, unread, composing);
  // For the message of a refused value to show.
  if (!accepted && !composing) app._rerender();
}

export function bindDataset(
  el: HTMLElement,
  bind: string,
  bindPath: BindSegment[] | undefined,
): void {
  el.dataset.kumikiBind = bindLabel(bind, bindPath);
}

/** Clear a bind marker set by a previous render whose new node dropped `bind`. */
export function clearBindDataset(el: HTMLElement): void {
  if (el.dataset.kumikiBind !== undefined) delete el.dataset.kumikiBind;
}

export function tileId(node: { id?: unknown; props?: unknown }): string | undefined {
  const fromProps = (node.props as { id?: unknown } | undefined)?.id;
  const raw = node.id ?? fromProps;
  return raw == null ? undefined : String(raw);
}

// A variant's name is an identifier, so its key never reads as JSON text; a Map's text under
// "_tag" can be any text.
const VARIANT_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/**
 * A value shaped as a variant: a `_tag` that is an identifier, and no field beside its payload
 * `_0`, `_1`, …. A Set or a Map of that shape is keyed the same way, which still tells apart
 * two of one type.
 */
function isVariant(v: unknown): v is { _tag: string } & Record<string, unknown> {
  if (v === null || typeof v !== "object") return false;
  const t = v as Record<string, unknown>;
  if (typeof t._tag !== "string" || !VARIANT_NAME.test(t._tag)) return false;
  let payloads = 0;
  while (`_${payloads}` in t) payloads++;
  return Object.keys(t).length === payloads + 1;
}

/**
 * The key a `select` matches an option by, and the `value` its `<option>` carries on
 * both render paths. Two values `==` calls equal have one key, and two it tells apart
 * have two, except a non-finite `Float`, whose JSON text is `null`, and a `File`: two
 * Files with the same name, size and type are one key, while `==` holds only of a File
 * and itself.
 */
export function valueKey(v: unknown): string {
  if (isVariant(v)) {
    const parts: string[] = [v._tag];
    for (let i = 0; `_${i}` in v; i++) parts.push(valueKey(v[`_${i}`]));
    return parts.join("|");
  }
  // A record, a List, Bytes or a value holding one: JSON text lists a record's fields in
  // the order they were written, which `==` ignores, and the text a Map key is stored under
  // sorts them, at every depth.
  if (v !== null && typeof v === "object") return entryKey(v);
  // `JSON.stringify` has no text for `undefined`, an option written with no `value`.
  return JSON.stringify(v) ?? String(v);
}

export type InputHandlers = {
  bind?: string;
  bindPath?: BindSegment[];
  onInput?: EventHandler;
  onChange?: EventHandler;
  onClick?: EventHandler;
  /** form-specific — the shared slot type so `form` does not need its own local intersection. */
  onSubmit?: EventHandler;
  el?: Record<string, unknown>;
  // Select-specific — decoded via valueKey lookup on `change`.
  selectOptions?: Array<{ label: unknown; value: unknown }>;
  parse?: BindReader;
  /** Shows again the value the tile was last drawn with, on a control that has one. */
  showAgain?: () => void;
};

export const INPUT_STATE: WeakMap<HTMLElement, InputHandlers> = /* @__PURE__ */ pageState(
  "inputState",
  () => new WeakMap<HTMLElement, InputHandlers>(),
);

export const IME_COMPOSING: WeakSet<HTMLElement> = /* @__PURE__ */ pageState(
  "imeComposing",
  () => new WeakSet<HTMLElement>(),
);

/**
 * Shows in `el` the one-way value its tile was last drawn with, which an event has moved it away
 * from and no reducer has taken up. A word being composed is left to its input method. An event of a
 * render that moves `el` is no user's, and no reducer hears of it.
 */
export function showDrawnValue(el: HTMLElement): void {
  if (IME_COMPOSING.has(el) || getRenderingApp()) return;
  const state = INPUT_STATE.get(el);
  if (state?.bind === undefined) state?.showAgain?.();
}

/** Whether `el` shows a value its slot refused. */
export function showsRefused(el: HTMLElement): boolean {
  const app = resolveApp(el);
  return app !== undefined && isRefused(app, el);
}

/** Whether a render that draws `now` where it drew `was` leaves `el` for its user to put right. */
export const isLeftRefused = (el: HTMLElement, was: unknown, now: unknown): boolean =>
  was === now && showsRefused(el);

/** Shows in `el` what its tile was last drawn with, in place of anything but what its user entered. */
export function showWhatIsDrawn(el: HTMLElement): void {
  if (!IME_COMPOSING.has(el) && !showsRefused(el)) INPUT_STATE.get(el)?.showAgain?.();
}

/**
 * Shows in `el`, once its word is composed, what the renders meanwhile drew it with. A word its slot
 * refused stays, and so does a one-way one in a field no reducer hears each key of, until the user
 * leaves it.
 */
function showComposed(el: HTMLElement): void {
  const state = INPUT_STATE.get(el);
  if (state?.bind !== undefined) showWhatIsDrawn(el);
  else if (state?.onInput) showDrawnValue(el);
}

/** The text a field drawn with `was` is to show for `now`, or nothing where that is no other. */
export function nextText(was: string | undefined, now: string | undefined): string | undefined {
  return was === now ? undefined : (now ?? "");
}

/** Hands an event of `el` to its reducers, after which the control shows what its tile says. */
export function handled(el: HTMLElement, handle: () => void): void {
  try {
    handle();
  } finally {
    showDrawnValue(el);
  }
}

/**
 * Where a caret at `caret` in `was` is in the text that takes its place. What the user has just
 * typed or erased before it may be what `text` does not take up, so the text after it says where it
 * is, unless that has changed too.
 */
export function caretIn(text: string, was: string, caret: number): number {
  const after = was.slice(caret);
  return text.endsWith(after) ? text.length - after.length : Math.min(caret, text.length);
}

/**
 * Whether what the user has typed in `el` is what a browser cannot read, as `12x` is in a number
 * field and a date without its year. It gives the empty text for it.
 */
export const holdsNoText = (el: HTMLInputElement | HTMLTextAreaElement): boolean =>
  el.value === "" && el.validity?.badInput === true;

/** Shows `text` in the field `el`, and leaves the selection between the characters it was between. */
export function showText(el: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const { value: was, selectionStart, selectionEnd, selectionDirection } = el;
  if (was === text && !holdsNoText(el)) return;
  el.value = text;
  if (selectionStart === null || selectionEnd === null || activeIn(el) !== el) return;
  // Read back, since a `textarea` holds a CRLF of `text` as one character.
  const { value } = el;
  el.setSelectionRange(
    caretIn(value, was, selectionStart),
    caretIn(value, was, selectionEnd),
    selectionDirection ?? undefined,
  );
}

/** Ends the composition in `el` for the page, and lets the message of a word it refused show. */
function endComposition(el: HTMLElement): void {
  IME_COMPOSING.delete(el);
  const app = resolveApp(el);
  if (app && settleComposed(app, el)) app._rerender();
}

export function installCompositionGuard(el: HTMLElement): void {
  for (const composing of ["compositionstart", "compositionupdate"]) {
    el.addEventListener(composing, () => {
      IME_COMPOSING.add(el);
    });
  }
  // The field is the page's for a key the input method leaves to it, as an Enter that sends the text.
  el.addEventListener("keydown", (e) => {
    if (e.keyCode !== 229) endComposition(el);
  });
  el.addEventListener("compositionend", () => {
    endComposition(el);
    // Some browsers send the `input` of the composed text after this.
    setTimeout(() => showComposed(el));
  });
}

export function setHandlers(el: HTMLElement, next: InputHandlers): void {
  INPUT_STATE.set(el, next);
}

/** The handlers of the control `node` draws. `showAgain` is of the value it is drawn with, if any. */
export function inputHandlers(
  node: {
    bind?: string;
    bindPath?: BindSegment[];
    props?: TileProps;
  },
  showAgain?: () => void,
): InputHandlers {
  const h: InputHandlers = {};
  if (showAgain) h.showAgain = showAgain;
  if (node.bind !== undefined) h.bind = node.bind;
  if (node.bindPath !== undefined) h.bindPath = node.bindPath;
  if (node.props?.onInput) h.onInput = node.props.onInput;
  if (node.props?.onChange) h.onChange = node.props.onChange;
  if (node.props?.onClick) h.onClick = node.props.onClick;
  if (node.props?.el !== undefined) h.el = node.props.el;
  return h;
}

/** What an event on the control in `el` hands its reducers: what the tile is written with, and `now`, what the control holds. */
export function controlPayload(
  el: HTMLElement,
  state: InputHandlers,
  now: Record<string, unknown>,
): Record<string, unknown> {
  return eventPayload({ ...(state.el ?? {}), ...now }, el);
}

export function reconcileId(el: HTMLElement, node: { id?: unknown; props?: unknown }): void {
  const id = tileId(node);
  if (id) {
    if (el.id !== id) el.id = id;
  } else if (el.id) {
    el.removeAttribute("id");
  }
}

/** Update an input attribute only when it actually changed (avoids caret churn on happy-dom). */
export function setStringAttr(inp: HTMLElement, name: string, value: string | undefined): void {
  const current = inp.getAttribute(name);
  const next = value == null ? null : value;
  if (current === next) return;
  if (next === null) inp.removeAttribute(name);
  else inp.setAttribute(name, next);
}

/** The `contenteditable` of an `editable`, which holds text and no markup. */
export function editableMode(props: TileProps | undefined): "false" | "plaintext-only" {
  return props?.disabled === true || props?.readonly === true ? "false" : "plaintext-only";
}

/** What tells that an `editable` is a field of several lines, and the state a form control has of its own. */
export const editableAttrs = (
  props: TileProps | undefined,
): Record<string, string | undefined> => ({
  role: "textbox",
  "aria-multiline": "true",
  "aria-disabled": props?.disabled === true ? "true" : undefined,
  "aria-readonly": props?.readonly === true ? "true" : undefined,
  // A field that is for reading only can still have the focus.
  tabindex: props?.readonly === true && props.disabled !== true ? "0" : undefined,
});

export function applyControlState(el: HTMLElement, props?: TileProps): void {
  el.toggleAttribute("autofocus", props?.auto_focus === true);
  // Not `isContentEditable`, which an element inherits from the page around the app.
  if (el.dataset.kumikiTile === "editable") {
    for (const [name, value] of Object.entries(editableAttrs(props))) {
      setStringAttr(el, name, value);
    }
    const mode = editableMode(props);
    const isIn = (now: string): boolean => now === mode || (now === "true" && mode !== "false");
    // Set anew, the attribute has a browser forget what the user can undo.
    if (isIn(el.contentEditable)) return;
    el.setAttribute("contenteditable", mode);
    // A browser that does not know the mode takes the attribute for none.
    if (el.contentEditable !== mode) el.setAttribute("contenteditable", "true");
    return;
  }
  if ("disabled" in el) {
    (el as HTMLElement & { disabled: boolean }).disabled = props?.disabled === true;
  }
  if ("readOnly" in el) {
    (el as HTMLElement & { readOnly: boolean }).readOnly = props?.readonly === true;
  }
  // HTML gives a slider's range input the property and no meaning for it.
  if ("required" in el && (el as HTMLInputElement).type !== "range") {
    (el as HTMLElement & { required: boolean }).required = props?.required === true;
  }
  const auto = attrValue(props?.auto_complete);
  if (auto !== undefined) el.setAttribute("autocomplete", String(auto));
  else el.removeAttribute("autocomplete");
}

type ToggleKind = "check" | "switch";

function toggleHandlers(
  inp: HTMLInputElement,
  node: Parameters<TileRenderer<ToggleKind>>[0],
): InputHandlers {
  const { bind, checked = false, oneWay } = node;
  const isDrawn = oneWay || bind !== undefined;
  return isDrawn
    ? inputHandlers(node, () => {
        inp.checked = checked;
      })
    : inputHandlers(node);
}

/** The text after the box of a `check`, `radio` or `switch`, by the `legend` rule: a number shows its digits; a Bool or an empty Text shows nothing. */
export function boxLabelText(props: TileProps | undefined): string {
  const label = attrValue(props?.label);
  return label === undefined ? "" : String(label);
}

/** Shows that text as a trailing `<span>`. */
export function syncBoxLabel(wrap: HTMLElement, props: TileProps | undefined): void {
  const text = boxLabelText(props);
  const span = wrap.querySelector("span");
  if (!text) {
    span?.remove();
    return;
  }
  if (!span) {
    const s = document.createElement("span");
    s.textContent = text;
    wrap.appendChild(s);
  } else if (span.textContent !== text) {
    span.textContent = text;
  }
}

/** A checkbox wrapped in a label, shared by `check` and `switch`. */
export function toggleTile<K extends ToggleKind>(kind: K, role?: string): TileRenderer<K> {
  return (node) => {
    const wrap = document.createElement("label");
    wrap.dataset.kumikiTile = kind;
    const inp = document.createElement("input");
    inp.type = "checkbox";
    if (role) inp.setAttribute("role", role);
    inp.checked = node.checked === true;
    if (node.bind) bindDataset(inp, node.bind, node.bindPath);
    setHandlers(inp, toggleHandlers(inp, node));
    inp.addEventListener("change", () => {
      const state = INPUT_STATE.get(inp);
      if (state?.bind) {
        const app = liveApp(inp);
        if (app) writeBind(app, inp, state.bind, state.bindPath, inp.checked);
      }
      const { checked } = inp;
      handled(inp, () => {
        if (state?.onClick) state.onClick(state.el ?? {});
        if (state?.onChange) state.onChange({ ...(state.el ?? {}), checked });
      });
    });
    wrapControl(wrap, inp);
    syncBoxLabel(wrap, node.props);
    applyControlState(inp, node.props);
    return wrap;
  };
}

export const patchToggle: TilePatcher<ToggleKind> = (el, oldNode, newNode) => {
  const inp = el.firstElementChild as HTMLInputElement | null;
  if (inp) {
    const isDrawn = oldNode.checked !== undefined || newNode.checked !== undefined;
    if (isDrawn && !isLeftRefused(inp, oldNode.checked, newNode.checked)) {
      inp.checked = newNode.checked === true;
    }
    if (newNode.bind) bindDataset(inp, newNode.bind, newNode.bindPath);
    else clearBindDataset(inp);
    setHandlers(inp, toggleHandlers(inp, newNode));
  }
  syncBoxLabel(el, newNode.props);
  applyControlState(el.querySelector("input") ?? el, newNode.props);
};

/**
 * What an `editable`, or a part of one, has written in it. A browser writes a line break as a
 * newline or a `<br>`, or gives the line a block where it edits rich text only.
 */
export function writtenIn(content: Node): string {
  let text = "";
  const read = (node: Node): void => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) text += child.nodeValue;
      else if (child.nodeName === "BR") text += "\n";
      else {
        if (/^(DIV|P)$/.test(child.nodeName) && text && !text.endsWith("\n")) text += "\n";
        read(child);
      }
    }
  };
  read(content);
  return text;
}

/** The text an `editable` shows, without the line break that `drawnText` adds. */
export const textIn = (div: HTMLElement): string => writtenIn(div).replace(/\n$/, "");

/**
 * The `name` that a radio without a `group` is given for the browser alone: one for the `place` it
 * is bound to, in the view whose ids start with `ids`, and in the `copy` of its radios there. A DOM
 * may put it between quotes in a selector as it is.
 */
export const setNameOf = (place: string, ids: string, copy: number): string =>
  `${ids}:${copy || ""}:${place.replace(/["\\%]/g, encodeURIComponent)}`;

export const isSetName = (name: string): boolean => /^kumiki\d*:\d*:/.test(name);
