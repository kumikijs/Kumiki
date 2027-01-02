import { nearestName } from "@kumikijs/runtime/text-distance";
import {
  elementType,
  isKnownTypeName,
  nominallyComparable,
  REENTRY_LIMIT,
  relationOf,
  typeToString,
  unaliasType,
} from "../assignable.ts";
import {
  type Expr,
  type FragmentShape,
  isNameAlone,
  numberLiteral,
  type Pos,
  type TypeExpr,
} from "../ast.ts";
import { qualifiedMember, RUN_REDUCER, visitDecodedParts } from "../builtin-calls.ts";
import { fieldNamesReducer } from "../capabilities.ts";
import { KNOWN_METHODS } from "../codegen.ts";
import { runningRead } from "../effect-member.ts";
import {
  decoderKeyError,
  heldDecoder,
  noEquality,
  showsWhole,
  undecodableErrors,
} from "../held-decoder.ts";
import { didYouMean, respelled } from "../other-names.ts";
import { showShapeOf } from "../show-shape.ts";
import {
  type FixedParam,
  type FragmentArgument,
  fragmentArgument,
  fragmentBinds,
  isCheckedElsewhere,
  isFixedParam,
  memberArity,
  receiverParams,
  TYPE_ARGUMENT_OF,
  UNIVERSAL_MEMBERS,
} from "../stdlib-members.ts";
import { isPrimTypeName } from "../stdlib-types.ts";
import {
  checkAgainst,
  checkBareGetArity,
  checkCopyArgs,
  checkEmitTarget,
  checkGetArity,
  checkGetOrArity,
  checkIndexStep,
  checkRecordUpdate,
  getOrResultType,
} from "./against.ts";
import {
  arithmeticHint,
  checkCallee,
  endedScopeHint,
  laterScopeHint,
  positionHint,
  reportRunReducerPosition,
} from "./callee.ts";
import {
  checkValueName,
  memberOfCapitalisedName,
  readsCapitalisedName,
} from "./capitalised-names.ts";
import { noteAsked } from "./confirm-answers.ts";
import {
  bindLocal,
  boundNames,
  type Ctx,
  checkArms,
  endScope,
  hasError,
  innerScope,
  isBuiltinCall,
  type KumikiError,
  type SymbolTable,
  severityOf,
  wildcardText,
} from "./context.ts";
import { payloadFieldError } from "./event-payload.ts";
import { currentFnName } from "./fn.ts";
import {
  declareFolds,
  EMPTY_BRACES,
  emptyBracesIn,
  isEmptyBraces,
  typeAt,
  type Undecided,
  undecidedBraces,
} from "./fold-place.ts";
import { fragmentAnswerType, withAnyT } from "./fragment-answer.ts";
import { checkHeaderName } from "./header-names.ts";
import {
  type Apart,
  arithmeticResult,
  commonType,
  firstApart,
  inferType,
  isEffectId,
  isKnown,
  isNumeric,
  isPrimNamed,
  isReported,
  KNOWN_TOKEN_GROUPS,
  opaqueHandleOf,
  payloadCounts,
  prim,
} from "./infer.ts";
import {
  bindFragment,
  classifyFieldAccess,
  classifyMember,
  elementShape,
  fieldCallError,
  fragmentBody,
  fragmentShape,
  insideQuotes,
  isFragmentFnName,
  KEY_READER_NAMES,
  keyKindOfReader,
  meantMember,
  memberCountError,
  receiverBeside,
  undefMemberError,
  unionAsTagReceiver,
} from "./members.ts";
import { laterDeclaration } from "./nested-scopes.ts";
import { armPatterns, armScope, checkMatchedType, matchedType } from "./patterns.ts";
import { routeInAppInitMessage } from "./route-chain.ts";
import {
  asksRunning,
  checkRunning,
  effectNotValue,
  misspeltRunning,
  noteHiddenEffect,
} from "./running.ts";
import { isSetBesideList, readSetLiterals } from "./set-beside-list.ts";
import { checkStepReceiver } from "./step-receiver.ts";
import { checkTokenRef } from "./style-token.ts";
import { POSITIONALS } from "./substitute.ts";
import { checkTimePattern } from "./time-pattern.ts";
import { checkNestedLowering, resolveType } from "./types.ts";

/** The type one iteration of `for x in iter` binds, given the iterated expression. */
export function elementTypeOf(iter: Expr, sym: SymbolTable, ctx: Ctx): TypeExpr | null {
  return elementType(inferType(iter, sym, ctx), sym);
}

// Checks the expression itself, so callers don't. An error reported at the expression is one
// mistake, reported once; one inside it leaves the type decided, and E0218 is reported beside it.
export function checkIterationTarget(
  iter: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const before = errors.length;
  checkExpr(iter, sym, errors, ctx);
  const atTarget = (p: Pos) => p.line === iter.pos.line && p.col === iter.pos.col;
  if (errors.slice(before).some((e) => severityOf(e) === "error" && atTarget(e.pos))) return;
  const written = inferType(iter, sym, ctx);
  const target = written && nonListTarget(written, sym);
  if (!target) return;
  errors.push({
    code: "E0218",
    kind: "for-over-non-list",
    message: `"for" iterates a List, but this is ${target.shown}${target.remedy ? ` — ${target.remedy}` : ""}`,
    pos: iter.pos,
    ...(target.accessor ? { accessor: target.accessor } : {}),
  });
}

type NonListTarget = {
  shown: string;
  remedy: string | null;
  accessor?: KumikiError["accessor"];
};

// The message names the type as written, so an alias reads as the author's name for it; the
// remedy is chosen from what the alias stands for. A `Map` or a `Set` written as one reads
// "a Map" / "a Set".
function nonListTarget(written: TypeExpr, sym: SymbolTable): NonListTarget | null {
  const t = unaliasType(written, sym);
  if (t === null || t.kind === "TypeRef") return null;
  const shown = typeToString(written);
  const asWritten = (name: string) =>
    written.kind === "TypeApp" && written.name === name ? `a ${name}` : shown;
  if (t.kind === "TypeApp") {
    switch (t.name) {
      case "List":
        return null;
      // A `Map` has two lists and they bind different things, so the message names both.
      case "Map":
        return {
          shown: asWritten("Map"),
          remedy: "iterate its .keys (or .values, which binds the value)",
          accessor: "keys",
        };
      case "Set":
        return { shown: asWritten("Set"), remedy: "iterate its .to-list", accessor: "to-list" };
      case "Option":
        return { shown, remedy: unwrapRemedy(t, "Some / None", sym) };
      case "Result":
        return { shown, remedy: unwrapRemedy(t, "Ok / Err", sym) };
      case "Tuple":
        return { shown, remedy: null };
      default:
        return null;
    }
  }
  if (t.kind === "TypePrim" && t.name === "Text") {
    return { shown, remedy: ".split(sep) breaks it into a List(Text)" };
  }
  return { shown, remedy: null };
}

// `.get-or([])` is offered only when the payload is a List, the one case its answer iterates.
function unwrapRemedy(t: TypeExpr & { kind: "TypeApp" }, tags: string, sym: SymbolTable): string {
  const payload = unaliasType(t.args[0] ?? null, sym);
  return payload?.kind === "TypeApp" && payload.name === "List"
    ? `iterate its .get-or([]), or match on ${tags}`
    : `match on ${tags} to take out its value`;
}

