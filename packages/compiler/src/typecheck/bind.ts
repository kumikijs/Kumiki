import { assignable, typeToString, unaliasType } from "../assignable.ts";
import {
  type Expr,
  isTileExpr,
  numberLiteral,
  type Pos,
  propId,
  type TileExpr,
  type TileProp,
  type TypeExpr,
} from "../ast.ts";
import { bindTarget, callStepAsWritten, targetAsWritten } from "../bind-target.ts";
import { BUILTIN_TILES } from "../builtins.ts";
import {
  INPUT_BIND_TYPES,
  type InputBindBase,
  inputBindOf,
  TIME_INPUT_PATTERNS,
} from "../input-bind.ts";
import { listing } from "../listing.ts";
import { textLiteral } from "../text-literal.ts";
import { checkAgainst, checkIndexIsPlace, indexStep, unwrappedType } from "./against.ts";
import { readsCapitalisedName } from "./capitalised-names.ts";
import {
  type Ctx,
  type KumikiError,
  propBlock,
  propOf,
  type SymbolTable,
  severityOf,
} from "./context.ts";
import { pushMismatch } from "./expr.ts";
import { inferType, prim } from "./infer.ts";
import {
  classifyMember,
  receiverName,
  unionAsTagReceiver,
  unplacedMemberMessage,
} from "./members.ts";

const BIND_CONTROLS = new Set([
  "input",
  "textarea",
  "select",
  "slider",
  "check",
  "switch",
  "radio",
  "editable",
]);

export function checkBindTargetSteps(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (!BIND_CONTROLS.has(t.name)) return;
  const bind = propOf(t, "bind", ctx)?.value;
  if (!bind) return;
  for (const step of bindTarget(bind).steps) {
    switch (step.kind) {
      case "Index": {
        const at = indexStep(inferType(step.base, sym, ctx), sym);
        checkIndexIsPlace(at, step, "bind", sym, errors, ctx);
        // Past an index that names no place, the target names none, so later steps are not judged.
        if (at.kind === "no-place") return;
        break;
      }
      case "MethodCall": {
        const hint =
          step.method === "get" && step.args.length === 0
            ? ' — the unwrap step is written ".get"'
            : " — a member derives a value, so there is no place in the receiver for the control to write";
        errors.push({
          code: "E0602",
          kind: "unassignable-member",
          message: `Cannot bind through "${callStepAsWritten(step)}": a bind target is a path, and a call is not a step of one${hint}`,
          pos: step.pos,
        });
        // Past a call, the target names no place, so later steps are not judged.
        return;
      }
      case "FieldAccess": {
        const raw = inferType(step.base, sym, ctx);
        const member = classifyMember(raw, step.field, sym);
        const base = unaliasType(raw, sym);
        // A field is a place; a name the receiver lacks is the read's E0108; an undecidable
        // receiver stays silent, as on the read side.
        if (base === null || (member !== "member" && member !== "union-member")) break;
        const message = unplacedMemberMessage(member, raw, base, step.field, "bind", sym);
        if (message === null) break;
        errors.push({ code: "E0602", kind: "unassignable-member", message, pos: step.pos });
        // Past a member that is not the unwrap step, the target names no place, so later steps
        // are not judged.
        return;
      }
    }
  }
}

/**
 * Whether {@link checkBindTargetSteps} reported the target as naming no place. Its E0602 stands at
 * the target's start, so a check of what the control reads or writes there leaves it the one report.
 */
export function bindNamesNoPlace(bind: Expr, errors: readonly KumikiError[]): boolean {
  return isReportedAs("E0602", bind, errors);
}

function isReportedAs(code: string, at: Expr, errors: readonly KumikiError[]): boolean {
  return errors.some(
    (e) => e.code === code && e.pos.line === at.pos.line && e.pos.col === at.pos.col,
  );
}

/**
 * A local's name is not in the slot table, so a write lands under it where
 * nothing reads it; a literal or computed root gives the lowering no name, and
 * it drops the bind. `route` is a slot, but only navigation moves it.
 */
