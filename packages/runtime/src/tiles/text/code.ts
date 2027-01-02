import { asDefaults, ensureStyleNode, type TilePatcher, type TileRenderer } from "../../core.ts";

export const CODE_CSS: string = asDefaults(
  '[data-kumiki-tile="code"] { max-width: 100%; overflow-x: auto }',
);

export const codeTile: TileRenderer<"code"> = (node) => {
  ensureStyleNode("kumiki-code", CODE_CSS);
  const pre = document.createElement("pre");
  pre.dataset.kumikiTile = "code";
  const code = document.createElement("code");
  code.textContent = node.text;
  if (node.lang) code.dataset.lang = node.lang;
  pre.appendChild(code);
  return pre;
};

export const codePatcher: TilePatcher<"code"> = (el, oldNode, newNode) => {
  const pre = el as HTMLPreElement;
  const code = pre.querySelector("code");
  if (code && code.textContent !== newNode.text) code.textContent = newNode.text;
  if (code) {
    if (newNode.lang != null) {
      if (code.dataset.lang !== newNode.lang) code.dataset.lang = newNode.lang;
    } else if (oldNode.lang != null) {
      delete code.dataset.lang;
    }
  }
};
