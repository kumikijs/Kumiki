import type { TilePatcher, TileRenderer } from "../../core.ts";
import { currentTheme, getRenderingApp, writeTileStyle } from "../../core.ts";

const ICON_SIZE_TOKENS: Record<string, string> = {
  sm: "16px",
  md: "24px",
  lg: "32px",
  xl: "48px",
};

/** Normalize an `icon` `size` prop to a CSS length. Default tracks font size. */
function resolveIconSize(raw: unknown): string {
  if (typeof raw === "number") return `${raw}px`;
  if (typeof raw === "string") {
    const token = ICON_SIZE_TOKENS[raw];
    if (token) return token;
    return raw;
  }
  return "1em";
}

function resolveIconPath(name: string): string | null {
  const themeIcons = currentTheme()?.icons;
  if (themeIcons && typeof themeIcons === "object") {
    const t = (themeIcons as Record<string, unknown>)[name];
    if (typeof t === "string" && t.length > 0) return t;
  }
  const builtin = getRenderingApp()?.icons?.[name];
  if (typeof builtin === "string" && builtin.length > 0) return builtin;
  return null;
}

function iconSvg(d: string, size: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.appendChild(path);
  return svg;
}

export const iconTile: TileRenderer<"icon"> = (node) => {
  const span = document.createElement("span");
  span.dataset.kumikiTile = "icon";
  span.dataset.kumikiIconName = node.name;
  const sizeRaw = node.props?.size;
  writeTileStyle(span, node.props, node.kind);

  const d = resolveIconPath(node.name);
  if (!d) {
    span.textContent = `[${node.name}]`;
    return span;
  }

  span.appendChild(iconSvg(d, resolveIconSize(sizeRaw)));
  return span;
};

export const iconPatcher: TilePatcher<"icon"> = (el, oldNode, newNode) => {
  const span = el as HTMLSpanElement;
  const sizeRaw = newNode.props?.size;
  writeTileStyle(span, newNode.props, newNode.kind);
  if (oldNode.name !== newNode.name) {
    span.dataset.kumikiIconName = newNode.name;
    const d = resolveIconPath(newNode.name);
    const existing = span.querySelector("svg");
    if (existing) span.removeChild(existing);
    const priorPlaceholder = span.childNodes.length === 0 ? null : span.firstChild;
    if (!d) {
      span.textContent = `[${newNode.name}]`;
      return;
    }
    if (priorPlaceholder && priorPlaceholder.nodeType === 3) span.removeChild(priorPlaceholder);
    span.appendChild(iconSvg(d, resolveIconSize(sizeRaw)));
    return;
  }
  const svg = span.querySelector("svg");
  if (svg) {
    const size = resolveIconSize(sizeRaw);
    if (svg.getAttribute("width") !== size) svg.setAttribute("width", size);
    if (svg.getAttribute("height") !== size) svg.setAttribute("height", size);
  }
};
