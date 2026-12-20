import { levenshtein } from "@kumikijs/runtime/text-distance";
import { type Expr, isTileExpr, type Pos, type TestDef, type TileExpr } from "./ast.ts";

export const TEST_SECTIONS = {
  "reducer-test": {
    given: ["slots", "event", "mocks"],
    expect: ["slots", "effects", "panic"],
  },
  "tile-test": {
    given: ["slots", "in"],
    expect: [],
  },
  "property-test": {
    given: ["slots", "event"],
    expect: [],
  },
  "episode-test": {
    given: [],
    expect: ["slots-equal", "no-panics", "no-errors"],
  },
} as const satisfies Record<TestDef["testKind"], Record<TestPart, readonly string[]>>;

/** The two clauses whose value is a record of sections. */
export type TestPart = "given" | "expect";

export type TestKind = keyof typeof TEST_SECTIONS;

export type SectionName<K extends TestKind, P extends TestPart> = {
  [KK in K]: (typeof TEST_SECTIONS)[KK][P][number];
}[K];

/** The sections a kind's `given` accepts. */
export type GivenSection<K extends TestKind> = SectionName<K, "given">;

/** The sections a kind's `expect` accepts. */
export type ExpectSection<K extends TestKind> = SectionName<K, "expect">;

// `keys` is "names" where a key names a section, a slot or an effect, and "fields" where the
// record is a value the test builds.
const RECORD_POSITIONS = {
  given: { shape: "{<section>: …}", keys: "names" },
  expect: { shape: "{<section>: …}", keys: "names" },
  mocks: { shape: "{<effect>: <policy>}", keys: "names" },
  "given.mocks": { shape: "{<effect>: <outcome>}", keys: "names" },
  "given.event": { shape: "{type: …, target: …}", keys: "fields" },
  "given.slots": { shape: "{<slot>: …}", keys: "names" },
  "expect.slots": { shape: "{<slot>: …}", keys: "names" },
  // `from-log` takes the log's own final values as the expectation.
  "expect.slots-equal": { shape: "{<slot>: …}", or: "from-log", keys: "names" },
} as const satisfies Record<string, { shape: string; or?: string; keys: "names" | "fields" }>;

export type RecordPosition = keyof typeof RECORD_POSITIONS;

/** The bare names the table accepts in place of a record. */
export type BareName = Extract<(typeof RECORD_POSITIONS)[RecordPosition], { or: string }>["or"];

export function positionSpec<P extends RecordPosition>(position: P): (typeof RECORD_POSITIONS)[P] {
  return RECORD_POSITIONS[position];
}

export function isRecordPosition(path: string): path is RecordPosition {
  return Object.hasOwn(RECORD_POSITIONS, path);
}

/** Whether `position`'s keys name sections, slots or effects rather than a record's fields. */
export function keysNames(position: RecordPosition): boolean {
  return positionSpec(position).keys === "names";
}

/** What E0713 says about a record position holding something else. */
export function notARecordMessage(position: RecordPosition): string {
  const spec = positionSpec(position);
  const or = "or" in spec ? `, or \`${spec.or}\`` : "";
  return `\`${position}\` must be a record, \`${spec.shape}\`${or}`;
}

export function isRecordValue(e: Expr | TileExpr): boolean {
  if (isTileExpr(e)) return false;
  return e.kind === "RecordLit" || (e.kind === "MapLit" && e.entries.length === 0);
}

export function bareNameAt(e: Expr | TileExpr, position: RecordPosition): BareName | undefined {
  const spec = positionSpec(position);
  if (!("or" in spec) || isTileExpr(e) || e.kind !== "Ref" || e.name !== spec.or) return undefined;
  return spec.or;
}

/** Whether `e` is what `position` accepts: a record, or its one bare name. */
export function fitsRecordPosition(e: Expr | TileExpr, position: RecordPosition): boolean {
  return isRecordValue(e) || bareNameAt(e, position) !== undefined;
}

export function recordValueAt(e: Expr, position: RecordPosition): Expr {
  if (!fitsRecordPosition(e, position)) throw new Error(`E0713 ${notARecordMessage(position)}`);
  return e;
}

export function recordFieldsAt(
  e: Expr | TileExpr | undefined,
  position: RecordPosition,
): (Expr & { kind: "RecordLit" })["fields"] {
  if (e === undefined) return [];
  if (!fitsRecordPosition(e, position)) throw new Error(`E0713 ${notARecordMessage(position)}`);
  return !isTileExpr(e) && e.kind === "RecordLit" ? e.fields : [];
}

/** The names a kind's part accepts, in the order the table lists them. */
export function sectionNames<K extends TestKind, P extends TestPart>(
  kind: K,
  part: P,
): readonly SectionName<K, P>[] {
  return TEST_SECTIONS[kind][part];
}

export function isSectionName<K extends TestKind, P extends TestPart>(
  kind: K,
  part: P,
  written: string,
): written is SectionName<K, P> {
  const names: readonly string[] = TEST_SECTIONS[kind][part];
  return names.includes(written);
}

export type RecordField = (Expr & { kind: "RecordLit" })["fields"][number];

export function recordFieldsOf(e: Expr | TileExpr | undefined): RecordField[] {
  if (e === undefined || isTileExpr(e) || e.kind !== "RecordLit") return [];
  return e.fields;
}