export function checkBindTargetRoot(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (!BIND_CONTROLS.has(t.name)) return;
  const bind = propOf(t, "bind", ctx)?.value;
  if (!bind) return;
  // A file input takes no bind at all, and E0205 says so whatever the target names.
  if (isFileInput(t, ctx)) return;
  const root = bindRootNotASlot(bindTarget(bind).root, sym, ctx);
  if (!root) return;
  errors.push({
    code: "E0229",
    kind: "bind-target-not-slot",
    message: `${t.name}(bind=…) cannot write to ${root.named}: ${root.is}. ${root.fix}`,
    pos: bind.pos,
  });
}

function isFileInput(t: TileExpr & { kind: "TileCall" }, ctx: Ctx): boolean {
  if (t.name !== "input") return false;
  const type = propOf(t, "type", ctx)?.value;
  return type?.kind === "Str" && type.value === "file";
}

type RootReport = { named: string; is: string; fix: string };

const notASlot = (named: string, is: string, fix: string): RootReport => ({
  named,
  is: `${is}, not a slot — a bind writes back to a slot or a path into one`,
  fix,
});

function bindRootNotASlot(root: Expr, sym: SymbolTable, ctx: Ctx): RootReport | null {
  const fix = "Bind a slot, or show the value with value= and write the slot from a reducer";
  switch (root.kind) {
    case "Ref": {
      const named = `"${root.name}"`;
      if (ctx.localBinds.has(root.name)) {
        switch (ctx.localBinders.get(root.name)) {
          case "for":
            return notASlot(
              named,
              "it is the variable of a for",
              "To edit a row, bind it through the slot by a Map key or an index the page holds (bind=rows[i].title), or show it with value= and update the list from a reducer",
            );
          case "input":
            return notASlot(
              named,
              "it is this tile's input",
              `Bind the slot by its name, or show ${root.name} with value= and write the slot from a reducer`,
            );
          default:
            return notASlot(named, "it is a local name", fix);
        }
      }
      if (sym.slots.has(root.name) || root.name !== "route") return null;
      return {
        named,
        is: "it is the route slot, which only navigation writes",
        fix: "Move it with link(to=…) or emit navigate(…)",
      };
    }
    case "Str":
      // Unquoted, a name a local hides is that local, which is no slot either.
      return notASlot(
        `the text literal ${textLiteral(root.value)}`,
        "a literal is a value",
        sym.slots.has(root.value) && !ctx.localBinds.has(root.value)
          ? `Write the slot's name without quotes: bind=${root.value}`
          : fix,
      );
    case "Num":
    case "Bool":
      return notASlot(
        `the literal ${root.kind === "Num" ? root.raw : root.value}`,
        "a literal is a value",
        fix,
      );
    case "Null":
      // E0235 is its one report.
      return null;
    case "Variant":
      if (readsCapitalisedName(root, sym, ctx)) return null;
      return notASlot("this expression", "it computes a value", fix);
    default:
      return notASlot("this expression", "it computes a value", fix);
  }
}

/** Whether a `strict` written on `tile` is E0219. */
export function refusesStrict(tile: string): boolean {
  return BIND_CONTROLS.has(tile);
}

export function checkBindStrictProp(
  t: TileExpr & { kind: "TileCall" },
  errors: KumikiError[],
): void {
  if (!refusesStrict(t.name)) return;
  const written = [
    ...t.args.flatMap((a) => (a.name === "strict" ? [{ pos: a.namePos }] : [])),
    ...t.props.flatMap((p) => (p.name === "strict" ? [{ pos: p.pos }] : [])),
  ];
  for (const { pos } of written) {
    errors.push({
      code: "E0219",
      kind: "bind-strict-prop",
      message: `"strict" is not a prop of ${t.name}: a value its refinement refuses is always refused, and error(field=…) shows why`,
      pos,
    });
  }
}

/** Where `t` writes the prop `name`, as a named argument or in the props `block`. */
function writtenAt(
  t: TileExpr & { kind: "TileCall" },
  name: string,
  block: readonly TileProp[],
): Pos[] {
  const isIt = (written: string, value: Expr | TileExpr): boolean =>
    (isTileExpr(value) ? written : propId(written, value)) === name;
  return [
    ...t.args.flatMap((a) => (a.name !== undefined && isIt(a.name, a.value) ? [a.namePos] : [])),
    ...block.flatMap((p) => (isIt(p.name, p.value) ? [p.pos] : [])),
  ];
}

