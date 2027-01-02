import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import { isStream } from "../answers.ts";
import { typeToString, unaliasType } from "../assignable.ts";
import {
  assertNever,
  type EventPattern,
  type Expr,
  type Pos,
  type ReducerDef,
  type TestDef,
  type TileExpr,
  type TypeExpr,
} from "../ast.ts";
import { BUILTIN_TILES } from "../builtins.ts";
import { forAllGenerator, noGeneratorMessage } from "../for-all-generator.ts";
import { type HandedOver, handedOver, isStatusEvent } from "../handed-over.ts";
import { listing } from "../listing.ts";
import { FILE_FIELDS } from "../stdlib-types.ts";
import {
  bareNameAt,
  type EffectList,
  type EnvSection,
  type EventTile,
  eventParts,
  fitsRecordPosition,
  type GivenSection,
  givenSection,
  isRecordValue,
  isSectionName,
  listedEffect,
  misspells,
  namesNoEffectMessage,
  nearestSection,
  notARecordMessage,
  type RecordField,
  type RecordPosition,
  type ReducerRun,
  recordFieldsOf,
  reducersRunBy,
  sectionNames,
  type TestKind,
  type TestPart,
  testSections,
  type WrittenSection,
} from "../test-sections.ts";
import {
  checkAgainst,
  effectInput,
  emitArityError,
  type Omittable,
  refetchErrors,
} from "./against.ts";
import { checkValueName } from "./capitalised-names.ts";
import {
  bindLocal,
  type Ctx,
  hasError,
  type KumikiError,
  type SymbolTable,
  wildcardText,
} from "./context.ts";
import { effectOutcomeError, effectOutcomeType, handedOverTypes, isEffect } from "./effect.ts";
import { everyField, handsOver, type UiEvent, uiPayload } from "./event-payload.ts";
import { checkEffectArgs, checkExpr } from "./expr.ts";
import { walkExpr } from "./expr-walk.ts";
import { declareFolds } from "./fold-place.ts";
import { commonType, container, inferType, prim } from "./infer.ts";
import { nestedScopes } from "./nested-scopes.ts";
import { eventPayloadType } from "./reducer.ts";
import { checkRouteSeed, isTestSlot } from "./slot.ts";
import { checkEventTrigger } from "./test-event-trigger.ts";
import { checkTileExpr } from "./tile.ts";
import { reachesBrokenDefinition, resolveType } from "./types.ts";
import { undefinedTile } from "./undefined-name.ts";

type Wildcard = Expr & { kind: "Wildcard" };

/** Where a wildcard of a reducer-test's `expect` stands that the test compares no whole value. */
type WildcardMisplace = "inside-key" | "in-expression" | "panic" | "effect";

/**
 * Each wildcard of a reducer-test's `expect` that the test does not compare as a whole value. The
 * test compares a slot's value, an effect's argument and, within either, a List or Tuple item, a
 * record field, a map value and a variant payload; a Set member or map key only whole, since it is
 * keyed by its whole value.
 */
function misplacedWildcards(t: TestDef): Map<Wildcard, WildcardMisplace> {
  const out = new Map<Wildcard, WildcardMisplace>();
  if (t.testKind !== "reducer-test") return out;
  const place = (w: Wildcard, where: WildcardMisplace): void => {
    if (!out.has(w)) out.set(w, where);
  };
  const within = (e: Expr, where: WildcardMisplace): void => {
    walkExpr(e, (n) => {
      if (n.kind === "Wildcard") place(n, where);
    });
  };
  const keyed = (key: Expr): void => {
    if (key.kind !== "Wildcard") within(key, "inside-key");
  };
  walkExpr(t.expect as Expr, (n) => {
    if (n.kind === "ListLit" && n.asSet) for (const it of n.items) keyed(it);
    if (n.kind === "MapLit") for (const en of n.entries) keyed(en.key);
  });
  const compared = (e: Expr): void => {
    switch (e.kind) {
      case "Wildcard":
        return;
      case "RecordLit":
        for (const f of e.fields) compared(f.value);
        return;
      case "ListLit":
      case "TupleLit":
        for (const it of e.items) compared(it);
        return;
      case "MapLit":
        for (const en of e.entries) {
          compared(en.key);
          compared(en.value);
        }
        return;
      case "Variant":
        for (const p of e.payload) compared(p);
        return;
      default:
        within(e, "in-expression");
    }
  };
  for (const { section, value } of testSections(t, "reducer-test", "expect")) {
    switch (section) {
      case "slots":
        if (isRecordValue(value)) compared(value);
        break;
      case "effects":
        if (value.kind !== "ListLit") break;
        for (const it of value.items) {
          const named = listedEffect(it);
          if (it.kind === "Wildcard") place(it, "effect");
          else if (named) for (const a of named.args ?? []) compared(a);
          else within(it, "in-expression");
        }
        break;
      case "panic":
        if (value.kind === "Wildcard") place(value, "panic");
        else within(value, "in-expression");
        break;
      default:
        assertNever(section);
    }
  }
  return out;
}

/** What a wildcard that stands at each place is told, after its own text. */
const MISPLACED_WILDCARD: Record<WildcardMisplace, string> = {
  "inside-key":
    "cannot stand inside a Set member or map key: the member or key is keyed by its whole value, so a wildcard there can only be the whole member or key",
  "in-expression":
    "cannot be part of an expression: the expression is handed the wildcard itself, not the value it stands for",
  panic:
    "cannot stand for the expected panic: the test looks for that text in the panic's message, and a wildcard is no text, so it never matches",
  effect:
    "cannot stand for an expected effect: an expected effect is written by its name, and only its arguments can be wildcards",
};

