import { nearestName } from "@kumikijs/runtime/text-distance";
import { assignable, isOpaque, recordFieldType, typeToString, unaliasType } from "../assignable.ts";
import {
  type Expr,
  isBlock,
  isStateStyle,
  literalEntries,
  type Pos,
  type TileExpr,
  type TypeExpr,
} from "../ast.ts";
import {
  type BuiltinPropType,
  builtinsTaking,
  COMMON_PROPS,
  CONTAINER_ELEMENTS,
  isBuiltinProp,
  isPlacingProp,
  isStateStyleProp,
  knownProps,
  ownBuiltinProps,
  STYLE_PROPS,
  takesOneValue,
} from "../builtin-props.ts";
import { BUILTIN_TILES, contentArg } from "../builtins.ts";
import { isRuntimeAttr } from "../data-attrs.ts";
import { KEYED_TEXTS, TEXT_MAP } from "../stdlib-types.ts";
import { HANDLER_NAMES } from "../ui-lifts.ts";
import { checkAgainst } from "./against.ts";
import { bindNamesNoPlace, refusesStrict } from "./bind.ts";
import { type Ctx, type KumikiError, propOf, type SymbolTable } from "./context.ts";
import { fits, letInScope, pushMismatch, readApart } from "./expr.ts";
import { declareFolds } from "./fold-place.ts";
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
  // A test's expected tree is compared, not rendered.
  const control = ctx.expectedTree ? undefined : CONTROLS.get(t.name);
  if (control && !mayBeNamed(t, control, sym, ctx)) {
    errors.push({
      code: "E0706",
      kind: "a11y-control",
      message: `${t.name} must have ${control.named}`,
      pos: t.pos,
    });
  }
}

type Control = {
  /** The ways to name it, as the message lists them. */
  readonly named: string;
  /** The props beside the ARIA ones and the `id` a `label` names it by whose value names it. */
  readonly by: readonly string[];
};

const FIELD: Control = {
  named: "an aria-label, or an id that a label {for: …} names",
  by: [],
};
const BOX: Control = {
  named: "a label, an aria-label, or an id that a label {for: …} names",
  by: ["label"],
};

/** The controls a user finds by an accessible name. */
const CONTROLS: ReadonlyMap<string, Control> = new Map([
  ["input", FIELD],
  ["textarea", FIELD],
  ["editable", FIELD],
  ["select", FIELD],
  ["slider", FIELD],
  ["check", BOX],
  ["radio", BOX],
  ["switch", BOX],
]);

// No label names these: the first is never shown, and the rest are buttons, named by their value.
const UNLABELLED_INPUTS = new Set(["hidden", "submit", "reset", "button", "image"]);

const ARIA_NAMES = ["aria-label", "aria-labelledby"];

/**
 * Whether something names the control, or may: a computed `id`, `for`, `aria` or `type`, and a prop a call
 * site merges onto it, are known only when the app runs.
 */
function mayBeNamed(
  t: TileExpr & { kind: "TileCall" },
  { by }: Control,
  sym: SymbolTable,
  ctx: Ctx,
): boolean {
  const written = (prop: string) => propOf(t, prop, ctx)?.value;
  const type = t.name === "input" ? written("type") : undefined;
  if (type && !takesLabel(type, sym, ctx)) return true;
  const naming = [...by, ...ARIA_NAMES];
  if (naming.some((prop) => written(prop) !== undefined)) return true;
  const fromCallSites = sym.propsFromCallSites.get(t);
  if ([...naming, "aria", "id"].some((prop) => fromCallSites?.has(prop))) return true;
  const aria = written("aria");
  if (aria && !namesNone(aria)) return true;
  const id = written("id");
  if (id === undefined) return false;
  return id.kind !== "Str" || sym.labelTargets.computed || sym.labelTargets.literals.has(id.value);
}

/** Whether an `input` whose `type` is `e` is, in some branch, certainly one that a label names. */
function takesLabel(type: Expr, sym: SymbolTable, ctx: Ctx): boolean {
  let takes = false;
  forEachBranch(type, sym, ctx, (v) => {
    if (v.kind === "Str" && !UNLABELLED_INPUTS.has(v.value)) takes = true;
  });
  return takes;
}

