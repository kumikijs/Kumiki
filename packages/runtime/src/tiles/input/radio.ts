import type { TilePatcher, TileProps, TileRenderer } from "../../core.ts";
import { pageState, wrapControl } from "../../core.ts";
import {
  applyControlState,
  bindDataset,
  clearBindDataset,
  controlPayload,
  INPUT_STATE,
  type InputHandlers,
  inputHandlers,
  liveApp,
  setHandlers,
  setStringAttr,
  showDrawnValue,
  syncBoxLabel,
  valueKey,
  writeBind,
} from "./_shared.ts";

const RADIO_VALUE = /* @__PURE__ */ pageState(
  "radioValue",
  () => new WeakMap<HTMLElement, unknown>(),
);

// The bind writes the value itself; the attribute carries only its key, the one the served
// radio carries, so both render paths mark up the same `value`.
function setRadioValue(inp: HTMLInputElement, value: unknown): void {
  if (value === undefined) {
    RADIO_VALUE.delete(inp);
    inp.removeAttribute("value");
    return;
  }
  RADIO_VALUE.set(inp, value);
  const key = valueKey(value);
  if (inp.getAttribute("value") !== key) inp.setAttribute("value", key);
}

function handlersOf(
  inp: HTMLInputElement,
  node: Parameters<TileRenderer<"radio">>[0],
): InputHandlers {
  const { selected } = node;
  return selected === undefined
    ? inputHandlers(node)
    : inputHandlers(node, () => {
        inp.checked = selected;
      });
}

/** The radios the browser lets one be chosen of with `inp`, that one included. */
function radiosBeside(inp: HTMLInputElement): HTMLInputElement[] {
  if (!inp.name) return [inp];
  const root = inp.getRootNode() as Document | ShadowRoot;
  return [...root.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(
    (other) => other.name === inp.name && other.form === inp.form,
  );
}

export const radioTile: TileRenderer<"radio"> = (node) => {
  const wrap = document.createElement("label");
  wrap.dataset.kumikiTile = "radio";
  const inp = document.createElement("input");
  inp.type = "radio";
  if (node.group) inp.name = String(node.group);
  inp.checked = !!node.selected;
  wrapControl(wrap, inp);
  syncBoxLabel(wrap, node.props);
  if (node.bind) bindDataset(inp, node.bind, node.bindPath);
  setHandlers(inp, handlersOf(inp, node));
  setRadioValue(inp, node.value);
  inp.addEventListener("change", () => {
    const state = INPUT_STATE.get(inp);
    if (state?.bind && inp.checked && RADIO_VALUE.has(inp)) {
      const app = liveApp(inp);
      if (app) writeBind(app, inp, state.bind, state.bindPath, RADIO_VALUE.get(inp));
    }
    const { checked } = inp;
    try {
      if (state?.onClick) state.onClick(controlPayload(wrap, state, {}));
      if (state?.onChange) state.onChange(controlPayload(wrap, state, { checked }));
    } finally {
      // Choosing one has cleared the one chosen before, which gets no event of its own.
      for (const radio of radiosBeside(inp)) showDrawnValue(radio);
    }
  });
  applyControlState(inp, node.props);
  return wrap;
};

export const radioPatcher: TilePatcher<"radio"> = (el, oldNode, newNode) => {
  const wrap = el as HTMLLabelElement;
  const inp = wrap.firstElementChild as HTMLInputElement | null;
  if (inp) {
    setStringAttr(inp, "name", newNode.group ? String(newNode.group) : undefined);
    if (oldNode.selected !== undefined || newNode.selected !== undefined) {
      inp.checked = !!newNode.selected;
    }
    if (newNode.bind) bindDataset(inp, newNode.bind, newNode.bindPath);
    else clearBindDataset(inp);
    setHandlers(inp, handlersOf(inp, newNode));
    setRadioValue(inp, newNode.value);
  }
  syncBoxLabel(wrap, newNode.props);
  applyControlState(el.querySelector("input") ?? el, (newNode as { props?: TileProps }).props);
};
