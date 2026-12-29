import {
  type AppStyles,
  drawnBy,
  getRenderingApp,
  mapWeight,
  pickForViewport,
  propStyleDecls,
  type StyleDecl,
  stylesOf,
  type TileProps,
  writeSheet,
} from "./core.ts";
import { STATES } from "./tile-states.ts";

type State = (typeof STATES)[number];

const PSEUDO: Record<State, string> = {
  selected: ":checked",
  checked: ":checked",
  hover: ":hover",
  focus: ":focus",
  active: ":active",
  disabled: ":disabled",
};

// The element of these is the `<label>` around the `<input>` that is in the state.
const WRAPS_INPUT = new Set(["check", "radio", "switch"]);

/** What a `kind`'s element matches while in `state`, or `null` when it cannot be in it now. */
function stateSelector(kind: string, state: State, props: TileProps): string | null {
  const own = PSEUDO[state];
  if (state === "hover" || state === "active") return own;
  if (WRAPS_INPUT.has(kind)) return `:has(${own})`;
  if (kind === "details") return `:has(> summary${own})`;
  // HTML has no disabled state for a contenteditable.
  if (kind === "editable" && state === "disabled") return props.disabled === true ? "*" : null;
  return own;
}

/** The names of the rule sets an app has, by what they were made from. */
const RULE_SETS = new WeakMap<AppStyles, Map<string, string>>();

/**
 * Styles `el` by the blocks its tile has for each state. The tile's own style is inline, which only
 * an `!important` declaration outranks.
 */
export function applyStateStyles(
  el: HTMLElement,
  props: TileProps | undefined,
  kind: string,
): void {
  const blocks: [selector: string, decls: StyleDecl[]][] = [];
  for (const state of STATES) {
    const block = props?.[`:${state}`];
    if (props === undefined || !block || typeof block !== "object") continue;
    const selector = stateSelector(kind, state, props);
    const styled = blockProps(block);
    const decls = [...undoneDecls(styled, kind), ...propStyleDecls(styled, pickForViewport, kind)];
    if (selector !== null && decls.length > 0) blocks.push([selector, decls]);
  }
  const styles = stylesOf(getRenderingApp());
  if (styles && blocks.length > 0) el.dataset.kumikiState = ruleSetOf(styles, blocks);
  else if (el.dataset.kumikiState !== undefined) delete el.dataset.kumikiState;
}

/** A block's entries under the names a tile's props have, a record's field keeping its `-`. */
const blockProps = (block: object): TileProps =>
  Object.fromEntries(
    Object.entries(block).map(([name, value]) => [name.replaceAll("-", "_"), value]),
  );

/** What a block writes to undo a prop of its tile, where the tile itself would write nothing. */
function undoneDecls(block: TileProps, kind: string): StyleDecl[] {
  const out: StyleDecl[] = [];
  if (block.strike === false) out.push(["text-decoration", "none"]);
  if (kind !== "text") return out;
  if (block.bold === false) out.push(["font-weight", mapWeight("normal")]);
  if (block.italic === false) out.push(["font-style", "normal"]);
  return out;
}

// One rule set to a set of blocks, so that the order of the states holds inside it, whichever other
// tile is styled by some of the same blocks.
function ruleSetOf(styles: AppStyles, blocks: [selector: string, decls: StyleDecl[]][]): string {
  const sets = RULE_SETS.get(styles) ?? new Map<string, string>();
  RULE_SETS.set(styles, sets);
  const written = JSON.stringify(blocks);
  const known = sets.get(written);
  if (known !== undefined) return known;
  const name = `s${sets.size + 1}`;
  const rules = blocks.map(
    ([selector, decls]) =>
      `[data-kumiki-state="${name}"]${drawnBy(styles.key)}:where(${selector}) { ${importantCss(decls)} }\n`,
  );
  const id = `kumiki-states-${styles.key}`;
  writeSheet(id, `${styles.sheets.get(id)?.css ?? ""}${rules.join("")}`, styles);
  sets.set(written, name);
  return name;
}

/**
 * `decls` as CSS text. Written by the browser, so that no value reaches past its declaration, and
 * each on its own, since a shorthand that holds a `var()` has no text once a longhand is beside it.
 */
function importantCss(decls: StyleDecl[]): string {
  const { style } = document.createElement("i");
  const texts = decls.map(([property, value]) => {
    style.cssText = "";
    style.setProperty(property, value, "important");
    return style.cssText;
  });
  return texts.filter((text) => text !== "").join(" ");
}