/** Whether an `aria` map is written out in full and has no entry that names the element. */
function namesNone(aria: Expr): boolean {
  const entries = literalEntries(aria);
  return (
    entries !== null &&
    !entries.some(({ name }) =>
      ARIA_NAMES.includes(name.startsWith("aria-") ? name : `aria-${name}`),
    )
  );
}

/**
 * Warns (W0222) on a prop its builtin does not take and no reducer reads. Every prop is data on
 * `$el` for a reducer the tile's events reach, so one some reducer reads there is read whatever the
 * builtin takes, and a reducer that reads `$el` whole may read any. The block of a state is style and
 * no data, so it is read where what renders can be in the state, at a user tile's call site as well.
 */
export function checkPropIsRead(
  call: TileExpr & { kind: "TileCall" },
  prop: string,
  value: Expr,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const tile = call.name;
  if (isStateStyle(prop, value) && isBlock(value)) {
    checkStateIsReached(call, prop, pos, sym, errors);
    return;
  }
  if (sym.elReads.whole || sym.elReads.names.has(prop)) return;
  if (isPlacingProp(prop)) {
    const kinds = [...sym.tileKinds.merged(tile)].sort();
    if (kinds.length === 0 || kinds.some((kind) => isBuiltinProp(kind, prop))) return;
    const what = BUILTIN_TILES.has(tile) ? `${tile}()` : `${tile}, a ${kinds.join(" / ")}`;
    errors.push({
      code: "W0222",
      kind: "unread-prop",
      severity: "warning",
      message: `"${prop}" places nothing in ${what}; it is a prop of what places its children, such as a row or a column`,
      pos,
    });
    return;
  }
  if (!BUILTIN_TILES.has(tile) || isBuiltinProp(tile, prop)) return;
  if (prop === "strict" && refusesStrict(tile)) return; // E0219
  if (prop === "hidden") {
    errors.push({
      code: "W0222",
      kind: "unread-prop",
      severity: "warning",
      message: `"hidden" is no prop of ${tile}(), which its "open" shows and hides`,
      pos,
    });
    return;
  }
  if (prop === "tab-stop") {
    errors.push({
      code: "W0222",
      kind: "unread-prop",
      severity: "warning",
      message: `"tab-stop" is no prop of ${tile}(), which the focus goes into by itself`,
      pos,
    });
    return;
  }
  if (prop.replaceAll("_", "-") === "auto-focus") {
    if (sym.tabStops.has(call)) return;
    errors.push({
      code: "W0222",
      kind: "unread-prop",
      severity: "warning",
      message: `"${prop}" does nothing in ${tile}(), which takes no focus; give it a "tab-stop" as well, false where the Tab key is to pass it by`,
      pos,
    });
    return;
  }
  if (TAB_INDEX.has(prop)) {
    errors.push({
      code: "W0222",
      kind: "unread-prop",
      severity: "warning",
      message: `"${prop}" is no prop of ${tile}(); write "tab-stop", true for a tabindex of 0 and false for one of -1`,
      pos,
    });
    return;
  }
  const others = builtinsTaking(prop);
  const own = ownBuiltinProps(tile);
  const near = nearestName(
    prop,
    [...own, ...COMMON_PROPS, ...HANDLER_NAMES, ...sym.elReads.names],
    own,
  );
  const hint =
    others.length > 0
      ? `; it is a prop of ${others.join(" / ")}`
      : near === null
        ? ""
        : `; did you mean "${near}"?`;
  errors.push({
    code: "W0222",
    kind: "unread-prop",
    severity: "warning",
    message: `"${prop}" is no prop of ${tile}(), and no reducer reads $el.${prop}${hint}`,
    pos,
  });
}

const TAB_INDEX: ReadonlySet<string> = new Set(["tabindex", "tab-index", "tabIndex"]);