export function checkTest(t: TestDef, sym: SymbolTable, errors: KumikiError[]): void {
  checkTestNames(t, sym, errors);
  checkEventTrigger(t, sym, errors);
  walkExpr(t.given, (n) => {
    if (n.kind === "Wildcard") {
      errors.push({
        code: "E0109",
        kind: "test-wildcard-misuse",
        message: `Test wildcard "${wildcardText(n)}" is only valid inside a reducer-test \`expect\``,
        pos: n.pos,
      });
    }
  });
  if (t.testKind === "episode-test") {
    if (t.mocks?.kind === "RecordLit") {
      for (const m of t.mocks.fields) {
        if (!isEffect(m.name, sym)) {
          errors.push({
            code: "E0104",
            kind: "undef-effect",
            message: `Mock targets undefined effect "${m.name}"`,
            pos: m.pos,
          });
        }
        const v = m.value;
        const isFromLog = v.kind === "Ref" && v.name === "from-log";
        const isIgnore = v.kind === "Ref" && v.name === "ignore";
        const isOkErr = v.kind === "Call" && (v.callee === "ok" || v.callee === "err");
        if (!isFromLog && !isIgnore && !isOkErr) {
          errors.push({
            code: "E0712",
            kind: "episode-mock-invalid",
            message: `Mock for "${m.name}" must be \`from-log\`, \`ignore\`, \`ok(...)\`, or \`err(...)\``,
            pos: v.pos,
          });
        }
      }
    }
    return;
  }
  if (t.testKind === "property-test") {
    for (const f of t.forAll ?? []) {
      checkValueName(f.name, "`for-all` name", f.pos, errors);
      const before = errors.length;
      resolveType(f.type, sym, errors);
      // An error in the type, or in a definition it reaches, is reported by its own code alone:
      // a name that resolves to nothing (E0117), an arity (E0210), a refinement (E0803, E0804),
      // an alias that resolves to itself (E0009).
      if (errors.length > before || reachesBrokenDefinition(f.type, sym)) continue;
      const g = forAllGenerator(f.type, sym);
      if ("refused" in g) {
        errors.push({
          code: "E0715",
          kind: "for-all-no-generator",
          message: noGeneratorMessage(f.name, g.refused),
          pos: f.pos,
        });
      }
    }
    const checkRunReducer = ({ reducer: rn, args, pos }: ReducerRun): void => {
      if (args.length !== 1) {
        errors.push({
          code: "E0213",
          kind: "call-arity-mismatch",
          message: `Function "run-reducer" expects 1 argument(s) but got ${args.length}`,
          pos,
        });
        return;
      }
      const arg = args[0] as Expr;
      if (rn === undefined) {
        errors.push({
          code: "E0102",
          kind: "undef-reducer",
          message: "run-reducer expects a reducer name",
          pos: arg.pos,
        });
        return;
      }
      if (!sym.reducers.has(rn)) {
        errors.push({
          code: "E0102",
          kind: "undef-reducer",
          message: `Reference to undefined reducer "${rn}" in run-reducer`,
          pos: arg.pos,
        });
      }
    };
    for (const run of reducersRunBy(t.invariant, (name) => sym.fns.has(name))) {
      checkRunReducer(run);
    }
    return;
  }
  if (t.testKind === "reducer-test") {
    // A reducer-test `expect` is always an Expr (a tile-test's is a TileExpr).
    walkExpr(t.expect as Expr, (n) => {
      if (n.kind === "Wildcard" && n.wild === "slot" && !isTestSlot(n.slot, sym)) {
        errors.push({
          code: "E0103",
          kind: "undef-slot",
          message: `Reference to undefined slot "${n.slot}" in <slots.${n.slot}>`,
          pos: n.slotPos,
        });
      }
    });
    for (const [w, where] of misplacedWildcards(t)) {
      errors.push({
        code: "E0109",
        kind: "test-wildcard-misuse",
        message: `Test wildcard "${wildcardText(w)}" ${MISPLACED_WILDCARD[where]}`,
        pos: w.pos,
      });
    }
    if (!sym.reducers.has(t.target ?? "")) {
      errors.push({
        code: "E0102",
        kind: "undef-reducer",
        message: `Reference to undefined reducer "${t.target}"`,
        pos: t.targetPos ?? t.pos,
      });
    }
    const mocks = isRecordValue(t.given) ? givenSection<"reducer-test">(t, "mocks") : undefined;
    if (mocks?.kind === "RecordLit") {
      for (const m of mocks.fields) {
        if (!isEffect(m.name, sym)) {
          errors.push({
            code: "E0104",
            kind: "undef-effect",
            message: `Mock targets undefined effect "${m.name}"`,
            pos: m.pos,
          });
        }
      }
    }
    return;
  }
  const tileTarget = t.target ?? "";
  const targetPos = t.targetPos ?? t.pos;
  if (BUILTIN_TILES.has(tileTarget) && !sym.tiles.has(tileTarget)) {
    const message = `Tile-test target "${tileTarget}" is a built-in tile — a tile-test can only name a tile the program defines`;
    errors.push(undefinedTile(tileTarget, targetPos, sym, "defined", message));
  } else if (!sym.tiles.has(tileTarget)) {
    errors.push(undefinedTile(tileTarget, targetPos, sym));
  }
  checkTileTestInput(t, sym, errors);
  checkTileExpr(
    t.expect as TileExpr,
    sym,
    errors,
    {
      kind: "tile",
      localBinds: new Set(),
      localTypes: new Map(),
      localBinders: new Map(),
      endedScopes: new Map(),
      nestedScopes: nestedScopes(t.expect),
      expectedTree: true,
    },
    { kind: "expect" },
  );
}

