import type { TilePatcher, TileProps, TileRenderer } from "../../core.ts";
import { activeIn } from "../../core.ts";
import {
  applyControlState,
  bindDataset,
  caretIn,
  clearBindDataset,
  controlPayload,
  handled,
  IME_COMPOSING,
  INPUT_STATE,
  type InputHandlers,
  inputHandlers,
  installCompositionGuard,
  liveApp,
  reconcileId,
  setHandlers,
  showDrawnValue,
  tileId,
  writeBind,
} from "./_shared.ts";

function showEditable(div: HTMLElement, text: string): void {
  const was = div.textContent ?? "";
  if (was === text) return;
  const selection = activeIn(div) === div ? document.getSelection() : null;
  let caret: number | undefined;
  if (selection?.focusNode && div.contains(selection.focusNode)) {
    const before = document.createRange();
    before.setStart(div, 0);
    before.setEnd(selection.focusNode, selection.focusOffset);
    caret = before.toString().length;
  }
  div.textContent = text;
  if (caret !== undefined) selection?.collapse(div.firstChild ?? div, caretIn(text, was, caret));
}

function handlersOf(
  div: HTMLElement,
  node: Parameters<TileRenderer<"editable">>[0],
): InputHandlers {
  const { text, own } = node;
  return own ? inputHandlers(node) : inputHandlers(node, () => showEditable(div, text));
}

export const editableTile: TileRenderer<"editable"> = (node) => {
  const div = document.createElement("div");
  div.dataset.kumikiTile = "editable";
  div.contentEditable = "true";
  const id = tileId(node);
  if (id) div.id = id;
  if (node.bind) bindDataset(div, node.bind, node.bindPath);
  div.textContent = node.text ?? "";
  installCompositionGuard(div);
  setHandlers(div, handlersOf(div, node));
  div.addEventListener("input", () => {
    const state = INPUT_STATE.get(div);
    const value = div.textContent ?? "";
    if (state?.bind) {
      const app = liveApp(div);
      if (app) writeBind(app, div, state.bind, state.bindPath, value);
    }
    const onInput = state?.onInput;
    if (onInput) handled(div, () => onInput(controlPayload(div, state, { value })));
  });
  // An element that is no form control has no `change`: the edit ends as the user leaves it.
  div.addEventListener("blur", () => showDrawnValue(div));
  applyControlState(div, node.props);
  return div;
};

export const editablePatcher: TilePatcher<"editable"> = (el, oldNode, newNode) => {
  const div = el as HTMLDivElement;
  reconcileId(div, newNode);
  if (newNode.bind) bindDataset(div, newNode.bind, newNode.bindPath);
  else clearBindDataset(div);
  const usersOwn = oldNode.own && newNode.own;
  if (!usersOwn && !IME_COMPOSING.has(div)) showEditable(div, newNode.text ?? "");
  setHandlers(div, handlersOf(div, newNode));
  applyControlState(div, (newNode as { props?: TileProps }).props);
};