/** A handle's text is whatever the runtime represents it as, so a page that showed it would change when that does. */
export function refuseRenderedHandle(
  value: Expr,
  renderer: string,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): boolean {
  const handle = opaqueHandleOf(inferType(value, sym, ctx), sym);
  if (handle === undefined) return false;
  errors.push({
    code: "E0204",
    kind: "effect-id-misuse",
    message: `${renderer} cannot render ${handle} — it is an opaque handle`,
    pos: value.pos,
  });
  return true;
}

/** `v.show`, `v.show()` and `T.show(v)`, whose qualifier is discarded: codegen lowers all three to `_s.show(v)`. */
function shownValue(e: Expr): Expr | undefined {
  switch (e.kind) {
    case "FieldAccess":
      return e.field === "show" ? e.base : undefined;
    case "MethodCall":
      return e.method === "show" ? e.receiver : undefined;
    case "Call":
      return qualifiedMember(e.callee) === "show" && e.args.length === 1 ? e.args[0] : undefined;
    default:
      return undefined;
  }
}

/** Whether `field` is none the event hands over as `base`, which is reported here. */
function refusePayloadField(
  base: Expr,
  field: string,
  pos: Pos,
  namePos: Pos | undefined,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): boolean {
  if (base.kind !== "Ref" || ctx.uiEvent === undefined) return false;
  const { payload } = ctx.uiEvent;
  // A `let` or a pattern may have taken the name.
  if (ctx.localTypes.get(base.name) !== payload.type) return false;
  if (classifyMember(payload.type, field, sym) !== "unknown") return false;
  errors.push(payloadFieldError(base.name, field, ctx.uiEvent, pos, namePos));
  return true;
}

