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

function applyScale(inp: HTMLInputElement, node: Parameters<TileRenderer<"slider">>[0]): void {
  for (const name of ["min", "max", "step"] as const) {
    const at = node[name];
    setStringAttr(inp, name, typeof at === "number" ? String(at) : undefined);
  }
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
  setHandlers(inp, inputHandlers(node));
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
  applyScale(inp, newNode);
  if (newNode.bind) bindDataset(inp, newNode.bind, newNode.bindPath);
  else clearBindDataset(inp);
  if (newNode.value != null) {
    const nextValue = String(newNode.value);
    // A bound slider being dragged is left to its own `input` writes; one without a bind has none, and a slider keeps focus after the drag, so it follows each pass.
    const dragged = newNode.bind && document.activeElement === inp;
    if (inp.value !== nextValue && !dragged) inp.value = nextValue;
  }
  setHandlers(inp, inputHandlers(newNode));
  applyControlState(el, (newNode as { props?: TileProps }).props);
};