/**
 * Reports a `bind=` on a call that lowers none, and says whether it did: a program's tile, or a
 * builtin that writes nothing back. Nothing renders or delivers the argument, not even to `$el`.
 */
export function checkDroppedBind(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): boolean {
  if (BIND_CONTROLS.has(t.name)) return false;
  const builtin = BUILTIN_TILES.has(t.name);
  if (!builtin && !sym.tiles.has(t.name)) return false;
  const because = builtin
    ? `only ${listing([...BIND_CONTROLS], "and")} write to a slot. Remove it, or bind one of those`
    : `a call does not pass it on to the control the tile renders. Write it on the control in the body of ${t.name}`;
  const dropped = writtenAt(t, "bind", propBlock(t, ctx));
  for (const pos of dropped) {
    errors.push({
      code: "E0243",
      kind: "bind-on-no-control",
      message: `"bind" on ${t.name}() is dropped: ${because}`,
      pos,
    });
  }
  return dropped.length > 0;
}

/**
 * A slider's `value` is the value an unbound slider shows, so beside `bind=` it is a second answer to what the slider shows (W0216, as on a toggle).
 * A radio's `name` spells its `group`, so beside `group` it is a second answer to which set the radio is in (W0217).
 */
export function checkSecondSpelling(
  t: TileExpr & { kind: "TileCall" },
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const block = propBlock(t, ctx);
  if (t.name === "slider" && propOf(t, "bind", ctx) !== undefined) {
    for (const pos of writtenAt(t, "value", block)) {
      errors.push({
        code: "W0216",
        kind: "selection-beside-bind",
        severity: "warning",
        message: `"value" on slider() is not read beside bind= — the bound value is what it shows. Remove it`,
        pos,
      });
    }
  }
  if (t.name === "radio" && writtenAt(t, "group", block).length > 0) {
    for (const pos of writtenAt(t, "name", block)) {
      errors.push({
        code: "W0217",
        kind: "name-beside-group",
        severity: "warning",
        message: `"name" on radio() is not read beside group= — group= names the set the radio is in. Remove one`,
        pos,
      });
    }
  }
}

/**
 * Warns (W0226) on `required` on a radio in no group. A browser asks a group for its choice, which
 * the radios with one `group`, or else with one `bind`, are to it.
 */
export function checkRequiredRadio(
  t: TileExpr & { kind: "TileCall" },
  errors: KumikiError[],
  ctx: Ctx,
): void {
  // An expected tile names only the props it checks, so a group it leaves out may still be there.
  if (t.name !== "radio" || ctx.expectedTree) return;
  const required = propOf(t, "required", ctx)?.value;
  if (required === undefined || (required.kind === "Bool" && !required.value)) return;
  if (["group", "name", "bind"].some((prop) => propOf(t, prop, ctx) !== undefined)) return;
  for (const pos of writtenAt(t, "required", propBlock(t, ctx))) {
    errors.push({
      code: "W0226",
      kind: "required-radio-without-group",
      severity: "warning",
      message: `"required" on radio() is not enforced without group= or bind= — the browser asks a group for its choice, and this radio is in none. Give every radio of the set the same group=`,
      pos,
    });
  }
}

const TOGGLE_BIND_CONTROLS = new Set(["check", "switch", "radio"]);

/** The prop each toggle reads for its selection when it has no `bind`. */
const TOGGLE_UNBOUND_SELECTION: Readonly<Record<string, string>> = {
  check: "value",
  switch: "value",
  radio: "selected",
};