function checkTileTestInput(t: TestDef, sym: SymbolTable, errors: KumikiError[]): void {
  const def = sym.tiles.get(t.target ?? "");
  if (!def) return;
  const written = givenField(t, "in");
  const wants = def.in ? 1 : 0;
  const got = written ? 1 : 0;
  if (wants === got) {
    if (written && def.in) {
      checkAgainst(written.value, def.in, sym, errors, {
        kind: "test",
        localBinds: new Set(),
        localTypes: new Map(),
        localBinders: new Map(),
        endedScopes: new Map(),
        // No hint from this table would be read: `checkAgainst` reports no undefined name.
        nestedScopes: new Map(),
        wildcardsReportedElsewhere: true,
      });
    }
    return;
  }
  if (got === 0 && hasUnreadGiven(t)) return;
  errors.push({
    code: "E0213",
    kind: "call-arity-mismatch",
    message: `Tile "${def.name}" expects ${wants} argument(s) but got ${got}`,
    pos: written?.pos ?? t.pos,
  });
}

/** What a section of `given` holds that gives the environment of a test. */
function envType(section: EnvSection, pos: Pos): TypeExpr {
  if (section === "time") return prim("Time", pos);
  return container("List", [prim(section === "random" ? "Float" : "Text", pos)], pos);
}

function hasUnreadGiven(t: TestDef): boolean {
  if (!isRecordValue(t.given)) return true;
  return recordFieldsOf(t.given).some((f) => !isSectionName("tile-test", "given", f.name));
}

function givenField(
  t: TestDef,
  name: GivenSection<"tile-test">,
): { name: string; value: Expr; pos: Pos } | undefined {
  return recordFieldsOf(t.given).find((f) => f.name === name);
}

function checkTestNames(t: TestDef, sym: SymbolTable, errors: KumikiError[]): void {
  const base: Ctx = {
    kind: "test",
    localBinds: new Set(),
    localTypes: new Map(),
    localBinders: new Map(),
    endedScopes: new Map(),
    nestedScopes: nestedScopes(t.given, t.invariant, t.expect, t.mocks),
    rootsShareNoExpression: true,
  };
  for (const f of t.forAll ?? []) bindLocal(base, f.name, f.type);
  const owned: Ctx = { ...base, wildcardsReportedElsewhere: true };

  requireRecord(t.given, "given", errors);
  if (t.testKind === "reducer-test" || t.testKind === "episode-test") {
    requireRecord(t.expect, "expect", errors);
  }
  if (t.testKind === "episode-test") requireRecord(t.mocks, "mocks", errors);

  const outcomes = outcomeReadersOf(t, sym);
  const givenSections = sectionsOf(t, t.testKind, "given", errors);
  for (const f of givenSections) {
    switch (f.section) {
      case "slots":
        if (requireRecord(f.value, "given.slots", errors)) {
          checkTestSlotMap(f.value, sym, errors, owned, "seed");
        }
        break;
      case "event":
        if (requireRecord(f.value, "given.event", errors)) {
          checkTestEvent(f.value, sym, errors, owned);
          checkEventPayload(
            f.value,
            { typed: eventReadersOf(t, sym), outcomes, untyped: runsUntypedReader(t, sym) },
            sym,
            errors,
            owned,
          );
        }
        break;
      case "mocks":
        if (requireRecord(f.value, "given.mocks", errors)) {
          checkTestMockValues(f.value, sym, errors, owned);
        }
        break;
      case "in":
        declareFolds(f.value, sym.tiles.get(t.target ?? "")?.in ?? null, sym);
        checkExpr(f.value, sym, errors, owned);
        break;
      case "running":
        checkTestEffects("given.running", f.value, sym, errors, owned);
        break;
      case "time":
      case "random":
      case "fresh":
        checkExpr(f.value, sym, errors, owned);
        checkAgainst(f.value, envType(f.section, f.value.pos), sym, errors, owned);
        break;
      default:
        assertNever(f.section);
    }
  }
  if (isRecordValue(t.given) && !givenSections.some((f) => f.section === "event")) {
    reportUnwrittenResults(outcomes, [], t.given.pos, errors);
  }
  if (t.invariant) {
    const trial: Ctx = { ...base, runReducerScope: true };
    checkExpr(t.invariant, sym, errors, trial);
    checkAgainst(t.invariant, prim("Bool", t.invariant.pos), sym, errors, trial);
  }
  if (t.testKind === "reducer-test") {
    const expected: Ctx = {
      ...owned,
      reducerExpect: true,
      misplacedWildcard: (w) => misplacedWildcards(t).has(w),
    };
    const sections = sectionsOf(t, "reducer-test", "expect", errors);
    if (!givenSections.some((f) => f.section === "mocks")) checkOneOutcome(sections, errors);
    for (const f of sections) {
      switch (f.section) {
        case "slots":
          if (requireRecord(f.value, "expect.slots", errors)) {
            checkTestSlotMap(f.value, sym, errors, expected, "expected");
          }
          break;
        case "effects":
          checkTestEffects("expect.effects", f.value, sym, errors, expected);
          break;
        case "panic":
          checkExpr(f.value, sym, errors, expected);
          checkAgainst(f.value, prim("Text", f.value.pos), sym, errors, expected);
          if (f.value.kind === "Str" && f.value.value === "") {
            expectsNothing(
              '`panic: ""` passes on any panic, since every message contains the empty text: write a part of the message',
              f.value.pos,
              errors,
            );
          }
          break;
        default:
          assertNever(f.section);
      }
    }
  }
  if (t.testKind === "episode-test") {
    // Checked in the order written, so a scope the `mocks` end is ended for the `expect`.
    checkTestMockValues(t.mocks, sym, errors, base, true);
    for (const f of sectionsOf(t, "episode-test", "expect", errors)) {
      switch (f.section) {
        case "slots-equal":
          if (bareNameAt(f.value, "expect.slots-equal") !== undefined) break;
          if (requireRecord(f.value, "expect.slots-equal", errors)) {
            checkTestSlotMap(f.value, sym, errors, base, "expected");
          }
          break;
        case "no-panics":
        case "no-errors":
          checkHolds(f.section, f.value, sym, errors, base);
          break;
        default:
          assertNever(f.section);
      }
    }
    if (t.expect && comparesNothing(t.expect)) {
      errors.push({
        code: "W0221",
        kind: "test-verifies-nothing",
        severity: "warning",
        message:
          "This test verifies nothing: its `expect` compares no slot and asks for neither " +
          "`no-panics` nor `no-errors`, so it passes whatever the replayed episodes do — write " +
          "`slots-equal: from-log`, `no-panics: true` or `no-errors: true`",
        pos: t.expect.pos,
      });
    }
  }
  // A tile-test's `expect` is a tile expression, checked by `checkTileExpr`.
}

