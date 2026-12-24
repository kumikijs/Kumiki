import { assignable, isOpaque, recordFieldType, typeToString, unaliasType } from "../assignable.ts";
import type { Expr, TileExpr, TypeExpr } from "../ast.ts";
import { type BuiltinPropType, builtinPropTypes } from "../builtin-props.ts";
import { BUILTIN_TILES, contentArg } from "../builtins.ts";
import { checkAgainst } from "./against.ts";
import { type Ctx, type KumikiError, propOf, type SymbolTable } from "./context.ts";
import { letInScope, pushMismatch } from "./expr.ts";
import { inferType, prim } from "./infer.ts";
import { armScope } from "./patterns.ts";

const BUTTON_TYPES = new Set(["submit", "button", "reset"]);

export function checkButtonType(
  t: TileExpr & { kind: "TileCall" },
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (t.name !== "button") return;
  const v = propOf(t, "type", ctx)?.value;
  if (v?.kind !== "Str" || BUTTON_TYPES.has(v.value)) return;
  errors.push({
    code: "E0201",
    kind: "type-mismatch",
    message: `button type="${v.value}" is not one of submit / button / reset; an invalid type submits`,
    pos: v.pos,
  });
}

export function checkIconName(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  if (t.name !== "icon") return;
  const nameArg = contentArg(t);
  if (!nameArg) return;
  const v = nameArg.value as Expr;
  if (v.kind !== "Str") return;
  const literal = v.value;
  if (!literal) return;
  if (sym.iconDomain.has(literal)) return;
  errors.push({
    code: "E0704",
    kind: "unknown-icon",
    message: `Unknown icon name "${literal}" — not in @kumikijs/icons or any theme.icons block`,
    pos: v.pos,
  });
}

export function checkA11y(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (t.name === "label") {
    const forProp = propOf(t, "for", ctx)?.value;
    if (forProp?.kind === "Str" && !sym.elementIds.has(forProp.value)) {
      errors.push({
        code: "E0705",
        kind: "a11y-label-for",
        message: `label for="${forProp.value}" names no tile — no id="${forProp.value}" in this program`,
        pos: forProp.pos,
      });
    }
  }
  if (t.name === "button") {
    const hasText = propOf(t, "text", ctx) !== undefined;
    if (!hasText && propOf(t, "aria-label", ctx) === undefined) {
      errors.push({
        code: "E0701",
        kind: "a11y-button",
        message: `button must have text or aria-label`,
        pos: t.pos,
      });
    }
  }
  if (t.name === "image") {
    if (propOf(t, "alt", ctx) === undefined) {
      errors.push({
        code: "E0702",
        kind: "a11y-image",
        message: `image must have an alt`,
        pos: t.pos,
      });
    }
  }
  if (t.name === "link") {
    const hasText = contentArg(t) !== undefined;
    if (!hasText && propOf(t, "aria-label", ctx) === undefined) {
      errors.push({
        code: "E0703",
        kind: "a11y-link",
        message: `link must have inner text or aria-label`,
        pos: t.pos,
      });
    }
  }
}

/**
 * Checks a named argument or a `{…}` entry, which the checker reads as one prop. The kinds a user
 * tile's call site is merged onto may read one name under two types, as `loading` is a `button`'s
 * `Bool` and an `image`'s `Text`: a value of either is taken, and any other is reported once.
 */
export function checkBuiltinProp(
  tile: string,
  prop: string,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const on = BUILTIN_TILES.has(tile) ? "builtin" : "user-tile";
  const reports = [...builtinPropTypes(prop, sym.tileKinds.merged(tile), on)].map((want) => {
    const report: KumikiError[] = [];
    checkPropType(want, value, sym, report, ctx);
    return report;
  });
  if (reports.every((report) => report.length > 0)) errors.push(...(reports[0] ?? []));
}

function checkPropType(
  want: BuiltinPropType,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  switch (want) {
    case "Options":
      checkSelectOptions(value, sym, errors, ctx);
      return;
    case "Style":
      checkStyleBlock(value, sym, errors, ctx);
      return;
    default:
      checkAgainst(value, prim(want, value.pos), sym, errors, ctx);
  }
}

const STYLE_BLOCK_SPELLING = "a style block (a record, or a Map keyed by Text)";
const STYLE_VALUE_SPELLING = "a style value (Text, or a number for px)";

// The runtime writes each entry of any object that is no list as one declaration, a number as px,
// so a value that is no such object (a number, a `Text`, a `List`) writes none, and the browser
// drops a declaration it cannot read, as a `Map` keyed by `Int` or a union value gives. A literal
// is judged entry by entry, so the report lands on the declaration that is wrong.
function checkStyleBlock(value: Expr, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): void {
  forEachBranch(value, sym, ctx, (block, scope) => {
    if (block.kind === "RecordLit") {
      for (const field of block.fields) checkStyleValue(field.value, sym, errors, scope);
      return;
    }
    if (block.kind === "MapLit") {
      // The `Text` key type judges the literal, so a `Decoder` key gets that report alone, not
      // E0204's beside it.
      sym.judgedMapLiterals.add(block);
      for (const entry of block.entries) {
        checkAgainst(entry.key, prim("Text", entry.key.pos), sym, errors, scope);
        checkStyleValue(entry.value, sym, errors, scope);
      }
      return;
    }
    const t = inferType(block, sym, scope);
    if (t === null || isOpaque(t, sym) || isStyleBlockType(t, sym)) return;
    pushMismatch(
      errors,
      "E0201",
      `Expected ${STYLE_BLOCK_SPELLING} but got ${typeToString(t)}`,
      block.pos,
    );
  });
}