export function checkExpr(e: Expr, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): void {
  // A number literal, its sign included, is one leaf; one no declared type reads is held to the
  // safe range after every definition is checked.
  if (numberLiteral(e) !== null) {
    sym.numberLiterals.met.add(e);
    return;
  }
  // Asked before the three spellings of `show` part company in the switch, so the exception is made once.
  const shown = shownValue(e);
  if (shown) refuseRenderedHandle(shown, ".show", sym, errors, ctx);
  switch (e.kind) {
    case "Str":
    case "Bool":
    case "Unit":
      return;
    case "Null":
      // The one report about it: `inferType` leaves its type undecided, which fits wherever it
      // lands. An expression around it that mismatches on its own still prints that type, as `?`.
      errors.push({
        code: "E0235",
        kind: "null-value",
        message:
          "`null` is not a value — Kumiki has no null. Where a value may be absent, declare Option(T) and write None for no value, Some(x) for one",
        pos: e.pos,
      });
      return;
    case "Ref": {
      if (
        (e.name === "route" || e.name === "$route") &&
        ctx.kind === "app-init" &&
        !ctx.localBinds.has(e.name)
      ) {
        ctx.routeReadsSeen?.push({ name: e.name, pos: e.pos });
        errors.push({
          code: "E0120",
          kind: "route-in-app-init",
          message: routeInAppInitMessage(e.name),
          pos: e.pos,
        });
        return;
      }
      if (ctx.localBinds.has(e.name)) return;
      const unfilled = ctx.unfilledBinds?.get(e.name);
      if (unfilled !== undefined) {
        errors.push({
          ...(e.name === "$route"
            ? { code: "E0119", kind: "route-bind-out-of-scope" }
            : { code: "E0245", kind: "event-bind-out-of-scope" }),
          ...unfilled,
          pos: e.pos,
        });
        return;
      }
      if (sym.slots.has(e.name)) {
        if (ctx.kind === "fn") {
          errors.push({
            code: "E0305",
            kind: "fn-impurity",
            message: `fn "${currentFnName(ctx)}" must not read slot "${e.name}"`,
            pos: e.pos,
          });
        }
        return;
      }
      const fn = sym.fns.get(e.name);
      if (fn) {
        errors.push({
          code: "E0127",
          kind: "fn-as-value",
          message: `"${e.name}" is a fn, and a fn is not a value — write the call: ${e.name}(${fn.params.map((p) => p.name).join(", ")})`,
          pos: e.pos,
        });
        return;
      }
      if (e.name === "route" || e.name === "now" || e.name === "self") return;
      if (e.name === "$1" && ctx.kind === "tile") {
        ctx.undeclaredInputReads?.push(e.pos);
        errors.push({
          code: "E0103",
          kind: "undef-ref",
          message: `"$1" is undefined here — a tile can only use "$1" if it declares an "in=" argument (e.g. \`tile X in=SomeType = …\`)`,
          pos: e.pos,
        });
        return;
      }
      if (e.name === "$1" && ctx.noInputEffect !== undefined) {
        errors.push({
          code: "E0103",
          kind: "undef-ref",
          message: `"$1" is undefined here — effect "${ctx.noInputEffect}" declares in=Unit, so it is emitted with no argument`,
          pos: e.pos,
        });
        return;
      }
      if (e.name === "$2" && ctx.oneValueFragment !== undefined) {
        const { method, hides, shape } = ctx.oneValueFragment;
        errors.push({
          code: "E0103",
          kind: "undef-ref",
          message: hides
            ? `"$2" is not bound here — the .${method} fragment is handed one value, "$1", and its positionals hide the enclosing "$2": refer to that value by its name`
            : shape === "key"
              ? `"$2" is not bound here — ${wholeMember(method)}`
              : `"$2" is not bound here — the .${method} fragment is handed one value, "$1"; "$2" is bound only over ${PAIR_BINDERS}`,
          pos: e.pos,
        });
        return;
      }
      const ended = ctx.endedScopes.get(e.name);
      if (ended !== undefined) {
        errors.push({
          code: "E0103",
          kind: "undef-ref",
          message: `Reference to undefined name "${e.name}"${endedScopeHint(e.name, ended, ctx)}`,
          pos: e.pos,
          endedScope: ended.kind,
        });
        return;
      }
      const later = laterDeclaration(ctx.nestedScopes, e.name, e.pos);
      if (later !== undefined) {
        errors.push({
          code: "E0103",
          kind: "undef-ref",
          message: `Reference to undefined name "${e.name}"${laterScopeHint(later, ctx)}`,
          pos: e.pos,
          laterScope: later.kind,
        });
        return;
      }
      const meant = respelled(e.name, "value", sym.constructorTags);
      errors.push({
        code: "E0103",
        kind: "undef-ref",
        message: `Reference to undefined name "${e.name}"${arithmeticHint(e.name, sym, ctx)}${positionHint(e.name, ctx)}${effectNotValue(e.name, sym)}${didYouMean(meant)}`,
        pos: e.pos,
        ...(meant.names.length > 0 ? { didYouMean: meant.names } : {}),
        ...boundNames(ctx),
      });
      return;
    }
    case "Variant": {
      // Codegen builds a variant from any spelling and any number of payloads, so a tag no type
      // declares is a record that equals nothing and reads `undefined` off every field, and a
      // payload count no union declaring the tag gives is a record no value of those unions equals.
      const report = variantError(e, sym, ctx);
      if (report !== null) {
        errors.push(report);
        sym.variantReports.set(report, e);
      }
      for (const p of e.payload) checkExpr(p, sym, errors, ctx);
      return;
    }
    case "BinOp": {
      let effectIdMisuse = false;
      if (e.op !== "==" && e.op !== "!=") {
        const lt = inferType(e.lhs, sym, ctx);
        const rt = inferType(e.rhs, sym, ctx);
        if (isEffectId(lt, sym) || isEffectId(rt, sym)) {
          effectIdMisuse = true;
          errors.push({
            code: "E0204",
            kind: "effect-id-misuse",
            message: `Operator "${e.op}" cannot be applied to EffectId — only "==" / "!=" are defined`,
            pos: e.pos,
          });
        }
      }
      checkExpr(e.lhs, sym, errors, ctx);
      checkExpr(e.rhs, sym, errors, ctx);
      if (!effectIdMisuse) checkBinOpOperands(e, sym, errors, ctx);
      if (e.op === "+" && isPrimNamed(binOpResult(e, sym, ctx), sym, "Text")) {
        if (!effectIdMisuse) {
          refuseRenderedHandle(e.lhs, 'Operator "+"', sym, errors, ctx);
          refuseRenderedHandle(e.rhs, 'Operator "+"', sym, errors, ctx);
        }
        noteShown(e.lhs, sym, ctx);
        noteShown(e.rhs, sym, ctx);
      }
      return;
    }
    case "UnaryOp": {
      checkExpr(e.rhs, sym, errors, ctx);
      const rt = inferType(e.rhs, sym, ctx);
      const operand = operandText(e.rhs, rt, sym);
      if (e.op === "!") checkCondition(e.rhs, rt, sym, errors, '"!"');
      else if (operand !== null && !isNumeric(rt, sym)) {
        errors.push({
          code: "E0201",
          kind: "type-mismatch",
          message: `Operator "-" expects a number but got ${operand}`,
          pos: e.rhs.pos,
        });
      }
      return;
    }
    case "FieldAccess":
      if (checkAsksRunning(e, sym, errors, ctx)) return;
      if (
        isNameAlone(e.base) &&
        !readsCapitalisedName(e.base, sym, ctx) &&
        !readsTag(e.base.name, sym)
      ) {
        checkQualifiedMember(e.base, e.field, sym, errors, ctx);
        return;
      }
      checkExpr(e.base, sym, errors, ctx);
      if (refusePayloadField(e.base, e.field, e.pos, e.namePos, sym, errors, ctx)) return;
      {
        const before = errors.length;
        classifyFieldAccess(e, sym, errors, ctx);
        noteHiddenEffect(e, sym, ctx, errors, before);
      }
      if (e.accessKind === "shortcut") {
        refuseElements(inferType(e.base, sym, ctx), e.field, e.pos, sym, errors);
        if (e.field === "get") checkBareGetArity(e, sym, errors, ctx);
        noteUnwrap(e, e.base, e.field, sym, ctx);
      }
      // The member, not a record's own field that happens to be named `show`.
      if (e.field === "show" && e.accessKind !== "field") noteShown(e.base, sym, ctx);
      return;
    case "Index": {
      checkExpr(e.base, sym, errors, ctx);
      checkExpr(e.index, sym, errors, ctx);
      if (e.index.kind === "Str") {
        const { value, pos } = e.index;
        if (refusePayloadField(e.base, value, pos, insideQuotes(pos), sym, errors, ctx)) return;
      }
      checkIndexStep(inferType(e.base, sym, ctx), e.index, "read", e.index.pos, sym, errors, ctx);
      return;
    }
    case "Call": {
      if (ctx.kind === "test" && e.callee === RUN_REDUCER && isBuiltinCall(e.callee, sym)) {
        reportRunReducerPosition(ctx, e.pos, errors);
        return;
      }
      if (checkAsksRunning(e, sym, errors, ctx)) return;
      const member = memberOfCapitalisedName(e, sym, ctx);
      if (member) {
        checkExpr(member, sym, errors, ctx);
        return;
      }
      const params = isBuiltinCall(e.callee, sym) ? undefined : sym.fns.get(e.callee)?.params;
      for (const [i, a] of e.args.entries()) declareFolds(a, params?.[i]?.type ?? null, sym);
      if (e.callee === "Decoder.Json") checkDecodedArgs(e.args, sym, errors, ctx);
      else for (const a of e.args) checkExpr(a, sym, errors, ctx);
      const before = errors.length;
      checkCallee(e.callee, e.args, e.pos, sym, errors, ctx);
      if (errors.slice(before).some((d) => d.kind === "undef-call")) {
        for (const a of e.args) sym.undefinedCallArgs.add(a);
      }
      for (const a of shownArgs(e)) noteShown(a, sym, ctx);
      return;
    }
    case "MethodCall": {
      // The chained spelling of the same thing: `run-reducer(inc).run-reducer(dec)`.
      if (ctx.kind === "test" && e.method === RUN_REDUCER && isBuiltinCall(e.method, sym)) {
        const before = errors.length;
        readApart(e.receiver, sym);
        checkExpr(e.receiver, sym, errors, ctx);
        reportRunReducerPosition(ctx, e.pos, errors);
        if (ctx.runReducerScope) {
          checkStepReceiver(e.receiver, sym, errors, ctx, hasError(errors, before));
        }
        return;
      }
      if (checkAsksRunning(e, sym, errors, ctx)) return;
      const ownStart = errors.length;
      const inReceiver: KumikiError[] = [];
      checkExpr(e.receiver, sym, inReceiver, ctx);
      const raw = inferType(e.receiver, sym, ctx);
      const rt = unaliasType(raw, sym);
      const recordUpdate = e.method === "copy" && rt?.kind === "TypeRecord";
      const member = recordUpdate ? "member" : classifyMember(raw, e.method, sym);
      const written = { pos: e.namePos, given: e.args.length };
      const known = KNOWN_METHODS.has(e.method);
      let lacksMember = false;
      if (rt && member === "field" && !UNIVERSAL_MEMBERS.has(e.method)) {
        errors.push(fieldCallError(raw, rt, e.method, e.pos));
        lacksMember = true;
      } else if (!known) {
        const { hint, ...repair } = meantMember(raw, e.method, written, sym);
        const followsFrom = undefinedNameAtStartOf(e.receiver, inReceiver)?.code;
        errors.push({
          code: "E0801",
          kind: "undef-method",
          message: `There is no method ".${e.method}"${hint}`,
          pos: e.pos,
          ...repair,
          ...(followsFrom === undefined ? {} : { followsFrom }),
        });
      } else {
        if (rt && member === "unknown") {
          errors.push(undefMemberError(raw, rt, e.method, e.pos, sym, written));
          lacksMember = true;
        } else refuseElements(raw, e.method, e.pos, sym, errors);
      }
      // A receiver that is reported and has no type does not say which member this is, so its count
      // is not a second mistake.
      const unresolved = rt === null && hasError(inReceiver);
      if (!lacksMember && !unresolved) {
        if (e.method === "copy") checkCopyArgs(e, errors);
        else if (e.method === "get") checkGetArity(e, sym, errors, ctx);
        else if (e.method === "get-or" && e.args.length > 0) {
          checkGetOrArity(e, sym, errors, ctx);
        } else {
          const miscounted = memberCountError(raw, e.method, e.args.length, e.pos, sym);
          if (miscounted !== null) errors.push(miscounted);
        }
      }
      noteHiddenEffect(e, sym, ctx, errors, ownStart);
      errors.push(...inReceiver);
      if (e.method === "copy") checkRecordUpdate(e, sym, errors, ctx);
      if (e.method === "show") noteShown(e.receiver, sym, ctx);
      checkHeaderName(e, sym, errors, ctx);
      if (e.method === "format" && !lacksMember) checkTimePattern(e.args[0], sym, errors, ctx);
      if (e.args.length === 0 && !lacksMember) noteUnwrap(e, e.receiver, e.method, sym, ctx);
      {
        const recvType =
          e.args.length > 0 || KEY_READER_NAMES.has(e.method)
            ? receiverBeside(inferType(e.receiver, sym, ctx), e, sym, ctx)
            : null;
        const kind = keyKindOfReader(recvType, e.method, sym);
        if (kind) e.keyKind = kind;
        const fragment = fragmentArgument(e.method);
        const shape =
          fragment?.second === "pair-value" ? fragmentShape(recvType, e, sym, ctx) : undefined;
        if (shape !== undefined) e.fragmentShape = shape ?? "undecided";
        for (const [i, a] of e.args.entries()) {
          if (fragment?.index !== i) {
            const param = memberParam(recvType, e, i, sym);
            const comparable = param === "comparable";
            const declared =
              (comparable ? null : param) ??
              (i === e.args.length - 1 ? defaultType(recvType, e, sym) : null);
            declareFolds(a, comparable || e.method === "copy" ? recvType : declared, sym);
            checkExpr(a, sym, errors, known ? ctx : undecidedFragment(ctx));
            if (comparable) checkComparable(a, recvType, sym, errors, ctx);
            else if (declared !== null) checkAgainst(a, declared, sym, errors, ctx);
            continue;
          }
          if (isFragmentFnName(a, sym, ctx)) {
            ctx.fragmentFnCallsSeen?.push({ name: a.name, pos: a.pos });
            if (lacksMember) continue;
            const arity = sym.fns.get(a.name)?.params.length ?? 0;
            if (!checkFragmentFnArity(a, arity, e.method, fragment, recvType, shape, errors)) {
              continue;
            }
          }
          const body = fragmentBody(a, sym, ctx);
          const { scope: inner, acc } = bindFragment(recvType, e, body, sym, ctx);
          const init = acc && e.args[0];
          const held = init && inferType(init, sym, ctx);
          const before = errors.length;
          // The accumulator may be the fragment's type, which holds the init's.
          const param = memberParam(recvType, e, i, sym);
          const declared =
            acc?.type ??
            (param === "comparable" ? null : param) ??
            fragmentAnswerType(recvType, e.method, sym);
          if (init && sym.declaredFolds.get(e) === acc.type) {
            checkAgainst(init, acc.type, sym, errors, ctx);
          } else if (init) {
            // Read off the fragment, that type declares nothing of what the init writes out.
            for (const { braces, at } of emptyBracesIn(init)) {
              checkAgainst(braces, typeAt(acc.type, at, sym), sym, errors, ctx);
            }
            if (held) fits(held, acc.type, init.pos, sym, errors);
          }
          declareFolds(body, declared, sym);
          checkExpr(body, sym, errors, inner);
          if (e.method === "sort-by" && i === 0) {
            checkSortKey(inferType(body, sym, inner), a.pos, recvType, sym, errors);
          }
          if (e.method === "to-map" || e.method === "group-by") {
            refuseDecoderKey("Map", inferType(body, sym, inner), a.pos, sym, errors);
          }
          if (declared !== null) checkAgainst(body, declared, sym, errors, inner);
          const from = fragment.second === "element" ? e.args[0] : undefined;
          if (from && !hasError(inReceiver) && !hasError(errors, before)) {
            for (const braces of undecidedBraces(from, acc?.type ?? null, sym)) {
              errors.push(untypedFoldInit(braces));
            }
          }
        }
      }
      return;
    }
    case "Wildcard":
      if (ctx.wildcardsReportedElsewhere) return;
      errors.push({
        code: "E0109",
        kind: "test-wildcard-misuse",
        message: `Test wildcard "${wildcardText(e)}" is only valid inside a reducer-test \`expect\``,
        pos: e.pos,
      });
      return;
    case "RecordLit":
      for (const f of e.fields) checkExpr(f.value, sym, errors, ctx);
      return;
    case "ListLit":
    case "TupleLit":
      for (const it of e.items) checkExpr(it, sym, errors, ctx);
      if (e.kind === "ListLit") checkJoined(e, "item", partsOf(e.items, sym, ctx), sym, errors);
      return;
    case "MapLit":
      for (const ent of e.entries) {
        checkExpr(ent.key, sym, errors, ctx);
        checkExpr(ent.value, sym, errors, ctx);
      }
      refuseDecoderKeyedLiteral(e, sym, errors, ctx);
      for (const half of ["key", "value"] as const) {
        const halves = e.entries.map((ent) => ent[half]);
        checkJoined(e, half, partsOf(halves, sym, ctx), sym, errors);
      }
      return;
    case "MatchExpr":
    case "IfExpr":
    case "LetIn":
      checkBranches(e, sym, errors, ctx, (branch, inner) => checkExpr(branch, sym, errors, inner));
      return;
    case "TokenRef":
      if (!KNOWN_TOKEN_GROUPS.has(e.group)) {
        errors.push({
          code: "E0110",
          kind: "unknown-token-group",
          message: `Unknown theme token group "@${e.group}" (allowed: ${[...KNOWN_TOKEN_GROUPS].join(", ")})`,
          pos: e.pos,
        });
      } else {
        checkTokenRef(e, sym, errors);
      }
      return;
    case "EmitExpr":
      if (ctx.kind !== "reducer") {
        errors.push({
          code: "E0305",
          kind: "fn-impurity",
          message: `emit "${e.effect}" used as an expression is only allowed inside a reducer body`,
          pos: e.pos,
        });
        return;
      }
      checkEmitTarget(e, sym, errors, ctx);
      checkEffectArgs(e.effect, e.args, sym, errors, ctx, { emitted: true });
      return;
  }
}

