import { type AppStyles, type StyleDecl, writeSheet } from "./core.ts";
import { textHash } from "./text-hash.ts";

/** What each sheet of an app has rules for, by their names. */
const HELD = new WeakMap<AppStyles, Map<string, Map<string, string>>>();

/**
 * The name of the rules made from `key`: its hash, so that another app in the page has the same
 * rules under it, and one more of its own where `held` has something else under that.
 */
export function ruleName(key: string, held: ReadonlyMap<string, string>): string {
  let name = textHash(key);
  while ((held.get(name) ?? key) !== key) name += "_";
  return name;
}

/** The name of the rules made from `key`, which the sheet `sheet` of an app holds from now on. */
export function ruleSet(
  styles: AppStyles,
  sheet: string,
  key: string,
  rules: (name: string) => string,
): string {
  const sheets = HELD.get(styles) ?? new Map<string, Map<string, string>>();
  HELD.set(styles, sheets);
  const held = sheets.get(sheet) ?? new Map<string, string>();
  sheets.set(sheet, held);
  const name = ruleName(key, held);
  if (!held.has(name)) {
    held.set(name, key);
    const id = `kumiki-${sheet}-${styles.key}`;
    writeSheet(id, `${styles.sheets.get(id)?.css ?? ""}${rules(name)}`, styles);
  }
  return name;
}

/** Whether the browser takes `value` for `property`. It drops one it cannot read. */
export function isReadable(property: string, value: string): boolean {
  const { style } = document.createElement("i");
  style.setProperty(property, value);
  return style.length > 0;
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
