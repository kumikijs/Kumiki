import { type TilePatcher, type TileRenderer, writeTileStyle } from "../../core.ts";

export const textTile: TileRenderer<"text"> = (node) => {
  const span = document.createElement("span");
  span.dataset.kumikiTile = "text";
  span.textContent = node.text;
  writeTileStyle(span, node.props, node.kind);
  return span;
};

export const textPatcher: TilePatcher<"text"> = (el, _oldNode, newNode) => {
  const span = el as HTMLSpanElement;
  if (span.textContent !== newNode.text) span.textContent = newNode.text;
  writeTileStyle(span, newNode.props, newNode.kind);
};
