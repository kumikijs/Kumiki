import type { TilePatcher, TileProps, TileRenderer } from "../../core.ts";
import { pageState } from "../../core.ts";
import {
  applyControlState,
  bindDataset,
  clearBindDataset,
  handled,
  INPUT_STATE,
  type InputHandlers,
  inputHandlers,
  isLeftRefused,
  liveApp,
  reconcileId,
  setHandlers,
  setStringAttr,
  tileId,
  writeBind,
} from "./_shared.ts";

/** The sliders being dragged, each with the value a pass gave it meanwhile. */
const DRAGGED = /* @__PURE__ */ pageState(
  "draggedSliders",
  () => new WeakMap<HTMLInputElement, string | undefined>(),
);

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

function applyScale(inp: HTMLInputElement, node: Parameters<TileRenderer<"slider">>[0]): void {
  for (const name of ["min", "max", "step"] as const) {
    const at = node[name];
    setStringAttr(inp, name, typeof at === "number" ? String(at) : undefined);
  }
}

function handlersOf(
  inp: HTMLInputElement,
  node: Parameters<TileRenderer<"slider">>[0],
): InputHandlers {
  const { value } = node;
  return value == null
    ? inputHandlers(node)
    : inputHandlers(node, () => showValue(inp, String(value)));
}

export const sliderTile: TileRenderer<"slider"> = (node) => {
  const inp = document.createElement("input");
  inp.dataset.kumikiTile = "slider";
  inp.type = "range";
  const id = tileId(node);
  if (id) inp.id = id;
  applyScale(inp, node);
  if (node.bind) bindDataset(inp, node.bind, node.bindPath);
  if (node.value != null) inp.value = String(node.value);
  setHandlers(inp, handlersOf(inp, node));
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
    handled(inp, () => state?.onChange?.({ ...(state.el ?? {}), value: Number(inp.value) }));
  });
  applyControlState(inp, node.props);
  return inp;
};

export const sliderPatcher: TilePatcher<"slider"> = (el, oldNode, newNode) => {
  const inp = el as HTMLInputElement;
  reconcileId(inp, newNode);
  applyScale(inp, newNode);
  if (newNode.bind) bindDataset(inp, newNode.bind, newNode.bindPath);
  else clearBindDataset(inp);
  const { value } = newNode;
  if (value != null && !isLeftRefused(inp, oldNode.value, value)) showValue(inp, String(value));
  setHandlers(inp, handlersOf(inp, newNode));
  applyControlState(el, (newNode as { props?: TileProps }).props);
};
