import type { TilePatcher, TileProps, TileRenderer } from "../../core.ts";
import { attrValue } from "../../core.ts";
import {
  applyControlState,
  bindDataset,
  clearBindDataset,
  controlPayload,
  INPUT_STATE,
  type InputHandlers,
  inputHandlers,
  liveApp,
  reconcileId,
  setHandlers,
  setStringAttr,
  showDrawnValue,
  tileId,
  valueKey,
  writeBind,
} from "./_shared.ts";

const RADIO_VALUE = new WeakMap<HTMLElement, unknown>();

/** The text after the box as a trailing `<span>`, by check.ts's `boxLabelText` rule; spelled out here because each tile module ships on its own. */
function syncLabel(wrap: HTMLElement, props: TileProps | undefined): void {
  const label = attrValue(props?.label);
  const text = label === undefined ? "" : String(label);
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
  const id = tileId(node);
  if (id) wrap.id = id;
  const inp = document.createElement("input");
  inp.type = "radio";
  if (node.group) inp.name = String(node.group);
  inp.checked = !!node.selected;
  wrap.appendChild(inp);
  syncLabel(wrap, node.props);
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
  reconcileId(wrap, newNode);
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
  syncLabel(wrap, newNode.props);
  applyControlState(el.querySelector("input") ?? el, (newNode as { props?: TileProps }).props);
};