export function checkToggleBind(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (!TOGGLE_BIND_CONTROLS.has(t.name)) return;
  const bind = propOf(t, "bind", ctx);
  if (!bind) return;
  const bindExpr = bind.value;
  const unread = TOGGLE_UNBOUND_SELECTION[t.name];
  for (const pos of unread === undefined ? [] : writtenAt(t, unread, propBlock(t, ctx))) {
    errors.push({
      code: "W0216",
      kind: "selection-beside-bind",
      severity: "warning",
      message: `"${unread}" on ${t.name}() is not read beside bind= — the bound value decides whether it is ${t.name === "radio" ? "chosen" : "ticked"}. Remove it`,
      pos,
    });
  }
  const value = t.name === "radio" ? propOf(t, "value", ctx) : undefined;
  if (t.name === "radio" && !value) {
    errors.push({
      code: "E0225",
      kind: "radio-bind-without-value",
      message: `radio(bind=…) has no value= — a bound radio writes its own value when it is chosen, so it needs one`,
      pos: bind.namePos,
    });
  }
  const bound = inferType(bindExpr, sym, ctx);
  if (bound === null || bindNamesNoPlace(bindExpr, errors)) return;
  if (t.name === "radio") {
    if (value) checkAgainst(value.value, bound, sym, errors, ctx);
    return;
  }
  if (assignable(bound, prim("Bool", bindExpr.pos), sym)) return;
  pushMismatch(
    errors,
    "E0201",
    `${t.name}(bind=…) writes a Bool, but the bound value is ${typeToString(bound)}`,
    bindExpr.pos,
  );
}

/**
 * The base types each control that writes what is typed or dragged can bind, and how E0226 says them.
 * An `input` binds an `Option` too, which an empty field can show.
 */
const FIELD_BINDS: ReadonlyMap<string, { bases: ReadonlySet<InputBindBase>; takes: string }> =
  new Map([
    [
      "input",
      {
        bases: new Set<InputBindBase>(["Text", "Int", "Float", "Time"]),
        takes: "an input binds a Text, Int, Float or Time, or an Option of an Int, Float or Time",
      },
    ],
    ["textarea", { bases: new Set<InputBindBase>(["Text"]), takes: "a textarea binds a Text" }],
    ["editable", { bases: new Set<InputBindBase>(["Text"]), takes: "an editable binds a Text" }],
    [
      "slider",
      { bases: new Set<InputBindBase>(["Int", "Float"]), takes: "a slider binds an Int or Float" },
    ],
  ]);

/** What asks an `Option` or a `Result` whether it has the payload that `.get` names. */
const HAS_PAYLOAD: ReadonlyMap<string, string> = new Map([
  ["Option", "is-some"],
  ["Result", "is-ok"],
]);

export function checkFieldBindType(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const binds = FIELD_BINDS.get(t.name);
  if (binds === undefined) return;
  const bind = propOf(t, "bind", ctx)?.value;
  // A file input takes no bind at all, and E0205 says so.
  if (!bind || isFileInput(t, ctx) || bindNamesNoPlace(bind, errors)) return;
  // A target outside the slots stays unwritable whatever its type, and an editable renders what it
  // binds, so a handle there is refused as rendered text.
  if (["E0229", "E0204"].some((code) => isReportedAs(code, bind, errors))) return;
  const bound = inferType(bind, sym, ctx);
  const u = unaliasType(bound, sym);
  if (!bound || !u || u.kind === "TypeRef") return;
  const held = inputBindOf(bound, sym);
  if (held === null || !binds.bases.has(held.base) || (held.isOptional && t.name !== "input")) {
    const read = unionAsTagReceiver(u, sym) ?? u;
    const has = read.kind === "TypeApp" ? HAS_PAYLOAD.get(read.name) : undefined;
    const payload = read.kind === "TypeApp" ? inputBindOf(read.args[0] ?? null, sym) : null;
    const place = targetAsWritten(bind);
    const hint =
      has && payload && !payload.isOptional && binds.bases.has(payload.base)
        ? `. Bind its payload where it has one: when(${place}.${has}, ${t.name}(bind=${place}.get))`
        : "";
    errors.push({
      code: "E0226",
      kind: "input-bind-type",
      message: `${t.name}(bind=…) cannot bind a value of type ${typeToString(bound)}: ${binds.takes}${hint}`,
      pos: bind.pos,
    });
    return;
  }
  if (t.name === "input") checkInputFieldKind(t, bind, bound, held.base, errors, ctx);
  if (t.name === "slider" && held.base === "Int") checkIntSliderSteps(t, sym, errors, ctx);
}

