import { nearestName } from "@kumikijs/runtime/text-distance";
import type { Expr } from "../ast.ts";
import { knownProps, type Words } from "../builtin-props.ts";
import { BUILTIN_TILES } from "../builtins.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { CSS_WIDE } from "./style-token.ts";
import { forEachBranch } from "./tile-props.ts";
import { forEachPropValue, forEachStyleProp } from "./written-prop.ts";

/**
 * Warns (W0234) on a text a prop that takes a word is written with, on its own or in a state's block,
 * that is none of its words, so that it does nothing.
 */
export function checkPropWords(
  tile: string,
  prop: string,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const on = BUILTIN_TILES.has(tile) ? "builtin" : "user-tile";
  forEachStyleProp(prop, value, sym, ctx, (name, of, scope) => {
    const taking = knownProps(name, sym.tileKinds.merged(tile), on).flatMap(
      ({ words, kinds, ...row }) => (words === undefined ? [] : [{ ...row, words, kinds }]),
    );
    const [first] = taking;
    if (first === undefined) return;
    const byWidth = taking.some(({ type }) => type === "ResponsiveText");
    const forEachValue = byWidth ? forEachPropValue : forEachBranch;
    forEachValue(of, sym, scope, (v) => {
      if (v.kind !== "Str" || taking.some((row) => takes(row, v.value))) return;
      const { words, css, kinds } = first;
      const near = nearestName(v.value, [...words, ...(css?.words ?? [])]);
      const whose = kinds.length === 0 ? "" : ` of ${kinds.join(" / ")}`;
      const passed = css === undefined ? "" : `, or a value of CSS ${css.property}`;
      const hint = near === null ? "" : `; did you mean "${near}"?`;
      errors.push({
        code: "W0234",
        kind: "unknown-prop-value",
        severity: "warning",
        message: `"${name}"${whose} takes no "${v.value}", but ${words.join(" / ")}${passed}${hint} (see docs/spec/stdlib.md)`,
        pos: v.pos,
      });
    });
  });
}

/** The words CSS reads before the one an alignment property is for. */
const CSS_MODIFIERS = new Set(["first", "last", "safe", "unsafe"]);

/** Whether `text` is none at all, one of the words, or what CSS reads for the property they become. */
function takes({ words, css }: Words, text: string): boolean {
  if (text === "" || words.includes(text)) return true;
  // What a CSS function such as `var()` answers is known only in the browser.
  if (css === undefined || text.includes("(")) return css !== undefined;
  const parts = text.toLowerCase().trim().split(/\s+/);
  const last = parts.pop() ?? "";
  if (parts.length === 0 && CSS_WIDE.has(last)) return true;
  const isWord = words.includes(last) || css.words.includes(last);
  return isWord && parts.every((part) => CSS_MODIFIERS.has(part));
}