/** Whether an episode-test's `expect` is `{}`, or names `slots-equal` alone with no slot in it. */
function comparesNothing(expect: Expr | TileExpr): boolean {
  const isEmpty = (e: Expr): boolean => isRecordValue(e) && recordFieldsOf(e).length === 0;
  return (
    isRecordValue(expect) &&
    recordFieldsOf(expect).every((f) => f.name === "slots-equal" && isEmpty(f.value))
  );
}

/** `no-panics` and `no-errors` each assert one thing, so the one value either takes is `true`. */
function checkHolds(
  section: "no-panics" | "no-errors",
  value: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const reported = errors.length;
  checkExpr(value, sym, errors, ctx);
  checkAgainst(value, prim("Bool", value.pos), sym, errors, ctx);
  if (hasError(errors, reported)) return;
  if (value.kind === "Bool" && value.value) return;
  expectsNothing(
    `\`${section}\` asserts nothing unless it is \`true\`: write \`${section}: true\`, or leave \`${section}\` out`,
    value.pos,
    errors,
  );
}

function expectsNothing(message: string, pos: Pos, errors: KumikiError[]): void {
  errors.push({ code: "E0718", kind: "test-expects-nothing", message, pos });
}

/** Without mocks a test runs one reducer, and one that panics leaves no state of its own to compare. */
function checkOneOutcome(
  sections: readonly WrittenSection<"reducer-test", "expect">[],
  errors: KumikiError[],
): void {
  if (!sections.some((f) => f.section === "panic")) return;
  for (const f of sections) {
    if (f.section === "panic") continue;
    errors.push({
      code: "E0717",
      kind: "test-expect-conflict",
      message:
        `\`${f.section}\` has nothing to compare beside \`panic\` without \`given.mocks\`, since a reducer that panics commits nothing: ` +
        `remove \`${f.section}\`, or remove \`panic\` to expect the state of a run that does not panic`,
      pos: f.pos,
    });
  }
}

function sectionsOf<K extends TestKind, P extends TestPart>(
  t: TestDef,
  kind: K,
  part: P,
  errors: KumikiError[],
): WrittenSection<K, P>[] {
  const unknown: RecordField[] = [];
  const sections = testSections(t, kind, part, (f) => unknown.push(f));
  const nearest = unknown.map((f) =>
    isSectionName(kind, otherPart(part), f.name) ? undefined : nearestSection(kind, part, f.name),
  );
  const claimed: (string | undefined)[] = [...sections.map((f) => f.section), ...nearest];
  // A `panic` is compared alone (`checkOneOutcome`), so no rename settles a clause that has both.
  const outcomes = new Set(claimed.filter((name) => name !== undefined));
  const conflict = part === "expect" && outcomes.has("panic") && outcomes.size > 1;
  for (const [i, f] of unknown.entries()) {
    const near = nearest[i];
    const alone = claimed.filter((name) => name === near).length === 1;
    const renames = near !== undefined && alone && !conflict && misspells(f.name, near);
    errors.push({
      code: "E0714",
      kind: "test-section-unknown",
      message: unknownSectionMessage(kind, part, f.name, near),
      pos: f.pos,
      ...(renames ? { nearestSection: near } : {}),
    });
  }
  return sections;
}

function otherPart(part: TestPart): TestPart {
  return part === "given" ? "expect" : "given";
}

function unknownSectionMessage(
  kind: TestKind,
  part: TestPart,
  written: string,
  nearest: string | undefined,
): string {
  const other = otherPart(part);
  const article = /^[aeiou]/.test(kind) ? "an" : "a";
  const hint = isSectionName(kind, other, written)
    ? ` — "${written}" is ${other === "expect" ? "an" : "a"} \`${other}\` section`
    : nearest === undefined
      ? ""
      : ` — did you mean "${nearest}"?`;
  return (
    `Unknown section "${written}" in ${article} ${kind} \`${part}\`${hint}` +
    ` (accepted: ${sectionNames(kind, part).join(", ")})`
  );
}

function requireRecord(
  value: Expr | TileExpr | undefined,
  position: RecordPosition,
  errors: KumikiError[],
): boolean {
  if (value === undefined || fitsRecordPosition(value, position)) return true;
  errors.push({
    code: "E0713",
    kind: "test-shape-invalid",
    message: notARecordMessage(position) + (givesNow(value) ? "; the time is given as `time`" : ""),
    pos: value.pos,
  });
  return false;
}

