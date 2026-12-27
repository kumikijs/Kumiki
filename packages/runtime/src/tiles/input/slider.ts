import type { TilePatcher, TileProps, TileRenderer } from "../../core.ts";
import {
  applyControlState,
  bindDataset,
  clearBindDataset,
  INPUT_STATE,
  inputHandlers,
  liveApp,
  reconcileId,
  setHandlers,
  setStringAttr,
  tileId,
  writeBind,
} from "./_shared.ts";

/** The sliders being dragged, each with the value a pass gave it meanwhile. */
const DRAGGED = new WeakMap<HTMLInputElement, string | undefined>();

/** Leaves `inp` to the pointer from its press until the browser has reported where the drag ended. */
function trackDrag(inp: HTMLInputElement): void {
  inp.addEventListener("pointerdown", () => {
    DRAGGED.set(inp, undefined);
    const ended = new AbortController();
    const end = (): void => {
      ended.abort();
      // The `change` of a drag comes after the pointer is up.
      setTimeout(() => {
        const value = DRAGGED.get(inp);
        DRAGGED.delete(inp);
        if (value !== undefined) showValue(inp, value);
      });
    };
    for (const type of ["pointerup", "pointercancel"]) {
      window.addEventListener(type, end, { capture: true, signal: ended.signal });
    }
  });
}

function showValue(inp: HTMLInputElement, value: string): void {
  if (DRAGGED.has(inp)) DRAGGED.set(inp, value);
  else if (inp.value !== value) inp.value = value;
}

export const sliderTile: TileRenderer<"slider"> = (node) => {
  const inp = document.createElement("input");
  inp.dataset.kumikiTile = "slider";
  inp.type = "range";
  const id = tileId(node);
  if (id) inp.id = id;
  if (typeof node.min === "number") inp.min = String(node.min);
  if (typeof node.max === "number") inp.max = String(node.max);
  if (typeof node.step === "number") inp.step = String(node.step);
  if (node.bind) bindDataset(inp, node.bind, node.bindPath);
  if (node.value != null) inp.value = String(node.value);
  setHandlers(inp, inputHandlers(node));
  trackDrag(inp);
  inp.addEventListener("input", () => {
    const state = INPUT_STATE.get(inp);
    if (state?.bind) {
      const app = liveApp(inp);
      if (app) writeBind(app, inp, state.bind, state.bindPath, Number(inp.value));
    }
  });
  inp.addEventListener("change", () => {
    const state = INPUT_STATE.get(inp);
    if (state?.onChange) state.onChange({ ...(state.el ?? {}), value: Number(inp.value) });
  });
  applyControlState(inp, node.props);
  return inp;
};

export const sliderPatcher: TilePatcher<"slider"> = (el, _oldNode, newNode) => {
  const inp = el as HTMLInputElement;
  reconcileId(inp, newNode);
  if (typeof newNode.min === "number") setStringAttr(inp, "min", String(newNode.min));
  if (typeof newNode.max === "number") setStringAttr(inp, "max", String(newNode.max));
  if (typeof newNode.step === "number") setStringAttr(inp, "step", String(newNode.step));
  if (newNode.bind) bindDataset(inp, newNode.bind, newNode.bindPath);
  else clearBindDataset(inp);
  if (newNode.value != null) showValue(inp, String(newNode.value));
  setHandlers(inp, inputHandlers(newNode));
  applyControlState(el, (newNode as { props?: TileProps }).props);
};
