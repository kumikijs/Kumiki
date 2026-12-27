import { unaliasType } from "../assignable.ts";
import type { TileExpr, TypeExpr } from "../ast.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";

/** What the values of these show leaves out what they hold. */
const HOLD_UNSHOWN: ReadonlySet<string> = new Set(["Map", "Set", "Option", "Result"]);

/**
 * Warns (W0227) on a `for` whose rows play a transition and are told apart by their order. The key
 * a loop gives is what the element shows, and a record shows nothing that tells it from another. A
 * list written out in the `for` never loses a row.
 */
export function checkAnimatedRows(
  loop: TileExpr & { kind: "TileFor" },
  element: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (ctx.expectedTree || loop.iter.kind === "ListLit") return;
  if (!showsInPart(element, sym) || !sym.playsWithoutKey(loop.body)) return;
  errors.push({
    code: "W0227",
    kind: "transition-without-key",
    severity: "warning",
    message: `The rows of this "for" have a transition and no key, so they are told apart by their order: whichever is removed, the last one plays out. Give the row a key of its own, such as {key: ${loop.bind}.id.show} (see docs/spec/style.md)`,
    pos: loop.pos,
  });
}

/** Whether the text a value of `t` shows leaves a part of it out, its own or an element's of it. */
function showsInPart(t: TypeExpr | null, sym: SymbolTable, inList = false): boolean {
  const u = unaliasType(t, sym);
  switch (u?.kind) {
    case "TypeRecord":
      return true;
    case "TypeUnion":
      return u.variants.some(({ payloads }) => payloads.length > 0);
    case "TypeApp":
      if (HOLD_UNSHOWN.has(u.name)) return true;
      return !inList && u.args.some((arg) => showsInPart(arg, sym, true));
    default:
      return false;
  }
}