/** Whether `value` is the map that a record with the field `now` reads as, since `now` is a value. */
function givesNow(value: Expr | TileExpr): boolean {
  if (value.kind !== "MapLit") return false;
  return value.entries.some(({ key }) => key.kind === "Call" && key.callee === "now");
}

function checkTestSlotMap(
  rec: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  role: "seed" | "expected",
): void {
  for (const f of recordFieldsOf(rec)) {
    const known = isTestSlot(f.name, sym);
    if (!known) {
      errors.push({
        code: "E0103",
        kind: "undef-slot",
        message: `Reference to undefined slot "${f.name}"`,
        pos: f.pos,
      });
    }
    const slot = sym.slots.get(f.name);
    declareFolds(f.value, slot?.type ?? null, sym);
    checkExpr(f.value, sym, errors, ctx);
    if (slot) checkAgainst(f.value, slot.type, sym, errors, ctx);
    else if (known) checkRouteSeed(f.value, sym, errors, ctx, role);
  }
}

function checkTestEvent(event: Expr, sym: SymbolTable, errors: KumikiError[], ctx: Ctx): void {
  const { tile, effect, payload } = eventParts(event);
  if (tile && !sym.tiles.has(tile.name)) checkEventTile(tile, sym, errors);
  const unresolved = effect && effectOutcomeError(effect, sym);
  if (unresolved) errors.push(unresolved);
  for (const f of payload) checkExpr(f.value, sym, errors, ctx);
  // `type` and `target` are a trigger and a tile's name, not expressions, but a `null` there is
  // still the expression E0235 reports.
  for (const f of recordFieldsOf(event)) {
    if ((f.name === "type" || f.name === "target") && f.value.kind === "Null") {
      checkExpr(f.value, sym, errors, ctx);
    }
  }
}

/**
 * A tile the program does not define. A ui event's `target` may name a built-in tile, but a tile
 * event names a tile as its trigger does, and `on=tile.mount(text)` is refused.
 */
function checkEventTile(tile: EventTile, sym: SymbolTable, errors: KumikiError[]): void {
  const builtin = BUILTIN_TILES.has(tile.name);
  if (builtin && tile.event === undefined) return;
  if (!builtin) {
    const of = tile.event === undefined ? "any" : "defined";
    errors.push(undefinedTile(tile.name, tile.pos, sym, of));
    return;
  }
  const message = `${tile.event}(…) names "${tile.name}", a built-in tile — a tile lifecycle event can only name a tile the program defines`;
  errors.push(undefinedTile(tile.name, tile.pos, sym, "defined", message));
}

/**
 * A reducer the test hands `given.event` to, and the type its trigger hands `$event`: of a `ui.*`
 * one, every field some tile of it hands over.
 */
type EventReader = { reducer: string; type: TypeExpr; ui?: UiEvent };

/**
 * The reducers a test runs on its `given.event` whose trigger types `$event`: a reducer-test's
 * target, and each reducer a property-test's invariant runs, one per type.
 */
function eventReadersOf(t: TestDef, sym: SymbolTable): EventReader[] {
  const readers = new Map<string, EventReader>();
  for (const r of reducersRunOn(t, sym)) {
    const payload = uiPayload(r, sym);
    const type = payload
      ? { ...payload.type, fields: everyField(payload) }
      : eventPayloadType(r.on);
    if (type && !readers.has(typeToString(type))) {
      const ui = payload ? { ui: { on: r.on, payload } } : {};
      readers.set(typeToString(type), { reducer: r.name, type, ...ui });
    }
  }
  return [...readers.values()];
}

/**
 * The reducers a test hands its `given.event`: a reducer-test's target, and each reducer a
 * property-test's invariant runs, in the order written.
 */
function reducersRunOn(t: TestDef, sym: SymbolTable): ReducerDef[] {
  const runs = new Map<string, ReducerDef>();
  const add = (name: string | undefined): void => {
    const r = name === undefined ? undefined : sym.reducers.get(name);
    if (r) runs.set(r.name, r);
  };
  if (t.testKind === "reducer-test") add(t.target);
  if (t.testKind === "property-test") {
    for (const run of reducersRunBy(t.invariant, (name) => sym.fns.has(name))) add(run.reducer);
  }
  return [...runs.values()];
}

/**
 * A reducer whose trigger is handed values by position: an effect's result, as
 * `<effect>.ok($value, $input)`, or a failure, as `app.http-401($error, $effect)`. A test writes
 * them as the fields {@link HandedOver} names. `types` holds the type of each, `null` for one with
 * no declared type.
 */
type OutcomeReader = HandedOver & {
  reducer: string;
  types: readonly (TypeExpr | null)[];
  /** The effect whose input the second one is. */
  inputOf?: string;
};

function outcomeReadersOf(t: TestDef, sym: SymbolTable): OutcomeReader[] {
  return reducersRunOn(t, sym).flatMap((r): OutcomeReader[] => {
    const handed = readByPosition(r.on);
    if (!handed) return [];
    const inputOf = r.on.kind === "EffectEvent" ? { inputOf: r.on.effect } : {};
    return [{ ...handed, reducer: r.name, types: handedOverTypes(r, sym), ...inputOf }];
  });
}

/** What `on` hands over by position, but for a status event that names none of it. */
function readByPosition(on: EventPattern): HandedOver | undefined {
  const handed = handedOver(on);
  return isStatusEvent(on) && handed?.binds.length === 0 ? undefined : handed;
}

