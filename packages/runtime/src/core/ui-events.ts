import type { KeyPress } from "../key-chord.ts";
import { resolveApp } from "./rendering.ts";
import type { EventHandler, TileProps } from "./types.ts";
import { eventPayload, noteVolatileTile } from "./volatile-control.ts";

type UiHandlerSlot = {
  onKeyDown?: EventHandler;
  onMouseEnter?: EventHandler;
  onFocus?: EventHandler;
  onBlur?: EventHandler;
  el?: Record<string, unknown>;
};

const UI_HANDLER_STATE = new WeakMap<HTMLElement, UiHandlerSlot>();

const UI_HANDLER_LISTENING = new WeakSet<HTMLElement>();

/** For a press on its way up, the reducers that each app has run for it. */
const HEARD = new WeakMap<Event, Map<unknown, Set<string>>>();

function heardBy(app: unknown, e: Event): Set<string> {
  const byApp = HEARD.get(e) ?? new Map<unknown, Set<string>>();
  const heard = byApp.get(app) ?? new Set<string>();
  HEARD.set(e, byApp.set(app, heard));
  return heard;
}

const slotHasHandler = (slot: UiHandlerSlot): boolean =>
  Boolean(slot.onKeyDown ?? slot.onMouseEnter ?? slot.onFocus ?? slot.onBlur);

function toUiHandlerSlot(props?: TileProps): UiHandlerSlot {
  const slot: UiHandlerSlot = {};
  if (!props) return slot;
  if (props.onKeyDown) slot.onKeyDown = props.onKeyDown;
  if (props.onMouseEnter) slot.onMouseEnter = props.onMouseEnter;
  if (props.onFocus) slot.onFocus = props.onFocus;
  if (props.onBlur) slot.onBlur = props.onBlur;
  if (props.el !== undefined) slot.el = props.el;
  return slot;
}

export function refreshUiHandlerSlot(el: HTMLElement, props?: TileProps): void {
  noteVolatileTile(el, props);
  const slot = toUiHandlerSlot(props);
  UI_HANDLER_STATE.set(el, slot);
  if (slotHasHandler(slot)) installUiEventListeners(el);
}

export function applyUiEventHandlers(el: HTMLElement, props?: TileProps): void {
  if (!props) return;
  noteVolatileTile(el, props);
  const slot = toUiHandlerSlot(props);
  if (!slotHasHandler(slot)) return;
  UI_HANDLER_STATE.set(el, slot);
  installUiEventListeners(el);
}

/**
 * Whether an input method takes the key: to compose a word, choose among its conversions or confirm
 * one. The code alone tells: Safari has ended the composition by the key that confirmed it, and an
 * Android keyboard presses Enter with the word before it still open. Android has the code for each
 * key it does not name, too, whatever is typed.
 */
const isForInputMethod = ({ keyCode, key }: KeyboardEvent): boolean =>
  keyCode === 229 && key !== "Unidentified";

/** What `ui.key` tells of a press. */
function pressed(e: KeyboardEvent): KeyPress {
  // AltGr types a character, and Windows has it as both of the keys it stands for.
  const isAltGr = e.getModifierState("AltGraph");
  return {
    key: e.key,
    code: e.code,
    shift: e.shiftKey,
    ctrl: e.ctrlKey && !isAltGr,
    alt: e.altKey && !isAltGr,
    meta: e.metaKey,
  };
}

/** Register the four native listeners, once per element. */
function installUiEventListeners(el: HTMLElement): void {
  if (UI_HANDLER_LISTENING.has(el)) return;
  UI_HANDLER_LISTENING.add(el);
  el.addEventListener("keydown", (e) => {
    const state = UI_HANDLER_STATE.get(el);
    // A browser that fills in a field sends it a `keydown` of no key.
    if (!state?.onKeyDown || !("getModifierState" in e) || isForInputMethod(e)) return;
    const press = pressed(e);
    const payload = { ...(state.el ?? {}), ...press };
    const isTaken = state.onKeyDown(
      eventPayload(payload, el, e.target as Element),
      press,
      heardBy(resolveApp(el), e),
    );
    if (isTaken === true) e.preventDefault();
  });
  el.addEventListener("mouseenter", () => {
    const state = UI_HANDLER_STATE.get(el);
    if (state?.onMouseEnter) state.onMouseEnter(eventPayload(state.el ?? {}, el));
  });
  el.addEventListener("focus", () => {
    const state = UI_HANDLER_STATE.get(el);
    if (state?.onFocus) state.onFocus(eventPayload(state.el ?? {}, el));
  });
  el.addEventListener("blur", () => {
    const state = UI_HANDLER_STATE.get(el);
    if (state?.onBlur) state.onBlur(eventPayload(state.el ?? {}, el));
  });
}
