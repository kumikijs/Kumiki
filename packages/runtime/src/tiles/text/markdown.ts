import { getRenderingApp, type TileNode, type TilePatcher, type TileRenderer } from "../../core.ts";
import { type MarkdownElement, type MarkdownNode, parseMarkdown } from "../../markdown.ts";
import { targetDisposition } from "../../router.ts";
import { linkElement, retargetLink } from "./link.ts";

/** What each tile shows, so that a new text is compared with it node by node. */
const DRAWN = new WeakMap<HTMLElement, MarkdownNode[]>();

/** The `link` tile a link in the text is. The text cannot say `external`, so another site's is. */
export function markdownLink(
  node: MarkdownElement,
  base: string | undefined,
): Extract<TileNode, { kind: "link" }> {
  const to = node.to ?? "";
  return {
    kind: "link",
    to,
    text: textOf(node),
    props: { external: targetDisposition(to, base) === "browser" },
  };
}

const textOf = (node: MarkdownNode): string =>
  typeof node === "string" ? node : node.children.map(textOf).join("");

function draw(node: MarkdownNode): Node {
  if (typeof node === "string") return document.createTextNode(node);
  let el: HTMLElement;
  if (node.tag === "a") {
    el = linkElement(markdownLink(node, getRenderingApp()?._base), true);
    el.textContent = "";
  } else {
    el = document.createElement(node.tag);
    // A long line of code scrolls in its block, and does not widen the page.
    if (node.tag === "pre") el.style.overflowX = "auto";
  }
  for (const [name, value] of Object.entries(node.attrs ?? {})) el.setAttribute(name, value);
  append(el, node.children);
  return el;
}

/** One by one, since a long text has more nodes than a call takes arguments. */
function append(el: Element, nodes: MarkdownNode[]): void {
  for (const node of nodes) el.append(draw(node));
}

function same(a: MarkdownNode | undefined, b: MarkdownNode | undefined): boolean {
  if (typeof a !== "object" || typeof b !== "object") return a === b;
  return a.tag === b.tag && a.to === b.to && sameAttrs(a, b) && sameAll(a.children, b.children);
}

const sameAll = (a: MarkdownNode[], b: MarkdownNode[]): boolean =>
  a.length === b.length && a.every((child, i) => same(child, b[i]));

function sameAttrs(a: MarkdownElement, b: MarkdownElement): boolean {
  const names = Object.keys({ ...a.attrs, ...b.attrs });
  return names.every((name) => a.attrs?.[name] === b.attrs?.[name]);
}

/** Has `el` show `next` where it shows `was`, keeping the nodes at either end that both have. */
function patchChildren(el: Element, was: MarkdownNode[], next: MarkdownNode[]): void {
  const shorter = Math.min(was.length, next.length);
  let first = 0;
  while (first < shorter && same(was[first], next[first])) first++;
  let last = 0;
  while (last < shorter - first && same(was.at(-1 - last), next.at(-1 - last))) last++;

  const changed = Array.from(el.childNodes).slice(first, was.length - last);
  const after = el.childNodes[was.length - last] ?? null;
  for (const [i, node] of next.slice(first, next.length - last).entries()) {
    const dom = changed[i];
    if (dom === undefined) el.insertBefore(draw(node), after);
    else patch(dom as ChildNode, was[first + i] ?? "", node);
  }
  for (const dom of changed.slice(next.length - last - first)) dom.remove();
}

function patch(dom: ChildNode, was: MarkdownNode, next: MarkdownNode): void {
  if (was === next) return;
  if (typeof was === "string" && typeof next === "string" && dom instanceof Text) {
    // Data that is set anew loses what is selected in it.
    if (next.startsWith(was)) dom.appendData(next.slice(was.length));
    else dom.data = next;
    return;
  }
  // A page translated by the browser has an element of its own where a text was.
  if (typeof was === "string" || typeof next === "string" || was.tag !== next.tag) {
    dom.replaceWith(draw(next));
    return;
  }
  const el = dom as HTMLElement;
  for (const name of Object.keys(was.attrs ?? {})) {
    if (next.attrs?.[name] === undefined) el.removeAttribute(name);
  }
  for (const [name, value] of Object.entries(next.attrs ?? {})) el.setAttribute(name, value);
  patchChildren(el, was.children, next.children);
  if (next.tag === "a") {
    retargetLink(el as HTMLAnchorElement, markdownLink(next, getRenderingApp()?._base));
  }
}

export const markdownTile: TileRenderer<"markdown"> = (node) => {
  const div = document.createElement("div");
  div.dataset.kumikiTile = "markdown";
  const nodes = parseMarkdown(node.text ?? "");
  append(div, nodes);
  DRAWN.set(div, nodes);
  return div;
};

export const markdownPatcher: TilePatcher<"markdown"> = (el, oldNode, newNode) => {
  const text = newNode.text ?? "";
  if (text === (oldNode.text ?? "")) return;
  const next = parseMarkdown(text);
  patchChildren(el, DRAWN.get(el) ?? parseMarkdown(oldNode.text ?? ""), next);
  DRAWN.set(el, next);
};