/** Whether a test runs a reducer whose trigger is no effect's outcome and types no `$event`. */
function runsUntypedReader(t: TestDef, sym: SymbolTable): boolean {
  return reducersRunOn(t, sym).some(
    (r) =>
      readByPosition(r.on) === undefined &&
      eventPayloadType(r.on) === null &&
      uiPayload(r, sym) === null,
  );
}

/** Whether the trigger names the position. `_`, or no bind at all, leaves nothing to read. */
function readsPosition(o: OutcomeReader, position: number): boolean {
  const bind = o.binds[position];
  return bind !== undefined && bind.name !== "_";
}

/** A position the trigger binds reads the field the test writes, so a test leaving it out is E0214. */
function reportUnwrittenResults(
  outcomes: OutcomeReader[],
  written: string[],
  pos: Pos,
  errors: KumikiError[],
): void {
  for (const o of outcomes) {
    o.fields.forEach((field, i) => {
      if (!readsPosition(o, i) || written.includes(field)) return;
      errors.push({
        code: "E0214",
        kind: "missing-record-field",
        message: `given.event is missing field "${field}", which reducer "${o.reducer}" binds as ${o.binds[i]?.name} on ${o.head}`,
        pos,
      });
    });
  }
}

/**
 * The reducers a test hands its `given.event`, by how each reads it: through a trigger that types
 * `$event`, as an effect's outcome, or through a trigger that types neither.
 */
type EventConsumers = { typed: EventReader[]; outcomes: OutcomeReader[]; untyped: boolean };

/** A reader of `$event` whose type is a record, with that record's fields. */
type RecordReader = { read: EventReader; fields: { name: string; type: TypeExpr }[] };

/**
 * `$event` is the event's payload, or the value of its `el` field, which leaves the payload's
 * other fields out. A record written there names as many fields as the test needs: each is held to
 * its type in every reader that declares it, and is E0108 where none does. A field the test leaves
 * out holds a blank value of its type, so it needs no check. An effect's outcome is read from the
 * payload's `value` or `error` and `key`, and `el` is one of the payload's fields only where no
 * reader's trigger types `$event`. A reducer whose trigger types no `$event` reads whatever field
 * the test writes, so where one runs and no reader's trigger types `$event`, which fails the test
 * on a field its type lacks, a field the others leave unnamed is not reported. `el` still is, since
 * it stands for the whole payload an outcome is read from.
 */
function checkEventPayload(
  event: Expr,
  { typed: readers, outcomes, untyped }: EventConsumers,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const { payload } = eventParts(event);
  const el = readers.length > 0 ? payload.find((f) => f.name === "el")?.value : undefined;
  const records = readers.flatMap((read): RecordReader[] => {
    const declared = unaliasType(read.type, sym);
    return declared?.kind === "TypeRecord" ? [{ read, fields: declared.fields }] : [];
  });
  if (el !== undefined && !isRecordValue(el)) {
    checkEventValue(el, readers, records, sym, errors, ctx);
    reportUnwrittenResults(outcomes, [], event.pos, errors);
    return;
  }
  if (records.length === 0 && outcomes.length === 0) return;
  const anyField = untyped && records.length === 0;
  const written = el === undefined ? payload : recordFieldsOf(el);
  for (const f of written) {
    // `PanicInfo` and `RouteErrorInfo` share a field's type, so it is checked once.
    const types = new Map<string, { type: TypeExpr; omittable?: Omittable | undefined }>();
    const declared = declaredTypes(f.name, records, sym);
    for (const type of declared) types.set(typeToString(type), { type });
    let named = records.some(({ fields }) => fields.some((d) => d.name === f.name));
    for (const o of outcomes) {
      const position = o.fields.indexOf(f.name);
      if (position === -1) continue;
      named = true;
      const type = o.types[position];
      if (!type || !readsPosition(o, position)) continue;
      const input = position === 1 && o.inputOf ? effectInput(o.inputOf, sym) : undefined;
      const omittable = input?.omittable;
      const shown = typeToString(type);
      const other = types.get(shown);
      types.set(shown, {
        type,
        omittable: other ? bothOmit(other.omittable, omittable) : omittable,
      });
    }
    for (const { type, omittable } of types.values()) {
      checkAgainst(f.value, type, sym, errors, ctx, { omittable });
    }
    if (!named && f.name !== VARIANT_TAG_FIELD && !(anyField && f.name !== "el")) {
      errors.push({
        code: "E0108",
        kind: "undef-member",
        message:
          outcomes.length === 0
            ? noEventFieldMessage(f.name, records)
            : noResultFieldMessage(f.name, records, outcomes),
        pos: f.pos,
      });
    }
  }
  reportUnwrittenResults(
    outcomes,
    written.map((f) => f.name),
    event.pos,
    errors,
  );
}

/**
 * The types a test's value of the field `name` is held to. Two tiles may hand over one field as
 * different types, and a value is of one of them, so theirs is the type they share, or none.
 */
function declaredTypes(
  name: string,
  records: readonly RecordReader[],
  sym: SymbolTable,
): TypeExpr[] {
  const typeIn = ({ fields }: RecordReader) => fields.filter((d) => d.name === name);
  const elsewhere = records.filter((r) => !r.read.ui).flatMap(typeIn);
  const handedOver = records.filter((r) => r.read.ui).flatMap(typeIn);
  const shared = commonType(
    handedOver.map((d) => d.type),
    sym,
  );
  return [...elsewhere.map((d) => d.type), ...(shared ? [asWritten(shared, sym)] : [])];
}

