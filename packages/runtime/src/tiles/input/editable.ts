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
  nextText,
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
 * What an `editable`, or a part of one, has written in it. A browser writes a line break as a
 * newline or a `<br>`, or gives the line a block where it edits rich text only.
 */
function writtenIn(content: Node): string {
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
  read(content);
  return text;
}

/** The text an `editable` shows, without the line break that `drawnText` adds. */
export const textIn = (div: HTMLElement): string => writtenIn(div).replace(/\n$/, "");

type Place = { startContainer: Node; startOffset: number; endContainer: Node; endOffset: number };

/** What is selected on the page around `div`. */
function selectedAround(div: HTMLElement, selection: Selection): Place | undefined {
  const root = div.getRootNode();
  // Of a shadow tree the selection itself names only the host. Not every DOM can be asked for more.
  if (root instanceof ShadowRoot && selection.getComposedRanges) {
    return selection.getComposedRanges({ shadowRoots: [root] })[0];
  }
  return selection.rangeCount > 0 ? selection.getRangeAt(0) : undefined;
}

/** How many characters of `div` come before a place in it. */
function charactersBefore(div: HTMLElement, node: Node, offset: number): number {
  const before = document.createRange();
  before.setStart(div, 0);
  before.setEnd(node, offset);
  return writtenIn(before.cloneContents()).length;
}

/** Shows `text` in `div`, and leaves the selection between the characters it was between. */
function showEditable(div: HTMLElement, text: string): void {
  const was = textIn(div);
  if (was === text) return;
  const selection = activeIn(div) === div ? document.getSelection() : null;
  const at = selection && selectedAround(div, selection);
  const ends =
    at && div.contains(at.startContainer) && div.contains(at.endContainer)
      ? [
          charactersBefore(div, at.startContainer, at.startOffset),
          charactersBefore(div, at.endContainer, at.endOffset),
        ]
      : undefined;
  div.textContent = drawnText(text);
  if (!ends) return;
  const [start = 0, end = 0] = ends.map((place) => caretIn(text, was, place));
  const shown = div.firstChild ?? div;
  selection?.setBaseAndExtent(shown, start, shown, end);
}

function handlersOf(
  div: HTMLElement,
  node: Parameters<TileRenderer<"editable">>[0],
): InputHandlers {
  const { text = "", oneWay } = node;
  return oneWay ? inputHandlers(node, () => showEditable(div, text)) : inputHandlers(node);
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
  const text = nextText(oldNode.text, newNode.text);
  if (text !== undefined && !IME_COMPOSING.has(div)) showEditable(div, text);
  setHandlers(div, handlersOf(div, newNode));
  applyControlState(div, (newNode as { props?: TileProps }).props);
};
