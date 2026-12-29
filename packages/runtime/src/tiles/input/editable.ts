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

/**
 * The content that shows `text` in an `editable`. The line break that ends a content starts no line,
 * so a text ending in one takes another, as a browser adds one when Enter is pressed at the end.
 */
export function drawnText(text: string): string {
  return text.endsWith("\n") ? `${text}\n` : text;
}

/**
 * The text an `editable` shows. A browser writes a line break as a newline or a `<br>`, or gives the
 * line a block where it edits rich text only.
 */
function textIn(div: HTMLElement): string {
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
  read(div);
  return text.replace(/\n$/, "");
}

function showEditable(div: HTMLElement, text: string): void {
  const was = textIn(div);
  if (was === text) return;
  const selection = activeIn(div) === div ? document.getSelection() : null;
  let caret: number | undefined;
  if (selection?.focusNode && div.contains(selection.focusNode)) {
    const before = document.createRange();
    before.setStart(div, 0);
    before.setEnd(selection.focusNode, selection.focusOffset);
    caret = before.toString().length;
  }
  div.textContent = drawnText(text);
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
  // A line break is part of the text, and spaces side by side are too.
  div.style.whiteSpace = "pre-wrap";
  const id = tileId(node);
  if (id) div.id = id;
  if (node.bind) bindDataset(div, node.bind, node.bindPath);
  div.textContent = drawnText(node.text ?? "");
  installCompositionGuard(div);
  setHandlers(div, handlersOf(div, node));
  div.addEventListener("input", () => {
    const state = INPUT_STATE.get(div);
    const value = textIn(div);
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
