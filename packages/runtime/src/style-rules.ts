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

/** What the name of a property in a rule may be: one that a program makes up may hold anything. */
export const isPropertyName = (name: string): boolean =>
  /^(--[\w\u0080-\u{10ffff}-]+|-?[a-z][a-z-]*)$/iu.test(name);

/** What a custom property takes as its own value, and does not hand on. */
const CSS_WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/i;

/**
 * What a rule says of `decl`, whose value it reads off the element, from the custom property `name`
 * that `held` is given for it: a value that changes leaves the rules as they are. Nothing for one
 * the browser cannot read, in place of which the element keeps what it has.
 */
export function readOffElement(
  [property, value]: StyleDecl,
  name: string,
  held: StyleDecl[],
  priority: "" | " !important" = " !important",
): StyleDecl[] {
  if (!isPropertyName(property) || !isReadable(property, value)) return [];
  if (CSS_WIDE.test(value.trim())) return [[property, `${value}${priority}`]];
  held.push([name, value]);
  return [[property, `var(${name})${priority}`]];
}

export const cssOf = (decls: readonly StyleDecl[]): string =>
  decls.map(([property, value]) => `${property}: ${value};`).join(" ");