/** `type` as a test writes a value of it: a `File` has no literal, so its fields stand for it. */
function asWritten(type: TypeExpr, sym: SymbolTable, within: readonly string[] = []): TypeExpr {
  switch (type.kind) {
    case "TypePrim":
      return type.name === "File" ? { ...FILE_FIELDS, pos: type.pos } : type;
    case "TypeApp":
      return { ...type, args: type.args.map((arg) => asWritten(arg, sym, within)) };
    case "TypeRecord":
      return {
        ...type,
        fields: type.fields.map((d) => ({ ...d, type: asWritten(d.type, sym, within) })),
      };
    case "TypeRef": {
      const named = within.includes(type.name) ? undefined : unaliasType(type, sym);
      if (named?.kind !== "TypePrim" && named?.kind !== "TypeRecord") return type;
      const written = asWritten(named, sym, [...within, type.name]);
      return typeToString(written) === typeToString(named) ? type : written;
    }
    default:
      return type;
  }
}

/** The fields two readers of one value each take it without. */
const bothOmit = (a: Omittable | undefined, b: Omittable | undefined): Omittable | undefined =>
  a && b && ((field) => a(field) && b(field));

/**
 * Every reader reads the one `el` value, so it is held to the type that holds each other reader's
 * fields: a `RouteErrorInfo` where an `app.error` and a `route.error` reducer both run. A value a
 * reader refuses is one mistake, reported once. Of what a ui event hands over it need hold only
 * what the reducer reads, so it is held to the types of the fields it has.
 */
function checkEventValue(
  el: Expr,
  readers: EventReader[],
  records: RecordReader[],
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (records.some((r) => r.read.ui)) {
    const given = inferType(el, sym, ctx);
    const own = given && unaliasType(given, sym);
    if (own?.kind !== "TypeRecord") return;
    const fields = own.fields.map((d) => {
      const [type = d.type] = declaredTypes(d.name, records, sym);
      return { ...d, type };
    });
    const unnamed = fields.find(
      (d) => !records.some((r) => r.fields.some((f) => f.name === d.name)),
    );
    if (unnamed) {
      const message = noEventFieldMessage(unnamed.name, records);
      errors.push({ code: "E0108", kind: "undef-member", message, pos: el.pos });
      return;
    }
    checkAgainst(el, { ...own, fields }, sym, errors, ctx);
    return;
  }
  const covering =
    records.length === readers.length
      ? records.find((wide) => records.every((narrow) => holdsFields(wide, narrow)))
      : undefined;
  for (const read of covering ? [covering.read] : readers) {
    const reported = errors.length;
    checkAgainst(el, read.type, sym, errors, ctx);
    if (hasError(errors, reported)) return;
  }
}

/** Whether `wide` declares each of `narrow`'s fields, with the same type. */
function holdsFields(wide: RecordReader, narrow: RecordReader): boolean {
  return narrow.fields.every((d) =>
    wide.fields.some((f) => f.name === d.name && typeToString(f.type) === typeToString(d.type)),
  );
}

function noEventFieldMessage(name: string, records: RecordReader[]): string {
  const fields = [...new Set(records.flatMap((r) => r.fields.map((d) => `"${d.name}"`)))];
  const tail = `field "${name}" (${fields.join(" / ")}): a test's given.event names as many of them as the test needs`;
  const [only] = records;
  if (records.length === 1 && only?.read.ui) {
    const { on, payload } = only.read.ui;
    return `Reducer "${only.read.reducer}" is handed no field "${name}"${handsOver(name, on, payload)}`;
  }
  if (records.length === 1 && only) {
    return `Reducer "${only.read.reducer}" reads $event as a ${typeToString(only.read.type)}, which has no ${tail}`;
  }
  const reducers = listing(
    records.map((r) => `"${r.read.reducer}"`),
    "and",
  );
  const types = listing(
    records.map((r) => `a ${typeToString(r.read.type)}`),
    "and",
  );
  const none = records.length === 2 ? "neither" : "none of them";
  return `Reducers ${reducers} read $event as ${types}, and ${none} has a ${tail}`;
}

function noResultFieldMessage(
  name: string,
  records: RecordReader[],
  outcomes: OutcomeReader[],
): string {
  const [only] = outcomes;
  if (records.length === 0 && outcomes.length === 1 && only) {
    const [result, second] = only.fields;
    const meaning =
      second === "key" ? "the input the effect was emitted with" : "the name of the effect";
    return (
      `Reducer "${only.reducer}" runs on ${only.head}, which hands it no field "${name}": a test's ` +
      `given.event writes the result as "${result}" and ${meaning} as "${second}"`
    );
  }
  const fields = [
    ...new Set([
      ...records.flatMap((r) => r.fields.map((d) => d.name)),
      ...outcomes.flatMap((o) => o.fields),
    ]),
  ].map((f) => `"${f}"`);
  const reducers = [...records.map((r) => r.read.reducer), ...outcomes.map((o) => o.reducer)];
  const none = reducers.length === 2 ? "neither" : "none of them";
  return `Reducers ${listing(
    reducers.map((r) => `"${r}"`),
    "and",
  )} read given.event, and ${none} has a field "${name}" (${fields.join(" / ")})`;
}