function checkStyleValue(value: Expr, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): void {
  forEachBranch(value, sym, ctx, (v, scope) => {
    // Nothing infers a type for `{}`, which is no `Text` and no number either.
    if (v.kind === "MapLit" && v.entries.length === 0) {
      pushMismatch(
        errors,
        "E0201",
        `Expected ${STYLE_VALUE_SPELLING} but got {}, an empty Map, Set or record`,
        v.pos,
      );
      return;
    }
    const t = inferType(v, sym, scope);
    if (t === null || isStyleValueType(t, sym)) return;
    pushMismatch(
      errors,
      "E0201",
      `Expected ${STYLE_VALUE_SPELLING} but got ${typeToString(t)}`,
      v.pos,
    );
  });
}

function isStyleBlockType(t: TypeExpr, sym: SymbolTable): boolean {
  const u = unaliasType(t, sym);
  if (u?.kind === "TypeRecord") {
    return u.fields.every((f) => isStyleValueType(f.type, sym));
  }
  if (u?.kind !== "TypeApp" || u.name !== "Map") return false;
  const [key, val] = u.args;
  if (key === undefined || val === undefined) return false;
  return (
    (isOpaque(key, sym) || assignable(key, prim("Text", u.pos), sym)) && isStyleValueType(val, sym)
  );
}

function isStyleValueType(t: TypeExpr, sym: SymbolTable): boolean {
  return (
    isOpaque(t, sym) ||
    assignable(t, prim("Text", t.pos), sym) ||
    assignable(t, prim("Float", t.pos), sym)
  );
}

const OPTION_SPELLING = "{label: Text, value}";
const OPTIONS_SPELLING = `List(${OPTION_SPELLING})`;

// Not `checkAgainst` against a record type: an option may carry fields beyond `label` and `value`,
// which a record type would refuse. Each branch, and each entry of a literal, is judged on its own,
// so the report lands on the value that is wrong.
function checkSelectOptions(value: Expr, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): void {
  forEachBranch(value, sym, ctx, (options, scope) => {
    if (options.kind === "ListLit") {
      for (const item of options.items) {
        forEachBranch(item, sym, scope, (entry, at) => checkOption(entry, sym, errors, at));
      }
      return;
    }
    const t = inferType(options, sym, scope);
    if (t === null || isOpaque(t, sym)) return;
    const list = unaliasType(t, sym);
    const elem =
      list?.kind === "TypeApp" && list.name === "List" ? (list.args[0] ?? null) : undefined;
    if (elem !== undefined && (isOpaque(elem, sym) || isOptionRecord(elem, sym))) return;
    pushMismatch(
      errors,
      "E0201",
      `Expected ${OPTIONS_SPELLING} but got ${typeToString(t)}`,
      options.pos,
    );
  });
}

function checkOption(entry: Expr, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): void {
  const t = inferType(entry, sym, ctx);
  if (t === null || isOpaque(t, sym) || isOptionRecord(t, sym)) return;
  pushMismatch(
    errors,
    "E0201",
    `Expected ${OPTION_SPELLING} but got ${typeToString(t)}`,
    entry.pos,
  );
}

// An `if`, `match` or `let` lands one of its branches, read in that branch's scope, as `checkAgainst`
// reads them.
function forEachBranch(
  e: Expr,
  sym: SymbolTable,
  ctx: Ctx,
  visit: (branch: Expr, scope: Ctx) => void,
): void {
  if (e.kind === "IfExpr") {
    forEachBranch(e.consequent, sym, ctx, visit);
    forEachBranch(e.alternate, sym, ctx, visit);
  } else if (e.kind === "LetIn") {
    forEachBranch(e.body, sym, letInScope(e, sym, ctx), visit);
  } else if (e.kind === "MatchExpr") {
    const scrutType = inferType(e.scrutinee, sym, ctx);
    for (const arm of e.arms)
      forEachBranch(arm.body, sym, armScope(arm, scrutType, sym, ctx), visit);
  } else {
    visit(e, ctx);
  }
}

function isOptionRecord(t: TypeExpr | null, sym: SymbolTable): boolean {
  const u = unaliasType(t, sym);
  if (u?.kind !== "TypeRecord") return false;
  const label = recordFieldType(u, "label");
  if (label === null || recordFieldType(u, "value") === null) return false;
  return isOpaque(label, sym) || assignable(label, prim("Text", u.pos), sym);
}