/** Checks a value that takes one of its branches, reading each branch with `checkBranch`. */
function noteUnwrap(e: Expr, receiver: Expr, member: string, sym: SymbolTable, ctx: Ctx): void {
  if (member !== "get" && member !== "get-err") return;
  const raw = unaliasType(inferType(receiver, sym, ctx), sym);
  const read = raw && (unionAsTagReceiver(raw, sym) ?? raw);
  if (read?.kind !== "TypeApp") return;
  if (read.name === "Option" || read.name === "Result") sym.unwraps.set(e, read.name);
}

function checkBranches(
  e: Expr & { kind: "MatchExpr" | "IfExpr" | "LetIn" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  checkBranch: (branch: Expr, inner: Ctx) => void,
): void {
  switch (e.kind) {
    case "MatchExpr": {
      checkExpr(e.scrutinee, sym, errors, ctx);
      const scrutType = checkMatchedType(e, sym, errors, ctx);
      const patterns = armPatterns(e, scrutType, sym, errors);
      const answers: Part[] = [];
      checkArms(e.arms, ctx, (arm, inner) => {
        patterns.check(arm.pattern, inner);
        checkBranch(arm.body, inner);
        answers.push(...partsOf([arm.body], sym, inner));
      });
      checkJoined(e, "arm", answers, sym, errors);
      patterns.finish();
      return;
    }
    case "IfExpr":
      checkExpr(e.cond, sym, errors, ctx);
      checkCondition(e.cond, inferType(e.cond, sym, ctx), sym, errors, '"if"');
      checkBranch(e.consequent, ctx);
      checkBranch(e.alternate, ctx);
      checkJoined(e, "branch", partsOf([e.consequent, e.alternate], sym, ctx), sym, errors);
      return;
    case "LetIn": {
      checkValueName(e.name, "`let`", e.namePos, errors);
      checkExpr(e.value, sym, errors, ctx);
      const inner = letInScope(e, sym, ctx);
      checkBranch(e.body, inner);
      endScope("let-in", inner, ctx);
      return;
    }
  }
}

/** Checks `e` where it asks whether an effect is running, and says whether it does. */
function checkAsksRunning(e: Expr, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): boolean {
  const read = asksRunning(e, sym, ctx);
  if (read !== null) {
    checkRunning(read, sym, errors, ctx);
    checkEffectArgs(read.name, read.args, sym, errors, ctx);
    return true;
  }
  const misspelt = misspeltRunning(e, sym, ctx);
  if (misspelt === null) return false;
  errors.push(misspelt);
  for (const a of runningRead(e)?.args ?? []) checkExpr(a, sym, errors, ctx);
  return true;
}

/** Resolves what the arguments of a call to `effect` name, wherever the call is written. */
export function checkEffectArgs(
  effect: string,
  args: readonly Expr[],
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  options: { readonly emitted?: boolean } = {},
): void {
  for (const a of args) {
    if (a.kind === "MatchExpr" || a.kind === "IfExpr" || a.kind === "LetIn") {
      checkBranches(a, sym, errors, ctx, (branch, inner) =>
        checkEffectArgs(effect, [branch], sym, errors, inner, options),
      );
      continue;
    }
    if (a.kind !== "RecordLit") {
      checkExpr(a, sym, errors, ctx);
      continue;
    }
    for (const f of a.fields) {
      const names = fieldNamesReducer(effect, f.name);
      // A capitalised name parses as a tag, which is no `ReducerRef` and is reported as that.
      if (names && f.value.kind === "Variant" && f.value.payload.length === 0) continue;
      if (!names || f.value.kind !== "Ref") {
        checkExpr(f.value, sym, errors, ctx);
      } else if (!sym.reducers.has(f.value.name)) {
        errors.push({
          code: "E0103",
          kind: "undef-ref",
          message: `${effect} "${f.name}" refers to undefined reducer "${f.value.name}"`,
          pos: f.value.pos,
        });
      }
    }
    if (options.emitted && effect === "confirm") noteAsked(a, sym, errors, ctx);
  }
}

function nearestHint(written: string, candidates: Iterable<string>): string {
  const near = nearestName(written, candidates);
  return near === null ? "" : ` — did you mean "${near}"?`;
}

/** The scope of an argument whose method does not exist, so that nothing says what `$1` is there. */
function undecidedFragment(ctx: Ctx): Ctx {
  const inner = innerScope(ctx);
  for (const name of POSITIONALS) if (!ctx.localBinds.has(name)) bindLocal(inner, name, null);
  return inner;
}

// Codegen decodes by the first argument, which parses as a value, so each part of it that spells a
// type is resolved as one, and refused where it is or holds what no JSON body decodes into. An
// argument after the first is E0213: its capitalised names are left unreported rather than read as
// variant tags.
function checkDecodedArgs(
  args: readonly Expr[],
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const [first, ...rest] = args;
  const value = (v: Expr): void => checkExpr(v, sym, errors, ctx);
  visitDecodedParts(
    first,
    (t) => resolveType(t, sym, errors),
    value,
    (tuple, type) => errors.push(tupleAsType(tuple, type)),
  );
  for (const a of rest) visitDecodedParts(a, leftToTheCount, value);
  const lowered = (t: TypeExpr): void => {
    errors.push(...undecodableErrors(t, sym));
    checkNestedLowering(t, `Decoder.Json(${typeToString(t)})`, t.pos, sym, errors);
  };
  visitDecodedParts(first, lowered, checkedAbove);
}

// `(a, b)` only ever spells a value, so a tuple of types names no type for the decoder to check by.
function tupleAsType(tuple: Expr, type: TypeExpr): KumikiError {
  return {
    code: "E0241",
    kind: "tuple-as-type",
    message: `The tuple \`${asWritten(tuple, type)}\` is a value, and Decoder.Json decodes by a type: write the tuple type as \`${typeToString(type)}\``,
    pos: tuple.pos,
  };
}

// The tuple as written, each item spelt as the type it stands for, so an inner tuple stays one.
function asWritten(e: Expr | undefined, type: TypeExpr): string {
  if (e?.kind !== "TupleLit" || type.kind !== "TypeApp") return typeToString(type);
  return `(${type.args.map((arg, i) => asWritten(e.items[i], arg)).join(", ")})`;
}

const leftToTheCount = (): void => undefined;

const checkedAbove = (): void => undefined;

function checkFragmentFnArity(
  a: Expr & { kind: "Ref" },
  n: number,
  method: string,
  fragment: FragmentArgument,
  receiver: TypeExpr | null,
  shape: FragmentShape | null | undefined,
  errors: KumikiError[],
): boolean {
  const report = (why: string): false => {
    errors.push({
      code: "E0213",
      kind: "call-arity-mismatch",
      message: `Function "${a.name}" expects ${n} argument(s) but ${why}`,
      pos: a.pos,
    });
    return false;
  };
  if (fragment.second === "element") {
    return n === 2 || report(`.${method} supplies exactly 2 — the accumulator and the element`);
  }
  if (n === 0) return report(`.${method} needs at least 1`);
  if (n > fragmentBinds(fragment)) {
    return report(`.${method} supplies at most ${fragmentBinds(fragment)}`);
  }
  if (n === 2 && (shape === "value" || shape === "key" || shape === null)) {
    const on = receiver ? ` on "${typeToString(receiver)}"` : "";
    const why =
      shape === "key"
        ? wholeMember(method)
        : `a second positional is bound only over ${PAIR_BINDERS}`;
    return report(`.${method}${on} supplies 1 — ${why}`);
  }
  return true;
}

/** The fragments that bind a second positional, as E0103 and E0213 name them. */
const PAIR_BINDERS = "a Map's filter or map, or a pair (Tuple(A, B), e.g. from .entries)";

/**
 * What a Set's fragment is handed instead of a second positional. A member that is itself a pair
 * is handed whole too, so pointing at pairs would send the reader the wrong way.
 */
function wholeMember(method: string): string {
  return `a Set's .${method} hands each member whole, as "$1"`;
}

const COMPARISON_OPS: ReadonlySet<string> = new Set(["<", ">", "<=", ">="]);

const BOOLEAN_OPS: ReadonlySet<string> = new Set(["&", "|"]);

const EQUALITY_OPS: ReadonlySet<string> = new Set(["==", "!="]);

function orderingFamily(t: TypeExpr | null, sym: SymbolTable): string | null {
  if (isNumeric(t, sym)) return "number";
  if (isPrimNamed(t, sym, "Text")) return "text";
  if (isPrimNamed(t, sym, "Time")) return "time";
  return null;
}

/**
 * E0201 for a `List` member whose signature takes only some element types, on a list of another:
 * `contains` and `unique` compare elements with `==`, `sort` with `<`, and `join` puts each into the
 * text as it is. E0204 for `to-set`, whose elements become keys.
 * A Set's and a Map's members compare keys, but a key type holding a Decoder is refused where it is
 * written, and a Map literal's at its key.
 */
function refuseElements(
  receiver: TypeExpr | null,
  member: string,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const r = unaliasType(receiver, sym);
  const element = r?.kind === "TypeApp" && r.name === "List" ? (r.args[0] ?? null) : null;
  if (element === null) return;
  if (member === "to-set") {
    refuseDecoderKey("Set", element, pos, sym, errors);
    return;
  }
  const why = elementProblem(element, member, sym);
  if (why === null) return;
  errors.push({
    code: "E0201",
    kind: "type-mismatch",
    message: `".${member}" ${why}`,
    pos,
  });
}

/** Refuse what a member would key a `container` by, where it is or holds a Decoder. */
function refuseDecoderKey(
  container: "Map" | "Set",
  key: TypeExpr | null,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const held = heldDecoder(key, sym);
  if (key && held) errors.push(decoderKeyError({ container, key, whole: held.whole }, pos));
}

/** A fragment for `map` that gives the text of an `element` with nothing left out, or null for none. */
function textOfElement(element: TypeExpr, sym: SymbolTable): string | null {
  const u = unaliasType(element, sym);
  if (u?.kind === "TypeApp" && u.name === "List" && isPrimNamed(u.args[0] ?? null, sym, "Text")) {
    return "$1.join(sep)";
  }
  if (!showsWhole(element, sym)) return null;
  return elementShape(element, sym).shape === "pair" ? '$1.show + " " + $2.show' : "$1.show";
}

function elementProblem(element: TypeExpr, member: string, sym: SymbolTable): string | null {
  switch (member) {
    case "contains":
    case "unique": {
      const held = heldDecoder(element, sym);
      if (!held) return null;
      return `cannot compare elements of type ${typeToString(element)}: ${noEquality(element, held)}`;
    }
    case "sort": {
      if (!isKnown(element, sym) || orderingFamily(element, sym) !== null) return null;
      const refused = `orders its elements as "<" does, which needs a number, Text or Time, but these are ${typeToString(element)}`;
      // A handle has no member to make a key of.
      if (opaqueHandleOf(element, sym) !== undefined) return refused;
      return `${refused} — sort-by orders them by a key`;
    }
    case "join": {
      if (!isKnown(element, sym) || isPrimNamed(element, sym, "Text")) return null;
      const refused = `joins Text elements, but these are ${typeToString(element)}`;
      // A handle has no text to map it to.
      if (opaqueHandleOf(element, sym) !== undefined) return refused;
      const text = textOfElement(element, sym);
      const as = text === null ? "" : `, as .map(${text}).join(sep) does`;
      return `${refused} — map each to its text first${as}`;
    }
    default:
      return null;
  }
}

// What a written `Map(Decoder, V)` is refused for, reported once at the first key holding one, and
// dropped when a declared type judges the literal: that type is refused itself, or it reports the
// key's mismatch.
function refuseDecoderKeyedLiteral(
  e: Expr & { kind: "MapLit" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  for (const { key } of e.entries) {
    const t = inferType(key, sym, ctx);
    const held = heldDecoder(t, sym);
    if (!t || !held) continue;
    const report = decoderKeyError({ container: "Map", key: t, whole: held.whole }, key.pos);
    errors.push(report);
    sym.decoderKeyedLiterals.set(report, e);
    return;
  }
}

function checkSortKey(
  t: TypeExpr | null,
  pos: Pos,
  recv: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const r = unaliasType(recv, sym);
  if (r?.kind !== "TypeApp" || r.name !== "List") return;
  if (!isKnown(t, sym) || orderingFamily(t, sym) !== null) return;
  errors.push({
    code: "E0201",
    kind: "type-mismatch",
    message: `".sort-by" orders by its key as "<" does, which needs a number, Text or Time, but the key is ${typeToString(t as TypeExpr)}`,
    pos,
  });
}

export function noteShown(e: Expr, sym: SymbolTable, ctx: Ctx): void {
  const shape = showShapeOf(inferType(e, sym, ctx), sym);
  if (shape !== 0) e.showShape = shape;
}

function shownArgs(e: Expr & { kind: "Call" }): Expr[] {
  return e.callee === "fmt" || qualifiedMember(e.callee) === "show" ? e.args : [];
}

export function binOpResult(
  e: Expr & { kind: "BinOp" },
  sym: SymbolTable,
  ctx: Ctx,
): TypeExpr | null {
  if (COMPARISON_OPS.has(e.op) || BOOLEAN_OPS.has(e.op) || EQUALITY_OPS.has(e.op))
    return prim("Bool", e.pos);
  const lt = inferType(e.lhs, sym, ctx);
  const rt = inferType(e.rhs, sym, ctx);
  if (e.op === "+") {
    if (isPrimNamed(lt, sym, "Text") || isPrimNamed(rt, sym, "Text")) return prim("Text", e.pos);
    if (!isKnown(lt, sym) || !isKnown(rt, sym)) return null;
  }
  return arithmeticResult(e.op, lt, rt, sym, e.pos);
}

/** What a diagnostic calls the operand `e` of type `t`, `null` where nothing decides it. */
function operandText(e: Expr, t: TypeExpr | null, sym: SymbolTable): string | null {
  if (isEmptyBraces(e)) return EMPTY_BRACES;
  return t !== null && isKnown(t, sym) ? typeToString(t) : null;
}

const UNDECIDED: Record<Undecided["of"], string> = {
  kind: "the empty Map, Set and record alike, and nothing says which this one is",
  Map: "and nothing says what the keys of this Map are",
  Set: "and nothing says what the members of this Set are",
};

function untypedFoldInit({ pos, of }: Undecided): KumikiError {
  return {
    code: "E0246",
    kind: "untyped-fold-init",
    message:
      `\`fold\` starts from {}, ${UNDECIDED[of]} — start from a value with a type, such as ` +
      "`empty()` with `fn empty() -> Map(Text, Int) = {}`",
    pos,
  };
}

/**
 * The types of the operands of `e`. In a comparison a list literal is read by the other operand's
 * type, and an operand whose parts that leaves apart keeps the type it had without it.
 */
function operandTypes(
  e: Expr & { kind: "BinOp" },
  sym: SymbolTable,
  ctx: Ctx,
): [TypeExpr | null, TypeExpr | null] {
  const lt = inferType(e.lhs, sym, ctx);
  const rt = inferType(e.rhs, sym, ctx);
  if (!EQUALITY_OPS.has(e.op)) return [lt, rt];
  const beside = (side: Expr, own: TypeExpr | null, other: TypeExpr | null) =>
    readSetLiterals(side, other, sym) ? (inferType(side, sym, ctx) ?? own) : own;
  return [beside(e.lhs, lt, rt), beside(e.rhs, rt, lt)];
}

function checkBinOpOperands(
  e: Expr & { kind: "BinOp" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const [lt, rt] = operandTypes(e, sym, ctx);
  const sides = [
    [lt, e.lhs],
    [rt, e.rhs],
  ] as const;

  const requireNumeric = (): void => {
    for (const [t, side] of sides) {
      const operand = operandText(side, t, sym);
      if (operand !== null && !isNumeric(t, sym)) {
        errors.push({
          code: "E0201",
          kind: "type-mismatch",
          message: `Operator "${e.op}" expects a number but got ${operand}`,
          pos: side.pos,
        });
      }
    }
  };

  if (e.op === "+") {
    if (isPrimNamed(lt, sym, "Text") || isPrimNamed(rt, sym, "Text")) return;
    if (sides.some(([t, side]) => operandText(side, t, sym) === null)) return;
    requireNumeric();
    return;
  }
  if (e.op === "-" || e.op === "*" || e.op === "/" || e.op === "%") {
    requireNumeric();
    return;
  }
  if (BOOLEAN_OPS.has(e.op)) {
    for (const [t, side] of sides) {
      const operand = operandText(side, t, sym);
      if (operand !== null && !isPrimNamed(t, sym, "Bool")) {
        errors.push({
          code: "E0201",
          kind: "type-mismatch",
          message: `Operator "${e.op}" expects Bool but got ${operand}`,
          pos: side.pos,
        });
      }
    }
    return;
  }
  const incomparable = (why = ""): void => {
    errors.push({
      code: "E0201",
      kind: "type-mismatch",
      message: `Operator "${e.op}" cannot compare ${typeToString(lt as TypeExpr)} with ${typeToString(rt as TypeExpr)}${why}`,
      pos: e.pos,
    });
  };

  if (COMPARISON_OPS.has(e.op)) {
    const braces = [e.lhs, e.rhs].find(isEmptyBraces);
    if (braces) {
      errors.push({
        code: "E0201",
        kind: "type-mismatch",
        message: `Operator "${e.op}" has no order for ${EMPTY_BRACES}`,
        pos: braces.pos,
      });
      return;
    }
    if (!isKnown(lt, sym) || !isKnown(rt, sym)) return;
    const lf = orderingFamily(lt, sym);
    if (lf !== null && lf === orderingFamily(rt, sym) && nominallyComparable(lt, rt, sym)) return;
    incomparable();
    return;
  }
  if (EQUALITY_OPS.has(e.op)) {
    // A `Decoder.Json(T)` is its `T`'s check, or one sentinel for every `T` that carries none, so
    // `==` would call the decoders of an `Int` and a `Text` the same, and an `Email`'s different.
    const holder = [lt, rt].find((t) => heldDecoder(t, sym) !== undefined);
    const held = heldDecoder(holder ?? null, sym);
    if (holder && held && lt && rt) {
      incomparable(`: ${noEquality(holder, held)}`);
      return;
    }
    if (isSetBesideList(lt, rt, sym)) {
      incomparable(": a Set is equal to no List — compare it with the List's .to-set");
      return;
    }
    if (!nominallyComparable(lt, rt, sym)) incomparable();
  }
}

/** What says that a name is undefined: a value, a function, a tag, what qualifies one, or a type. */
const UNDEFINED_NAME_KINDS = new Set([
  "undef-ref",
  "undef-call",
  "undef-variant",
  "undef-qualifier",
  "undef-type",
]);

/**
 * The diagnostic among `reported` that calls the name the chain `receiver` starts at undefined, as
 * `math` is in `math.pi` where no `math` is. The method called on it is then no second mistake: the
 * author meant another name or none at all, and either decides which methods there are.
 */
function undefinedNameAtStartOf(
  receiver: Expr,
  reported: readonly KumikiError[],
): KumikiError | undefined {
  switch (receiver.kind) {
    case "FieldAccess":
    case "Index":
      return undefinedNameAtStartOf(receiver.base, reported);
    case "MethodCall":
      return undefinedNameAtStartOf(receiver.receiver, reported);
    case "Ref":
    case "Call":
    case "Variant":
      return reported.find(
        (d) =>
          UNDEFINED_NAME_KINDS.has(d.kind) &&
          d.pos.line === receiver.pos.line &&
          d.pos.col === receiver.pos.col,
      );
    default:
      return undefined;
  }
}

/** A condition — `if`, `when`, `!` — must be a `Bool` when its type is known. */
export function checkCondition(
  e: Expr,
  t: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
  site: string,
): void {
  const operand = operandText(e, t, sym);
  if (operand === null || isPrimNamed(t, sym, "Bool")) return;
  errors.push({
    code: "E0201",
    kind: "type-mismatch",
    message: `Condition of ${site} must be Bool but got ${operand}`,
    pos: e.pos,
  });
}

const MISMATCH_KIND = {
  E0201: "type-mismatch",
  E0202: "emit-arg-type-mismatch",
} as const;

export type MismatchCode = keyof typeof MISMATCH_KIND;

export function pushMismatch(
  errors: KumikiError[],
  code: MismatchCode,
  message: string,
  pos: Pos,
): void {
  errors.push({ code, kind: MISMATCH_KIND[code], message, pos });
}

/**
 * Whether a value of type `actual` fits where `declared` is asked for; where it does not, the
 * mismatch is the caller's to report. A comparison that stopped before its end fits and is W0220.
 */
export function fits(
  actual: TypeExpr,
  declared: TypeExpr,
  pos: Pos,
  sym: SymbolTable,
  errors: KumikiError[],
): boolean {
  const relation = relationOf(actual, declared, sym);
  if (relation === "unproven") {
    errors.push({
      code: "W0220",
      kind: "unproven-type-match",
      severity: "warning",
      message: `Cannot prove that ${typeToString(actual)} fits ${typeToString(declared)}: they nest their type arguments deeper at every level, and comparing them stopped after ${REENTRY_LIMIT} levels with no mismatch found`,
      pos,
    });
  }
  return relation !== "fails";
}

/**
 * Lets the parts of `e`, and of each value written in it, have types of their own: a request's
 * JSON, a prop a builtin reads and a tile's content are each read one value at a time. To be called
 * before `e` is checked.
 */
export function readApart(e: Expr, sym: SymbolTable): void {
  const parts = writtenParts(e);
  if (parts === null) return;
  sym.readApart.add(e);
  for (const part of parts) readApart(part, sym);
}

/** The values `e` is written as one or more of, or null where it is read as a whole. */
function writtenParts(e: Expr): readonly Expr[] | null {
  switch (e.kind) {
    case "IfExpr":
      return [e.consequent, e.alternate];
    case "MatchExpr":
      return e.arms.map((arm) => arm.body);
    case "LetIn":
      return [e.value, e.body];
    case "ListLit":
    case "TupleLit":
      return e.items;
    case "MapLit":
      return e.entries.map((entry) => entry.value);
    case "RecordLit":
      return e.fields.map((field) => field.value);
    case "Variant":
      return e.payload;
    case "Call":
      return e.args;
    case "MethodCall":
      return [e.receiver, ...e.args];
    case "FieldAccess":
      return [e.base];
    default:
      return null;
  }
}

/** One of the values an expression may have or holds, in the scope it is read in. */
type Part = { value: Expr; ctx: Ctx; type: TypeExpr | null };

const partsOf = (values: readonly Expr[], sym: SymbolTable, ctx: Ctx): Part[] =>
  values.map((value) => ({ value, ctx, type: inferType(value, sym, ctx) }));

/**
 * The first of `parts` that shares no type with the ones before it, once a list literal written
 * where another part has a Set is read as a Set.
 */
function partApart(parts: readonly Part[], sym: SymbolTable): Apart | null {
  const types = parts.map((p) => p.type);
  const apart = firstApart(types, sym);
  if (apart === null) return null;
  const beside = [apart.before, types[apart.at] ?? null];
  let changed = false;
  for (const part of parts) {
    for (const type of beside) {
      if (!readSetLiterals(part.value, type, sym)) continue;
      part.type = inferType(part.value, sym, part.ctx);
      changed = true;
    }
  }
  return changed ? partApart(parts, sym) : apart;
}

const PARTS_NAMED = {
  arm: ["arm", "arms"],
  branch: ["branch", "branches"],
  item: ["item", "items"],
  key: ["key", "keys"],
  value: ["value", "values"],
} as const;

/**
 * The first of `parts` that shares no type with the ones before it, or W0220 at each whose type is
 * joined with the first one's by a comparison that stopped before its end. `whole` is the value
 * they are each a `named` of.
 */
function checkJoined(
  whole: Expr,
  named: keyof typeof PARTS_NAMED,
  parts: readonly Part[],
  sym: SymbolTable,
  errors: KumikiError[],
): void {
  const apart = partApart(parts, sym);
  const part = apart === null || sym.readApart.has(whole) ? undefined : parts[apart.at];
  if (apart !== null && part?.type) {
    const [one, several] = PARTS_NAMED[named];
    const report: KumikiError = {
      code: "E0201",
      kind: "type-mismatch",
      message:
        `Expected ${typeToString(apart.before)}, the type of the ${apart.at === 1 ? one : several} ` +
        `before it, but got ${typeToString(part.type)}: where no type is declared, ${several} share one`,
      pos: part.value.pos,
    };
    errors.push(report);
    sym.joinReports.set(report, whole);
    sym.apart.add(whole);
    return;
  }
  const [first, ...others] = parts;
  const types = parts.map((p) => p.type);
  if (!first?.type || commonType(types, sym) === null) return;
  for (const { type, value } of others) {
    if (type === null) continue;
    const from = errors.length;
    fits(type, first.type, value.pos, sym, errors);
    for (const report of errors.slice(from)) sym.joinReports.set(report, whole);
  }
}

/** The scope a `let … in` body is read in: the enclosing one, with the name bound. */
export function letInScope(e: Expr & { kind: "LetIn" }, sym: SymbolTable, ctx: Ctx): Ctx {
  const inner = innerScope(ctx);
  bindLocal(inner, e.name, inferType(e.value, sym, ctx), undefined, isReported(e.value, sym, ctx));
  return inner;
}

/**
 * The type of the default `call`, a `get-or`, is given: a program's own union checks it against the
 * Option or Result it reads as, the reading that types the call's result.
 */
function defaultType(
  recv: TypeExpr | null,
  call: Expr & { kind: "MethodCall" },
  sym: SymbolTable,
): TypeExpr | null {
  if (call.method !== "get-or" || recv === null) return null;
  return getOrResultType(unionAsTagReceiver(recv, sym) ?? unaliasType(recv, sym), call.args.length);
}

// A call given fewer arguments than its member's least count has none read against it: which
// argument it meant as which is not decided (`m.get-or(d)` is the Option reading, whose argument is
// no key). `slice(start)` is that least count, so its start is read.
function memberParam(
  recv: TypeExpr | null,
  { method, args }: Expr & { kind: "MethodCall" },
  index: number,
  sym: SymbolTable,
): TypeExpr | "comparable" | null {
  // A program's own union that reads as an `Option` or a `Result` has that one's parameters.
  const t = unionAsTagReceiver(recv, sym) ?? unaliasType(recv, sym);
  if (t?.kind !== "TypeApp" && t?.kind !== "TypePrim") return null;
  const params = receiverParams(t.name, method);
  if (params === undefined || args.length < (memberArity(method, [t.name])?.min ?? 0)) return null;
  const param = params[index];
  const arg = args[index];
  if (param === undefined || arg === undefined || isCheckedElsewhere(param)) return null;
  if (param === "self") return recv;
  if (param === "comparable") return param;
  if (isFixedParam(param)) return fixedParamType(param, t.pos);
  if (t.kind !== "TypeApp") return null;
  return param === "self-any-T" ? withAnyT(t) : (t.args[TYPE_ARGUMENT_OF[param]] ?? null);
}

/** Holds each number `e` may be, one branch or another, to what `<` compares with a `recv`. */
function checkComparable(
  e: Expr,
  recv: TypeExpr | null,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  switch (e.kind) {
    case "IfExpr":
      sym.judgedJoins.add(e);
      checkComparable(e.consequent, recv, sym, errors, ctx);
      checkComparable(e.alternate, recv, sym, errors, ctx);
      return;
    case "LetIn":
      checkComparable(e.body, recv, sym, errors, letInScope(e, sym, ctx));
      return;
    case "MatchExpr": {
      sym.judgedJoins.add(e);
      const scrutinee = matchedType(inferType(e.scrutinee, sym, ctx), e.arms, sym);
      for (const arm of e.arms) {
        checkComparable(arm.body, recv, sym, errors, armScope(arm, scrutinee, sym, ctx));
      }
      return;
    }
    default: {
      const declared = comparableNumber(recv, inferType(e, sym, ctx), sym, e.pos);
      checkAgainst(e, declared, sym, errors, ctx);
    }
  }
}

/**
 * The type a number `<` compares with one of type `recv` is held to, where `given` is written: a
 * `Float` beside an `Int` is a `Float`, and a `nominal` beside another is refused as `recv`.
 */
function comparableNumber(
  recv: TypeExpr | null,
  given: TypeExpr | null,
  sym: SymbolTable,
  pos: Pos,
): TypeExpr | null {
  if (!nominallyComparable(recv, given, sym)) return recv;
  const mixed = [recv, given].some((t) => isPrimNamed(t, sym, "Float"));
  return prim(mixed ? "Float" : "Int", pos);
}

function fixedParamType(param: FixedParam, pos: Pos): TypeExpr {
  return param === "Duration" ? { kind: "TypeRef", name: param, pos } : prim(param, pos);
}

/**
 * Whether a name written alone is a tag's value. A tag that is also a type's name is read as the
 * type unless the tag takes no payload: `Text` names a type, and HttpBody's `Text(…)` takes one.
 */
function readsTag(name: string, sym: SymbolTable): boolean {
  if (!sym.constructorTags.has(name)) return false;
  return (
    payloadCounts(name, sym).includes(0) || !(isPrimTypeName(name) || isKnownTypeName(name, sym))
  );
}

/** A bare `Q.member` whose `Q` is no value: a type, whose member is the call `Q.member()`, or nothing. */
function checkQualifiedMember(
  qualifier: Expr & { kind: "Variant" },
  member: string,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const { name, pos } = qualifier;
  if (sym.qualifiers.has(name)) {
    checkCallee(`${name}.${member}`, [], pos, sym, errors, ctx);
    return;
  }
  errors.push({
    code: "E0116",
    kind: "undef-qualifier",
    message: `Reference to undefined qualifier "${name}" in "${name}.${member}"${nearestHint(name, sym.qualifiers)}`,
    pos,
  });
}

function variantError(
  e: Expr & { kind: "Variant" },
  sym: SymbolTable,
  ctx: Ctx,
): KumikiError | null {
  if (readsCapitalisedName(e, sym, ctx)) return null;
  return sym.constructorTags.has(e.name) ? payloadCountError(e, sym) : undefinedVariant(e, sym);
}

// A definition's name is spelled right, so no tag is suggested for it.
function undefinedVariant(e: Expr & { kind: "Variant" }, sym: SymbolTable): KumikiError {
  const suggestion = sym.definedNames.has(e.name)
    ? effectNotValue(e.name, sym)
    : nearestHint(e.name, sym.constructorTags);
  return {
    code: "E0116",
    kind: "undef-variant",
    message: `Reference to undefined variant "${e.name}"${suggestion}`,
    pos: e.pos,
  };
}

/**
 * E0213 for a variant written with a number of payloads that no union declaring its tag gives it,
 * which no value of any of them can be. A primitive's name written alone (`Text`) is as much the
 * primitive's name as the tag.
 */
function payloadCountError(e: Expr & { kind: "Variant" }, sym: SymbolTable): KumikiError | null {
  if (e.payload.length === 0 && isPrimTypeName(e.name)) return null;
  const counts = payloadCounts(e.name, sym);
  if (counts.length === 0 || counts.includes(e.payload.length)) return null;
  return {
    code: "E0213",
    kind: "call-arity-mismatch",
    message: `Variant "${e.name}" carries ${counts.join(" or ")} payload(s) but got ${e.payload.length}`,
    pos: e.pos,
  };
}