/** An `input`'s `type=` has to be a field kind that shows and reads the bound base. */
function checkInputFieldKind(
  t: TileExpr & { kind: "TileCall" },
  bind: Expr,
  bound: TypeExpr,
  base: InputBindBase,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const typeExpr = propOf(t, "type", ctx)?.value;
  const literal = typeExpr === undefined ? "text" : typeExpr.kind === "Str" ? typeExpr.value : null;
  if (literal === null || INPUT_BIND_TYPES[base].includes(literal)) return;
  const field = typeExpr === undefined ? `no type= (a "text" field)` : `type="${literal}"`;
  const kinds = INPUT_BIND_TYPES[base].map((v) => `type="${v}"`).join(" / ");
  errors.push({
    code: "E0226",
    kind: "input-bind-type",
    message: `input(bind=…) with ${field} cannot bind a value of type ${typeToString(bound)}: ${base === "Int" ? "an" : "a"} ${base} binds with ${kinds}`,
    pos: typeExpr !== undefined ? typeExpr.pos : bind.pos,
  });
}

/** Checks that a `Time` an `input` takes as a limit is on a field whose text is a date. */
export function checkInputLimits(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (t.name !== "input") return;
  const type = propOf(t, "type", ctx)?.value;
  if (type !== undefined && type.kind !== "Str") return;
  const pattern = TIME_INPUT_PATTERNS.get(type?.value ?? "text");
  for (const name of ["min", "max"]) {
    const limit = propOf(t, name, ctx)?.value;
    if (!limit) continue;
    const u = unaliasType(inferType(limit, sym, ctx), sym);
    if (u?.kind !== "TypePrim" || u.name !== "Time") continue;
    if (pattern !== undefined) {
      limit.timePattern = pattern;
      continue;
    }
    const kinds = [...TIME_INPUT_PATTERNS.keys()].map((v) => `type="${v}"`).join(" / ");
    pushMismatch(
      errors,
      "E0201",
      `input(${name}=…) is a Time, which limits a field with ${kinds}`,
      limit.pos,
    );
  }
}

/** A slider writes its `min` and the steps from it, so what it writes is an `Int` only where both are. */
function checkIntSliderSteps(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  for (const name of ["min", "step"]) {
    const value = propOf(t, name, ctx)?.value;
    const type = value ? unaliasType(inferType(value, sym, ctx), sym) : null;
    if (!value || type?.kind !== "TypePrim" || type.name !== "Float") continue;
    errors.push({
      code: "E0226",
      kind: "input-bind-type",
      message: `slider(bind=…) writes its ${name}= into an Int, and ${name}= is a Float: give it an Int, or bind a Float`,
      pos: value.pos,
    });
  }
}

/**
 * The `when` / `for` written as an error's `field=` that checkErrorField reports as E0230.
 * Where the block writes the field, or a tile-test's expect leaves the block unread, E0230
 * is about the block instead, and the `when` / `for` is left to the other checks.
 */
export function tileAsErrorField(
  t: TileExpr & { kind: "TileCall" },
  ctx: Ctx,
): TileExpr | undefined {
  if (t.name !== "error" || propOf(t, "field", ctx)) return undefined;
  if (ctx.expectedTree && t.props.some((p) => p.name === "field")) return undefined;
  const value = t.args.find((a) => a.name === "field")?.value;
  return value && isTileExpr(value) ? value : undefined;
}

/**
 * Run after the field has been checked as a value, so what that read already
 * reported (E0103, E0127, E0108, E0213, an E0201, E0232 or E0238 at a key) is not reported again.
 */
