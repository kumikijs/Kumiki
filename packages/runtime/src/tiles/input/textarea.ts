import type { TilePatcher, TileProps, TileRenderer } from "../../core.ts";
import {
  applyControlState,
  bindDataset,
  clearBindDataset,
  controlPayload,
  handled,
  IME_COMPOSING,
  INPUT_STATE,
  type InputHandlers,
  inputHandlers,
  installCompositionGuard,
  liveApp,
  nextText,
  reconcileId,
  setHandlers,
  setStringAttr,
  showText,
  tileId,
  writeBind,
} from "./_shared.ts";

function handlersOf(
  ta: HTMLTextAreaElement,
  node: Parameters<TileRenderer<"textarea">>[0],
): InputHandlers {
  const { value } = node;
  return value === undefined ? inputHandlers(node) : inputHandlers(node, () => showText(ta, value));
}

export const textareaTile: TileRenderer<"textarea"> = (node) => {
  const ta = document.createElement("textarea");
  ta.dataset.kumikiTile = "textarea";
  if (node.rows) ta.rows = node.rows;
  if (node.placeholder) ta.placeholder = node.placeholder;
  const id = tileId(node);
  if (id) ta.id = id;
  if (node.bind) bindDataset(ta, node.bind, node.bindPath);
  ta.value = node.value ?? "";
  installCompositionGuard(ta);
  setHandlers(ta, handlersOf(ta, node));
  ta.addEventListener("input", () => {
    const state = INPUT_STATE.get(ta);
    if (state?.bind) {
      const app = liveApp(ta);
      if (app) writeBind(app, ta, state.bind, state.bindPath, ta.value);
    }
    const onInput = state?.onInput;
    if (onInput) handled(ta, () => onInput(controlPayload(ta, state, { value: ta.value })));
  });
  ta.addEventListener("change", () => {
    const state = INPUT_STATE.get(ta);
    handled(ta, () => state?.onChange?.(controlPayload(ta, state, { value: ta.value })));
  });
  applyControlState(ta, node.props);
  return ta;
};

export const textareaPatcher: TilePatcher<"textarea"> = (el, oldNode, newNode) => {
  const ta = el as HTMLTextAreaElement;
  setStringAttr(ta, "rows", newNode.rows ? String(newNode.rows) : undefined);
  setStringAttr(ta, "placeholder", newNode.placeholder || undefined);
  reconcileId(ta, newNode);
  if (newNode.bind) bindDataset(ta, newNode.bind, newNode.bindPath);
  else clearBindDataset(ta);
  const nextValue = nextText(oldNode.value, newNode.value);
  if (nextValue !== undefined && !IME_COMPOSING.has(ta)) showText(ta, nextValue);
  setHandlers(ta, handlersOf(ta, newNode));
  applyControlState(el, (newNode as { props?: TileProps }).props);
};