/** `[persist(x), other]` — the effects `section` lists. */
function checkTestEffects(
  section: EffectList,
  list: Expr,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (list.kind !== "ListLit") {
    errors.push({
      code: "E0713",
      kind: "test-shape-invalid",
      message: `\`${section}\` must be a list of effects`,
      pos: list.pos,
    });
    return;
  }
  for (const item of list.items) {
    const named = listedEffect(item);
    if (named === undefined || (named.refetch && section === "given.running")) {
      // `null` is E0235 wherever it is written, and a whole-entry wildcard is E0109 from the
      // placement walk, so neither is also this.
      if (item.kind === "Null") checkExpr(item, sym, errors, ctx);
      else if (item.kind !== "Wildcard") {
        errors.push({
          code: "E0713",
          kind: "test-shape-invalid",
          message: namesNoEffectMessage(section),
          pos: item.pos,
        });
      }
      continue;
    }
    const { name, args, refetch, pos } = named;
    const input = effectInput(name, sym);
    if (!input) {
      errors.push({
        code: "E0104",
        kind: "undef-effect",
        message: `Reference to undefined effect "${name}"`,
        pos,
      });
    } else if (refetch) errors.push(...refetchErrors(name, sym, pos));
    if (args === undefined) continue;
    checkEffectArgs(name, args, sym, errors, ctx);
    if (!input) continue;
    const arity = emitArityError(name, input.inType, args.length, sym, item.pos);
    if (arity) {
      errors.push(arity);
      continue;
    }
    const arg = args[0];
    if (arg) checkAgainst(arg, input.inType, sym, errors, ctx, { omittable: input.omittable });
  }
}

type MockCall = Expr & { kind: "Call" };

/**
 * `ok(...)` and `err(...)` carry one payload, `()` on a `Unit` half; `delay` its ms and one outcome,
 * and `stream` its items, with the outcome that ends them where one does.
 */
const MOCK_ARITY = { ok: [1, 1], err: [1, 1], delay: [2, 2], stream: [1, 2] } as const;

function mockArityError(
  form: keyof typeof MOCK_ARITY,
  effect: string,
  call: MockCall,
): KumikiError | undefined {
  const [least, most] = MOCK_ARITY[form];
  const got = call.args.length;
  if (got >= least && got <= most) return undefined;
  const wants = least === most ? least : `${least} or ${most}`;
  return {
    code: "E0213",
    kind: "call-arity-mismatch",
    message: `Mock "${form}" for "${effect}" expects ${wants} argument(s) but got ${got}`,
    pos: call.pos,
  };
}

type MockOutcome = MockCall & { callee: "ok" | "err" };

const isMockOutcome = (v: Expr | undefined): v is MockOutcome =>
  v?.kind === "Call" && (v.callee === "ok" || v.callee === "err");

function checkTestMockValues(
  rec: Expr | undefined,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
  episode = false,
): void {
  const checkOutcome = (effect: string, call: MockOutcome): void => {
    for (const a of call.args) checkExpr(a, sym, errors, ctx);
    const arity = mockArityError(call.callee, effect, call);
    if (arity) {
      errors.push(arity);
      return;
    }
    const [payload] = call.args;
    if (payload) {
      checkAgainst(payload, effectOutcomeType(effect, call.callee, sym), sym, errors, ctx);
    }
  };
  const checkStream = (effect: string, call: MockCall): void => {
    const [items, end, ...rest] = call.args;
    for (const a of [items, ...rest]) if (a) checkExpr(a, sym, errors, ctx);
    const arity = mockArityError("stream", effect, call);
    if (arity) errors.push(arity);
    const item = effectOutcomeType(effect, "item", sym);
    if (items && item) checkAgainst(items, container("List", [item], items.pos), sym, errors, ctx);
    if (isMockOutcome(end)) checkOutcome(effect, end);
    else if (end) {
      checkExpr(end, sym, errors, ctx);
      if (!arity) errors.push(notAMock(effect, true, end.pos));
    }
  };
  const streams = (effect: string): boolean => {
    const eff = sym.effects.get(effect);
    return eff !== undefined && isStream(eff, sym);
  };
  for (const f of recordFieldsOf(rec)) {
    const v = f.value;
    if (v.kind === "Call" && v.callee === "stream" && !episode && streams(f.name)) {
      checkStream(f.name, v);
      continue;
    }
    if (episode && v.kind === "Ref" && (v.name === "from-log" || v.name === "ignore")) continue;
    if (isMockOutcome(v)) {
      checkOutcome(f.name, v);
      continue;
    }
    if (v.kind === "Call" && v.callee === "delay" && !episode) {
      const arity = mockArityError("delay", f.name, v);
      for (const [i, a] of v.args.entries()) {
        if (i === 1 && isMockOutcome(a)) checkOutcome(f.name, a);
        // An outcome past the count is still mock vocabulary: only its payload holds names.
        else if (i > 1 && isMockOutcome(a)) for (const p of a.args) checkExpr(p, sym, errors, ctx);
        // With the count right, a second argument that is no outcome is the E0713 below alone.
        else if (i !== 1 || arity) checkExpr(a, sym, errors, ctx);
      }
      if (arity) errors.push(arity);
      // Time is virtual in a test, but the milliseconds are still written as a count.
      else if (v.args[0]) checkAgainst(v.args[0], prim("Int", v.args[0].pos), sym, errors, ctx);
      if (arity || isMockOutcome(v.args[1])) continue;
    }
    // An `episode-test`'s mocks have their own diagnostic, one section up.
    if (episode) continue;
    errors.push(notAMock(f.name, streams(f.name), v.pos));
  }
}

function notAMock(effect: string, streams: boolean, pos: Pos): KumikiError {
  const forms = streams
    ? "`stream([...])`, `stream([...], ok(())|err(...))`, `ok(())`, `err(...)`, or `delay(ms, ok(())|err(...))`"
    : "`ok(...)`, `err(...)`, or `delay(ms, ok(...)|err(...))`";
  const message = `Mock for "${effect}" must be ${forms}`;
  return { code: "E0713", kind: "test-shape-invalid", message, pos };
}
