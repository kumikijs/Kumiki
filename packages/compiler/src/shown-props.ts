import { BUILTIN_TILES } from "./builtins.ts";
import { isDataAttr } from "./data-attrs.ts";

// The renderer writes each of these as text, and only `show` writes every value as one: without
// it a `Bytes` label is empty and a `Bytes` ARIA value is `104,105`.
const CAPTIONS: ReadonlyMap<string, string> = new Map([
  ["check", "label"],
  ["radio", "label"],
  ["switch", "label"],
  ["fieldset", "legend"],
  ["page", "title"],
]);

/** Whether the prop `prop`, written on a call of `tile`, reaches its renderer as its `show`. */
export function rendersThroughShow(tile: string, prop: string): boolean {
  if (prop === "aria" || prop.startsWith("aria-") || isDataAttr(prop)) return true;
  // A user tile's call-site prop replaces its root node's, which may be any of the captioned kinds.
  if (!BUILTIN_TILES.has(tile)) return prop === "label" || prop === "legend" || prop === "title";
  return CAPTIONS.get(tile) === prop;
}