function checkStateIsReached(
  call: TileExpr & { kind: "TileCall" },
  state: string,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const tile = call.name;
  const kinds = [...sym.tileKinds.merged(tile)].sort();
  if (kinds.length === 0 || kinds.some((kind) => isBuiltinProp(kind, state))) return;
  const isFocus = state === "focus";
  if (isFocus && (sym.tabStops.has(call) || sym.tileKinds.stops.merged(tile))) return;
  const what = BUILTIN_TILES.has(tile) ? `${tile}()` : `${tile}, a ${kinds.join(" / ")},`;
  const taking = [...builtinsTaking(state), ...(isFocus ? ["a tile with a tab-stop"] : [])];
  errors.push({
    code: "W0222",
    kind: "unread-prop",
    severity: "warning",
    message: `${what} is never in the state "${state}", so its style is never used; it is a state of ${taking.join(" / ")}`,
    pos,
  });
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
  if (isStateStyle(prop, value)) {
    checkStateStyle(tile, prop, value, sym, errors, ctx);
    return;
  }
  const kinds = sym.tileKinds.merged(tile);
  if (kinds.size > 0 && [...kinds].every((kind) => takesOneValue(kind, prop))) {
    const maps: KumikiError[] = [];
    checkOneValue([...kinds], prop, value, sym, maps, ctx);
    if (maps.length > 0) {
      errors.push(...maps);
      return;
    }
  }
  checkKnownTypes(propTypes(prop, kinds, on), value, sym, errors, ctx);
}

const propTypes = (...of: Parameters<typeof knownProps>): ReadonlySet<BuiltinPropType> =>
  new Set(knownProps(...of).flatMap(({ type }) => type ?? []));

/** Reports a value that is of none of the `types`, once. */
function checkKnownTypes(
  types: ReadonlySet<BuiltinPropType>,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const reports = [...types].map((want) => {
    const report: KumikiError[] = [];
    checkPropType(want, value, sym, report, ctx);
    return report;
  });
  if (reports.every((report) => report.length > 0)) errors.push(...(reports[0] ?? []));
}

function checkOneValue(
  kinds: readonly string[],
  prop: string,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  forEachBranch(value, sym, ctx, (v, scope) => {
    if (literalEntries(v) === null && breakpointTypes(inferType(v, sym, scope), sym) === null)
      return;
    const message = `"${prop}" of ${kinds.join(" / ")} takes one value, and not one for each breakpoint`;
    pushMismatch(errors, "E0201", message, v.pos);
  });
}

/** To be called before `value`, a prop as {@link checkBuiltinProp} takes one, is checked itself. */
export function declareBuiltinProp(tile: string, prop: string, value: Expr, sym: SymbolTable) {
  const on = BUILTIN_TILES.has(tile) ? "builtin" : "user-tile";
  const kinds = sym.tileKinds.merged(tile);
  if ([...kinds].some((kind) => isBuiltinProp(kind, prop))) readApart(value, sym);
  const types = propTypes(prop, kinds, on);
  if (types.has("TextMap")) declareFolds(value, TEXT_MAP, sym);
  if (types.has("KeyedTexts")) declareFolds(value, KEYED_TEXTS, sym);
}

/** The types of the values in a map of breakpoints of type `t`, or `null` where `t` is no such map. */
function breakpointTypes(t: TypeExpr | null, sym: SymbolTable): TypeExpr[] | null {
  const u = t && unaliasType(t, sym);
  if (u?.kind === "TypeRecord") return u.fields.map((field) => field.type);
  if (u?.kind !== "TypeApp" || u.name !== "Map") return null;
  const [key, value] = u.args;
  return key && value && assignable(key, prim("Text", u.pos), sym) ? [value] : null;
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
    case "Element":
      checkElementName(value, sym, errors, ctx);
      return;
    case "ResponsiveBool":
      checkAtEachWidth("Bool", value, sym, errors, ctx);
      return;
    case "ResponsiveText":
      checkAtEachWidth("Text", value, sym, errors, ctx);
      return;
    case "Tracks":
      checkTracks(value, sym, errors, ctx);
      return;
    case "TextMap":
      checkAgainst(value, TEXT_MAP, sym, errors, ctx);
      return;
    case "KeyedTexts":
      checkAgainst(value, KEYED_TEXTS, sym, errors, ctx);
      return;
    default:
      checkAgainst(value, prim(want, value.pos), sym, errors, ctx);
  }
}

