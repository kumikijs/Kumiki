import { levenshtein } from "@kumikijs/runtime/text-distance";
import { type Expr, isTileExpr, type Pos, type TestDef, type TileExpr } from "./ast.ts";
import { callsBuiltin, RUN_REDUCER } from "./builtin-calls.ts";
import { refetchOf } from "./effect-member.ts";
import { HEAD_EVENTS } from "./event-names.ts";
import { walkExpr } from "./typecheck/expr-walk.ts";

/** What the sections of `given` that every kind but `episode-test` takes give of the environment. */
const ENV_SECTIONS = ["time", "random", "fresh"] as const;

export const TEST_SECTIONS = {
  "reducer-test": {
    given: ["slots", "event", "mocks", "running", ...ENV_SECTIONS],
    expect: ["slots", "effects", "panic"],
  },
  "tile-test": {
    given: ["slots", "in", "running", ...ENV_SECTIONS],
    expect: [],
  },
  "property-test": {
    given: ["slots", "event", "running", ...ENV_SECTIONS],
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

export type EnvSection = (typeof ENV_SECTIONS)[number];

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

/** A section a test body writes, and where its key is. */
export type WrittenSection<K extends TestKind, P extends TestPart> = {
  section: SectionName<K, P>;
  value: Expr;
  pos: Pos;
};

/**
 * The sections of a test's `given` / `expect` that `kind` has, at the top of the part only. The
 * checker and the reference walk both read a test body through this, so they read the same names.
 */
export function testSections<K extends TestKind, P extends TestPart>(
  t: TestDef,
  kind: K,
  part: P,
  unknown?: (field: RecordField) => void,
): WrittenSection<K, P>[] {
  const out: WrittenSection<K, P>[] = [];
  for (const f of recordFieldsOf(part === "given" ? t.given : t.expect)) {
    if (isSectionName(kind, part, f.name))
      out.push({ section: f.name, value: f.value, pos: f.pos });
    else unknown?.(f);
  }
  return out;
}

/**
 * The tile a `given.event` names, and the tile event that names it when `type` does, as
 * `tile.mount(Card)` does; a ui event's `target` names it under no event.
 */
export type EventTile = { name: string; pos: Pos; event?: string };

/**
 * A `given.event`'s tile, effect and payload. `type` is an event the trigger grammar names, read by
 * the parser as `on=` reads it. The tile is a ui event's `target`, since a timer or effect-driven
 * reducer is aimed at none, or the one `tile.mount(…)` / `tile.unmount(…)` is about; an effect's
 * outcome, `<effect>.<outcome>`, names the effect, as `on=<effect>.ok(…)` does.
 */
export function eventParts(event: Expr): {
  tile: EventTile | undefined;
  effect: EventEffect | undefined;
  payload: RecordField[];
} {
  const fields = recordFieldsOf(event);
  const type = fields.find((f) => f.name === "type")?.value;
  const target = isUiEventType(type) ? fields.find((f) => f.name === "target")?.value : undefined;
  return {
    tile: tileOfEventType(type) ?? targetNamed(target),
    effect: effectOfEventType(type),
    payload: fields.filter((f) => f.name !== "type" && f.name !== "target"),
  };
}

/** The two sections that list effects: those a reducer emitted, and those running as a test starts. */
export type EffectList = "expect.effects" | "given.running";

/** What E0713 says about an entry of `list` that names no effect, or one in a form `list` has not. */
export const namesNoEffectMessage = (list: EffectList): string =>
  `${list === "expect.effects" ? "An" : "A"} \`${list}\` entry must name an effect, \`<effect>\` or \`<effect>(…)\``;

export type ListedEffect = {
  readonly name: string;
  readonly pos: Pos;
  /** It is written `<effect>.refetch`. */
  readonly refetch: boolean;
  readonly args: readonly Expr[] | undefined;
};

/**
 * The effect an entry of an {@link EffectList} names and, when it is called, the arguments it pins;
 * `undefined` for an entry that names none. A capitalised name parses as a `Variant` with or
 * without its parentheses; `Audit()` is a call with no arguments, as `persist()` is.
 */
export function listedEffect(entry: Expr): ListedEffect | undefined {
  const again = refetchOf(entry);
  if (again) return { ...again, args: again.args ?? undefined, refetch: true };
  const { pos } = entry;
  switch (entry.kind) {
    case "Ref":
      return { name: entry.name, pos, refetch: false, args: undefined };
    case "Call":
      return { name: entry.callee, pos, refetch: false, args: entry.args };
    case "Variant":
      return {
        name: entry.name,
        pos,
        refetch: false,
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

function effectOfEventType(type: Expr | undefined): EventEffect | undefined {
  const head = eventHead(type);
  if (type?.kind !== "FieldAccess" || head === undefined || HEAD_EVENTS.has(head.name)) {
    return undefined;
  }
  return { name: head.name, outcome: type.field, pos: head.pos };
}

/** The head an event `type` is written under, at its own position: `ui` in `ui.click`. */
function eventHead(type: Expr | undefined): { name: string; pos: Pos } | undefined {
  const head =
    type?.kind === "FieldAccess"
      ? type.base
      : type?.kind === "MethodCall"
        ? type.receiver
        : undefined;
  return head?.kind === "Ref" ? head : undefined;
}

/** The name a `target` writes: a capitalised one parses as a `Variant`, a lowercase one as a `Ref`. */
export function targetNamed(target: Expr | undefined): { name: string; pos: Pos } | undefined {
  return target?.kind === "Variant" || target?.kind === "Ref"
    ? { name: target.name, pos: target.pos }
    : undefined;
}

function tileOfEventType(type: Expr | undefined): EventTile | undefined {
  if (type?.kind !== "MethodCall" || eventHead(type)?.name !== "tile") return undefined;
  const tile = type.args[0];
  return tile?.kind === "Ref"
    ? { name: tile.name, pos: tile.pos, event: `tile.${type.method}` }
    : undefined;
}

/** A `run-reducer` call, and the reducer its one argument names where it names one. */
export type ReducerRun = { reducer: string | undefined; args: Expr[]; pos: Pos };

/**
 * The reducers a property-test's invariant runs: its `run-reducer` calls, in either spelling. None
 * where the program declares a `fn run-reducer`, which both spellings then call.
 */
export function reducersRunBy(
  invariant: Expr | undefined,
  declaresFn: (name: string) => boolean,
): ReducerRun[] {
  if (!callsBuiltin(RUN_REDUCER, declaresFn)) return [];
  const runs: ReducerRun[] = [];
  walkExpr(invariant, (n) => {
    if (
      (n.kind === "Call" && n.callee === RUN_REDUCER) ||
      (n.kind === "MethodCall" && n.method === RUN_REDUCER)
    ) {
      const [arg] = n.args;
      const named = n.args.length === 1 && (arg?.kind === "Ref" || arg?.kind === "Variant");
      runs.push({ reducer: named ? arg.name : undefined, args: n.args, pos: n.pos });
    }
  });
  return runs;
}

export function givenSection<K extends TestKind>(
  t: TestDef,
  name: GivenSection<K>,
): Expr | undefined {
  return recordFieldsAt(t.given, "given").find((f) => f.name === name)?.value;
}

/** The sections `t` writes that give the environment it runs in, in the order of the table. */
export function envSections(t: TestDef): { name: EnvSection; value: Expr }[] {
  const written = new Map(recordFieldsAt(t.given, "given").map((f) => [f.name, f.value]));
  return ENV_SECTIONS.flatMap((name) => {
    const value = written.get(name);
    return value === undefined ? [] : [{ name, value }];
  });
}

export function expectSection<K extends TestKind>(
  t: TestDef,
  name: ExpectSection<K>,
): Expr | undefined {
  return recordFieldsAt(t.expect, "expect").find((f) => f.name === name)?.value;
}

/** Whether `written` is `name` misspelled or cut short, and not a longer name that says more. */
export function misspells(written: string, name: string): boolean {
  const close = Math.min(2, Math.ceil(written.length / 4));
  return name.startsWith(written) || levenshtein(written, name) <= close;
}

/** The section a message suggests for `written`. */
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
