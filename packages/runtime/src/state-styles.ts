import {
  type Band,
  getRenderingApp,
  mapWeight,
  pickBaseValue,
  propStyleDecls,
  type ResponsivePick,
  STATES,
  type StyleDecl,
  stylesOf,
  type TileProps,
} from "./core.ts";
import { cssOf, readOffElement, ruleSet } from "./style-rules.ts";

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

/** A theme dims a control that is disabled, unless its tile says itself how that looks. */
const NOT_DIMMED: StyleDecl = ["--kumiki-dimmed", "1"];

/** What the state rules of an element read their values from, in its own style. */
const HELD = new WeakMap<HTMLElement, readonly StyleDecl[]>();

function hold(el: HTMLElement, held: readonly StyleDecl[]): void {
  for (const [name] of HELD.get(el) ?? []) {
    if (!held.some(([kept]) => kept === name)) el.style.removeProperty(name);
  }
  for (const [name, value] of held) el.style.setProperty(name, value);
  HELD.set(el, held);
}

/**
 * Styles `el` by the blocks its tile has for each state. The tile's own style is inline, which only
 * an `!important` declaration outranks.
 */
export function applyStateStyles(
  el: HTMLElement,
  props: TileProps | undefined,
  kind: string,
): void {
  const app = getRenderingApp();
  const widths = app?._breakpoints;
  const blocks: [selector: string, bands: Band[]][] = [];
  const held: StyleDecl[] = [];
  for (const state of STATES) {
    const block = props?.[`:${state}`];
    if (props === undefined || !block || typeof block !== "object") continue;
    const selector = stateSelector(kind, state, props);
    if (selector === null) continue;
    const styled = blockProps(block);
    const declsAt = (pick: ResponsivePick): StyleDecl[] => [
      ...(selector === ":disabled" ? [NOT_DIMMED] : []),
      ...undoneDecls(styled, pick, kind),
      ...propStyleDecls(styled, pick, kind),
    ];
    const bands = widths?.bands(declsAt) ?? [{ below: [], decls: declsAt(pickBaseValue) }];
    const styling = bands
      .map((band, i) => ({
        ...band,
        decls: band.decls.flatMap((decl, j) =>
          readOffElement(decl, `--kumiki-${state}-${i}-${j}`, held),
        ),
      }))
      .filter(({ decls }) => decls.length > 0);
    if (styling.length > 0) blocks.push([selector, styling]);
  }
  const styles = stylesOf(app);
  if (held.length > 0 || HELD.has(el)) hold(el, styles ? held : []);
  if (styles && blocks.length > 0) {
    // One set to all the blocks of a tile, so that the order of the states holds inside it, whichever
    // other tile is styled by some of the same blocks.
    el.dataset.kumikiState = ruleSet(styles, "states", JSON.stringify(blocks), (name) =>
      blocks
        .flatMap(([selector, bands]) =>
          bands.map((band) => {
            const rule = `[data-kumiki-state="${name}"]:where(${selector}) { ${cssOf(band.decls)} }`;
            return `${widths?.within(band, rule) ?? rule}\n`;
          }),
        )
        .join(""),
    );
  } else if (el.dataset.kumikiState !== undefined) delete el.dataset.kumikiState;
}

/** A block's entries under the names a tile's props have, a record's field keeping its `-`. */
const blockProps = (block: object): TileProps =>
  Object.fromEntries(
    Object.entries(block).map(([name, value]) => [name.replaceAll("-", "_"), value]),
  );

/** What a block writes to undo a prop of its tile, where the tile itself would write nothing. */
function undoneDecls(block: TileProps, pick: ResponsivePick, kind: string): StyleDecl[] {
  const out: StyleDecl[] = [];
  if (pick(block.strike) === false) out.push(["text-decoration", "none"]);
  if (kind !== "text") return out;
  if (pick(block.bold) === false) out.push(["font-weight", mapWeight("normal")]);
  if (pick(block.italic) === false) out.push(["font-style", "normal"]);
  return out;
}