function checkAtEachWidth(
  want: "Bool" | "Text",
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  forEachBranch(value, sym, ctx, (v, scope) => {
    const isWanted = (t: TypeExpr): boolean =>
      isOpaque(t, sym) || assignable(t, prim(want, t.pos), sym);
    const each = literalEntries(v)?.map((entry) => entry.value);
    if (!each && breakpointTypes(inferType(v, sym, scope), sym)?.every(isWanted)) return;
    for (const at of each ?? [v]) checkAgainst(at, prim(want, at.pos), sym, errors, scope);
  });
}

const TRACK_SPELLING = "the size of a track (Text, or a number for a share)";
const TRACKS_SPELLING = "the tracks of a grid (Text, a number, or a List of sizes)";

/** A list of more than one type has none, so one written out is judged item by item. */
function checkTracks(value: Expr, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): void {
  const isTracks = (t: TypeExpr): boolean => {
    const u = unaliasType(t, sym);
    const [item] = u?.kind === "TypeApp" && u.name === "List" ? u.args : [];
    return isStyleValueType(item ?? t, sym);
  };
  const check = (of: Expr, at: Ctx, isTaken: (t: TypeExpr) => boolean, spelling: string): void => {
    forEachBranch(of, sym, at, (v, scope) => {
      const t = inferType(v, sym, scope);
      if (t === null || isTaken(t)) return;
      pushMismatch(errors, "E0201", `Expected ${spelling} but got ${typeToString(t)}`, v.pos);
    });
  };
  const checkOne = (v: Expr, scope: Ctx): void => {
    if (v.kind === "ListLit") {
      for (const item of v.items) {
        check(item, scope, (t) => isStyleValueType(t, sym), TRACK_SPELLING);
      }
    } else check(v, scope, isTracks, TRACKS_SPELLING);
  };
  forEachBranch(value, sym, ctx, (v, scope) => {
    const each = literalEntries(v);
    if (!each && breakpointTypes(inferType(v, sym, scope), sym)?.every(isTracks)) return;
    for (const at of each ?? [{ value: v }]) {
      forEachBranch(at.value, sym, scope, checkOne);
    }
  });
}

// Any `Text` is taken, and a name written out is held to the list: one the renderer does not know
// is drawn as the `div` the container is without it.
function checkElementName(value: Expr, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): void {
  checkAgainst(value, prim("Text", value.pos), sym, errors, ctx);
  const names: readonly string[] = CONTAINER_ELEMENTS;
  forEachBranch(value, sym, ctx, (name) => {
    if (name.kind !== "Str" || names.includes(name.value)) return;
    pushMismatch(
      errors,
      "E0201",
      `as="${name.value}" is not one of ${names.join(" / ")}; the tile would render a <div>`,
      name.pos,
    );
  });
}

/** Reports each `data-*` prop named as the runtime names the attributes it writes for itself. */
export function checkRuntimeAttrs(t: TileExpr & { kind: "TileCall" }, errors: KumikiError[]): void {
  const written = [
    ...t.args.flatMap((a) => (a.name === undefined ? [] : [{ name: a.name, pos: a.namePos }])),
    ...t.props,
  ];
  for (const { name, pos } of written) {
    if (!isRuntimeAttr(name)) continue;
    errors.push({
      code: "E0244",
      kind: "reserved-attribute",
      message: `"${name}" is named as the attributes the runtime writes and reads back are: name it without "kumiki-"`,
      pos,
    });
  }
}

/**
 * Checks the style a tile is written with for a state. A value that is no block styles nothing, and
 * is taken only as data: at a user tile's call site, or where a reducer reads it off `$el`. A box's
 * own `checked` is no data there, since what a reducer reads under that name is whether it is ticked.
 */