export function checkErrorField(
  t: TileExpr & { kind: "TileCall" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (t.name !== "error") return;
  const refuse = (message: string, pos: Pos): void => {
    errors.push({ code: "E0230", kind: "error-field-not-path", message, pos });
  };
  const rootProblem = (named: string, is: string, fix?: string): string =>
    `error(field=…) cannot show the failure of ${named}: ${is}. field= names a slot, or a path into one${fix ? ` — ${fix}` : ""}`;
  const written = propOf(t, "field", ctx);
  const unreadBlock = ctx.expectedTree ? t.props.find((p) => p.name === "field") : undefined;
  if (!written && unreadBlock) {
    refuse(
      `error() {field: …} is not read in a tile-test's expect, which compares named arguments only — write error(field=…)`,
      unreadBlock.pos,
    );
    return;
  }
  if (!written) {
    const tile = tileAsErrorField(t, ctx);
    if (tile) {
      const kind = tile.kind === "TileFor" ? "for" : "when";
      refuse(rootProblem(`a "${kind}"`, "it is a tile, not a slot"), tile.pos);
    } else {
      refuse(
        `error() names no field, so it has no failure to show: field= names a slot, or a path into one`,
        t.pos,
      );
    }
    return;
  }
  const reported = (pos: Pos): boolean =>
    errors.some(
      (e) => severityOf(e) === "error" && e.pos.line === pos.line && e.pos.col === pos.col,
    );
  const field = bindTarget(written.value);
  const { root } = field;
  const notASlot = errorFieldRootProblem(root, sym, ctx);
  if (notASlot) {
    if (!reported(root.pos))
      refuse(rootProblem(notASlot.named, notASlot.is, notASlot.fix), root.pos);
    return;
  }
  const steps = `A path's steps are fields, ".get", and indices`;
  // A type the checker cannot decide is reported where it is written (E0117).
  const undecided = (raw: TypeExpr | null): boolean => indexStep(raw, sym).kind === "undecidable";
  // The first step that names no place is the mistake; the steps after it have nothing to step into.
  for (const step of field.steps) {
    if (reported(step.pos)) return;
    switch (step.kind) {
      case "MethodCall":
        refuse(
          `error(field=…) cannot step through "${callStepAsWritten(step)}": a call is not a step of a path. ${steps}`,
          step.pos,
        );
        return;
      case "Index": {
        if (reported(step.index.pos)) return;
        const at = indexStep(inferType(step.base, sym, ctx), sym);
        if (at.kind === "undecidable") return;
        if (at.kind === "no-place") {
          refuse(
            `error(field=…) cannot step through an index into "${typeToString(at.raw)}": a path's index names a List element or a Map entry`,
            step.pos,
          );
          return;
        }
        break;
      }
      case "FieldAccess": {
        const raw = inferType(step.base, sym, ctx);
        if (raw === null || undecided(raw)) return;
        const member = classifyMember(raw, step.field, sym);
        if (member === "field") break;
        const base = unaliasType(raw, sym);
        if (step.field === "get" && base && unwrappedType(base, sym) !== null) break;
        // E0108 names a field the record lacks, or any field step on a union.
        if (member === "unknown") return;
        refuse(
          member === "member" && base
            ? `error(field=…) cannot step through ".${step.field}": it is a member of "${receiverName(raw, base, sym)}", not a field. ${steps}`
            : `error(field=…) cannot step through ".${step.field}": "${typeToString(raw)}" has no fields. ${steps}`,
          step.pos,
        );
        return;
      }
    }
  }
}

/** A local named like a slot hides the slot here, as it does for any read. */
function errorFieldRootProblem(
  root: Expr,
  sym: SymbolTable,
  ctx: Ctx,
): { named: string; is: string; fix?: string } | null {
  const literal = "a literal is a value, not a slot";
  const n = numberLiteral(root);
  if (n) return { named: `the literal ${n.raw}`, is: literal };
  switch (root.kind) {
    case "Ref":
      if (ctx.localBinds.has(root.name)) {
        return { named: `"${root.name}"`, is: "it is a local name, not a slot" };
      }
      if (sym.slots.has(root.name)) return null;
      return root.name === "route"
        ? { named: `"route"`, is: "it is the route slot, whose type carries no refinement to fail" }
        : { named: `"${root.name}"`, is: "it is not a slot" };
    case "Str": {
      const named = `the text literal ${textLiteral(root.value)}`;
      return sym.slots.has(root.value) && !ctx.localBinds.has(root.value)
        ? {
            named,
            is: literal,
            fix: `write the slot's name without quotes: error(field=${root.value})`,
          }
        : { named, is: literal };
    }
    case "Bool":
      return { named: `the literal ${root.value}`, is: literal };
    default:
      if (root.kind === "Variant" && readsCapitalisedName(root, sym, ctx)) return null;
      return { named: "this expression", is: "it computes a value, not a slot" };
  }
}
