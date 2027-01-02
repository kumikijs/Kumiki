import type { TilePatcher, TileProps, TileRenderer } from "../../core.ts";
import { getRenderingView, pageState, wrapControl } from "../../core.ts";
import {
  applyControlState,
  bindDataset,
  clearBindDataset,
  controlPayload,
  INPUT_STATE,
  type InputHandlers,
  inputHandlers,
  isLeftRefused,
  isSetName,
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

/** The documents and shadow roots whose forms leave the names of sets out of what they send. */
const TREES = /* @__PURE__ */ pageState("radioTrees", () => new WeakSet<Node>());

function leaveOutOfForms(view: Element): void {
  // The form may be one of the page around the app, which the browser sends itself.
  for (const tree of [view.ownerDocument, view.getRootNode()]) {
    if (TREES.has(tree)) continue;
    TREES.add(tree);
    tree.addEventListener("formdata", (e) => {
      const { formData } = e as FormDataEvent;
      for (const name of [...formData.keys()]) if (isSetName(name)) formData.delete(name);
    });
  }
}

/** The name that makes a radio one of a set. Those in one are one Tab stop, which the arrow keys move in. */
function setName({ group, set }: Parameters<TileRenderer<"radio">>[0]): string | undefined {
  const view = getRenderingView();
  if (!group && set && view) leaveOutOfForms(view);
  return group ? String(group) : set;
}

export const radioTile: TileRenderer<"radio"> = (node) => {
  const wrap = document.createElement("label");
  wrap.dataset.kumikiTile = "radio";
  const inp = document.createElement("input");
  inp.type = "radio";
  const name = setName(node);
  if (name) inp.name = name;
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
    setStringAttr(inp, "name", setName(newNode));
    const [was, now] = [oldNode.selected, newNode.selected];
    const isDrawn = was !== undefined || now !== undefined;
    const isLeft = (radio: HTMLInputElement) => isLeftRefused(radio, was, now);
    // Choosing one the slot refused has cleared the one the slot holds.
    if (isDrawn && inp.checked !== !!now && !radiosBeside(inp).some(isLeft)) inp.checked = !!now;
    if (newNode.bind) bindDataset(inp, newNode.bind, newNode.bindPath);
    else clearBindDataset(inp);
    setHandlers(inp, handlersOf(inp, newNode));
    setRadioValue(inp, newNode.value);
  }
  syncBoxLabel(wrap, newNode.props);
  applyControlState(el.querySelector("input") ?? el, (newNode as { props?: TileProps }).props);
};