function checkStateStyle(
  tile: string,
  state: string,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const kinds = [...sym.tileKinds.merged(tile)];
  const isRead = sym.elReads.whole || sym.elReads.names.has(state);
  const isTicked = state === "checked" && isBuiltinProp(tile, state);
  const isData = !BUILTIN_TILES.has(tile) || (isRead && !isTicked);
  forEachBranch(value, sym, ctx, (block, scope) => {
    const entries = literalEntries(block);
    if (entries === null) {
      if (!isData) checkStateStyleType(state, block, sym, errors, scope);
      return;
    }
    for (const { name, value: of } of entries) {
      const on = kinds.filter((kind) => isStateStyleProp(kind, name));
      if (kinds.length > 0 && on.length === 0) {
        errors.push(noStyleProp(state, name, of.pos));
      } else {
        checkKnownTypes(propTypes(name, new Set(on), "builtin"), of, sym, errors, scope);
      }
    }
  });
}

function noStyleProp(state: string, name: string, pos: Pos): KumikiError {
  const near = STYLE_PROPS.has(name) ? null : nearestName(name, STYLE_PROPS);
  return {
    code: "W0222",
    kind: "unread-prop",
    severity: "warning",
    message: `a "${state}" style takes no "${name}"${near === null ? "" : `; did you mean "${near}"?`}`,
    pos,
  };
}

function checkStateStyleType(
  state: string,
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const t = inferType(value, sym, ctx);
  if (t === null || isOpaque(t, sym)) return;
  const u = unaliasType(t, sym);
  if (u?.kind === "TypeRecord" || (u?.kind === "TypeApp" && u.name === "Map")) return;
  pushMismatch(
    errors,
    "E0201",
    `Expected a block of style props for the state "${state}" but got ${typeToString(t)}`,
    value.pos,
  );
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

/** The type of each value an `options=` may offer, `null` for one that is not known. */
export function optionValueTypes(options: Expr, sym: SymbolTable, ctx: Ctx): (TypeExpr | null)[] {
  const types: (TypeExpr | null)[] = [];
  const offered = (option: TypeExpr | null): void => {
    const record = unaliasType(option, sym);
    types.push(record?.kind === "TypeRecord" ? recordFieldType(record, "value") : null);
  };
  forEachBranch(options, sym, ctx, (list, scope) => {
    if (list.kind === "ListLit") {
      for (const item of list.items) {
        forEachBranch(item, sym, scope, (option, at) => offered(inferType(option, sym, at)));
      }
      return;
    }
    const type = unaliasType(inferType(list, sym, scope), sym);
    offered(type?.kind === "TypeApp" && type.name === "List" ? (type.args[0] ?? null) : null);
  });
  return types;
}

/**
 * Choosing an option writes its `value` to the bound place unchanged, so each one has to be
 * assignable to the bound type.
 */
export function checkSelectBind(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (t.name !== "select") return;
  const bind = propOf(t, "bind", ctx)?.value;
  const written = propOf(t, "options", ctx)?.value;
  if (!bind || !written) return;
  const bound = inferType(bind, sym, ctx);
  if (bound === null || bindNamesNoPlace(bind, errors)) return;
  const checkWrites = (option: TypeExpr | null, pos: Pos): void => {
    const record = unaliasType(option, sym);
    const value = record?.kind === "TypeRecord" ? recordFieldType(record, "value") : null;
    if (value === null || isOpaque(value, sym) || fits(value, bound, pos, sym, errors)) return;
    pushMismatch(
      errors,
      "E0201",
      `select(bind=…) writes the chosen option's value, which is ${typeToString(value)}, but the bound value is ${typeToString(bound)}`,
      pos,
    );
  };
  forEachBranch(written, sym, ctx, (options, scope) => {
    if (options.kind !== "ListLit") {
      const list = unaliasType(inferType(options, sym, scope), sym);
      if (list?.kind === "TypeApp" && list.name === "List") {
        checkWrites(list.args[0] ?? null, options.pos);
      }
      return;
    }
    for (const item of options.items) {
      forEachBranch(item, sym, scope, (option, at) => {
        const literal =
          option.kind === "RecordLit" ? option.fields.find((f) => f.name === "value") : undefined;
        if (literal) checkAgainst(literal.value, bound, sym, errors, at);
        else checkWrites(inferType(option, sym, at), option.pos);
      });
    }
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
export function forEachBranch(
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