/**
 * The sections of a test's `given` / `expect` that `kind` has, at the top of the part only. The
 * checker and the reference walk both read a test body through this, so they read the same names.
 */
export function testSections<K extends TestKind, P extends TestPart>(
  t: TestDef,
  kind: K,
  part: P,
  unknown?: (field: RecordField) => void,
): { section: SectionName<K, P>; value: Expr }[] {
  const out: { section: SectionName<K, P>; value: Expr }[] = [];
  for (const f of recordFieldsOf(part === "given" ? t.given : t.expect)) {
    if (isSectionName(kind, part, f.name)) out.push({ section: f.name, value: f.value });
    else unknown?.(f);
  }
  return out;
}

/**
 * A `given.event`'s tile, effect and payload. `type` is the trigger grammar's, not an expression;
 * `target` names a tile only on a `ui.*` event, since a timer or effect-driven reducer is aimed at
 * none, and `<effect>.<outcome>` names the effect, as `on=<effect>.ok(…)` does.
 */
export function eventParts(event: Expr): {
  tile: { name: string; pos: Pos } | undefined;
  effect: EventEffect | undefined;
  payload: RecordField[];
} {
  const fields = recordFieldsOf(event);
  const type = fields.find((f) => f.name === "type")?.value;
  const target = isUiEventType(type) ? fields.find((f) => f.name === "target")?.value : undefined;
  return {
    // A capitalised tile name parses as a `Variant`, a lowercase one as a `Ref`.
    tile:
      target?.kind === "Variant" || target?.kind === "Ref"
        ? { name: target.name, pos: target.pos }
        : undefined,
    effect: effectOfEventType(type),
    payload: fields.filter((f) => f.name !== "type" && f.name !== "target"),
  };
}

/** What E0713 says about an `expect.effects` entry that names no effect. */
export const NAMES_NO_EFFECT_MESSAGE =
  "An `expect.effects` entry must name an effect, `<effect>` or `<effect>(…)`";

/**
 * The effect an `expect.effects` entry names and, when it is called, the arguments it pins;
 * `undefined` for an entry that names none. A capitalised name parses as a `Variant` with or
 * without its parentheses; `Audit()` is a call with no arguments, as `persist()` is.
 */
export function expectedEffect(
  entry: Expr,
): { name: string; args: readonly Expr[] | undefined } | undefined {
  switch (entry.kind) {
    case "Ref":
      return { name: entry.name, args: undefined };
    case "Call":
      return { name: entry.callee, args: entry.args };
    case "Variant":
      return {
        name: entry.name,
        args: entry.payload.length > 0 || entry.emptyParens ? entry.payload : undefined,
      };
    default:
      return undefined;
  }
}

function isUiEventType(type: Expr | undefined): boolean {
  if (type === undefined) return false;
  // `ui.click` parses as a field read on the name `ui`.
  if (type.kind === "FieldAccess") return type.base.kind === "Ref" && type.base.name === "ui";
  return false;
}

/**
 * The effect an event `type` names and the outcome it reads; `pos` is the effect's name, where E0104
 * and E0108 both point.
 */
export type EventEffect = { name: string; outcome: string; pos: Pos };

/**
 * The heads of a `<head>.<event>` type that name an event of their own rather than an effect's
 * outcome. A test cannot write `app.*` or `tile.*`, whose heads are keywords in an expression, and
 * it writes a timer bare.
 */
const NON_EFFECT_EVENT_HEADS: ReadonlySet<string> = new Set(["ui", "route"]);

function effectOfEventType(type: Expr | undefined): EventEffect | undefined {
  if (type?.kind !== "FieldAccess") return undefined;
  const head = type.base;
  // A capitalised effect's name parses as a payload-less `Variant`, a lowercase one as a `Ref`.
  const named = head.kind === "Ref" || (head.kind === "Variant" && head.payload.length === 0);
  if (!named || NON_EFFECT_EVENT_HEADS.has(head.name)) return undefined;
  return { name: head.name, outcome: type.field, pos: head.pos };
}

export function givenSection<K extends TestKind>(
  t: TestDef,
  name: GivenSection<K>,
): Expr | undefined {
  return recordFieldsAt(t.given, "given").find((f) => f.name === name)?.value;
}

export function expectSection<K extends TestKind>(
  t: TestDef,
  name: ExpectSection<K>,
): Expr | undefined {
  return recordFieldsAt(t.expect, "expect").find((f) => f.name === name)?.value;
}

export function nearestSection(
  kind: TestKind,
  part: TestPart,
  written: string,
): string | undefined {
  let best: string | undefined;
  let bestScore = Number.POSITIVE_INFINITY;
  let tied = false;
  for (const name of sectionNames(kind, part)) {
    const d = levenshtein(written, name);
    const abbreviates = name.length >= 3 && (name.startsWith(written) || written.startsWith(name));
    if (!abbreviates && d > 2 && d > Math.ceil(written.length / 4)) continue;
    if (d < bestScore) {
      bestScore = d;
      best = name;
      tied = false;
    } else if (d === bestScore) {
      tied = true;
    }
  }
  return tied ? undefined : best;
}
