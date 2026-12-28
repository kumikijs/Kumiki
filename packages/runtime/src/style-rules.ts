import { ensureStyleNode, getRenderingApp, type StyleDecl, stylesOf } from "./core.ts";
import { textHash } from "./text-hash.ts";

/** What each sheet has rules for, by their names. */
const HELD = new WeakMap<HTMLStyleElement, Map<string, string>>();

/**
 * The name of the rules made from `key`: its hash, so that another app in the page has the same
 * rules under it, and one more of its own where `held` has something else under that.
 */
export function ruleName(key: string, held: ReadonlyMap<string, string>): string {
  let name = textHash(key);
  while ((held.get(name) ?? key) !== key) name += "_";
  return name;
}

/** The name of the rules made from `key`, which the app's sheet `sheet` holds from now on. */
export function ruleSet(sheet: string, key: string, rules: (name: string) => string): string {
  const node = ensureStyleNode(`kumiki-${sheet}-${stylesOf(getRenderingApp())?.key ?? ""}`, "");
  const held = HELD.get(node) ?? new Map<string, string>();
  HELD.set(node, held);
  const name = ruleName(key, held);
  if (!held.has(name)) {
    held.set(name, key);
    node.appendChild(document.createTextNode(rules(name)));
  }
  return name;
}

/**
 * `decls` as CSS text. Written by the browser, so that no value reaches past its declaration, and
 * each on its own, since a shorthand that holds a `var()` has no text once a longhand is beside it.
 */
export function importantCss(decls: StyleDecl[]): string {
  const { style } = document.createElement("i");
  const texts = decls.map(([property, value]) => {
    style.cssText = "";
    style.setProperty(property, value, "important");
    return style.cssText;
  });
  return texts.filter((text) => text !== "").join(" ");
}
