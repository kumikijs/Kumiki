import type { EffectOutcome, IndexedDbStore, KeyKind, ShowShape } from "@kumikijs/runtime";
import type { UiEventKind } from "./event-names.ts";
import type { SourceError } from "./source-error.ts";
import type { PrimName } from "./stdlib-types.ts";

export type Pos = {
  /** 1-based, through the whole text of the program. */
  line: number;
  col: number;
  /** In a program of several files, the file and the line in it. */
  file?: { path: string; line: number };
};

/**
 * On a value, statement or tile `match`: `outer` is where the `match` starts whose last arm this
 * one ends with nothing closing it off, so every arm written after it is its own.
 * Absent once parentheses or braces close it.
 */
export type EndsOuterArm = { outer?: Pos };

export type Token =
  | { kind: "ident"; value: string; pos: Pos }
  | { kind: "kw"; value: string; pos: Pos }
  | { kind: "num"; value: number; raw: string; pos: Pos }
  | {
      kind: "str";
      value: string;
      pos: Pos;
      /** Its closing quote is likely missing, so that it ends at a later string's first. */
      unclosed?: true;
    }
  | { kind: "op"; value: string; pos: Pos }
  /** Text that is no token, which only a reading that goes on past it has. */
  | { kind: "bad"; value: string; error: SourceError; pos: Pos }
  | { kind: "eof"; pos: Pos };

export type Program = {
  kind: "Program";
  defs: Def[];
  /** What `parseSource` could not read, which `check` reports. Absent where the program parses. */
  unread?: {
    /** Each syntax error, in the order of the source. */
    errors: SourceError[];
    defs: UnreadDef[];
  };
};

/** A definition that does not parse, or text where one should start. It is none of `defs`. */
export type UnreadDef = {
  /** The word a definition starts with, and the name after it, where they are there. */
  layer?: string;
  name?: string;
  /** The names it may declare, which others may use. */
  declares: readonly string[];
  /** Why it does not parse. */
  error: SourceError;
  /** Its tokens, one or more. */
  tokens: readonly Token[];
};

export type Def =
  | TypeDef
  | SlotDef
  | ReducerDef
  | TileDef
  | FnDef
  | EffectDef
  | AppDef
  | ThemeDef
  | MotionDef
  | TestDef;

// ----- test layer (in-language tests; excluded from the production build) -----

export type TestDef = {
  kind: "TestDef";
  name: string;
  /** `reducer-test` targets a reducer; `tile-test` a tile; `episode-test` replays an episode log; `property-test` has no target. */
  testKind: "reducer-test" | "tile-test" | "property-test" | "episode-test";
  /** Reducer / tile name. Absent for `property-test` / `episode-test`. */
  target?: string;
  targetPos?: Pos;
  /** The `given = { ... }` record literal (interpreted, not codegen'd as-is). */
  given: Expr;
  /** `expect = { slots, effects }` / `{ panic }` (record) for reducer-test; a tile expression for tile-test; `episode-test` uses a record (`{slots-equal, no-panics, ...}`). */
  expect?: Expr | TileExpr;
  /** `tile-test` only: how many levels the expected tree nests, counted as `TileDef.depth` is. */
  expectDepth?: number;
  /** `property-test` only: the `for-all = { name: Type }` generators. */
  forAll?: { name: string; type: TypeExpr; pos: Pos }[];
  /** `property-test` only: the boolean `invariant` expression checked per case. */
  invariant?: Expr;
  /** `property-test` only: trial count, a whole number, 1 or more (default 100). */
  count?: number;
  /** `property-test` only: shrink on failure (default true). */
  shrink?: boolean;
  /** `episode-test` only: path to the episode-log file relative to the .kumiki source. */
  load?: string;
  /** `episode-test` only: per-effect mock policy (`from-log` / `ignore` / `ok(v)` / `err(e)`). */
  mocks?: Expr;
  pos: Pos;
};

export type ThemeValue = string | number | { [k: string]: ThemeValue };

/**
 * A string or number a `theme` body holds: the keys that lead to it, and the position of its first
 * token, a negative number's `-`.
 */
export type ThemeLeaf = { path: readonly string[]; value: string | number; pos: Pos };

export type ThemeDef = {
  kind: "ThemeDef";
  name: string;
  /** The theme that has the tokens this one leaves out. */
  base?: NamedRef;
  /** What is written in this theme, and nothing of its `base`. */
  body: { [k: string]: ThemeValue };
  /**
   * Every string and number the body is written with, in source order, a duplicate key's included.
   * In `body` a duplicate key's later entry replaces the earlier one, so a leaf's path can lead to
   * nothing there.
   */
  leaves: ThemeLeaf[];
  /** Keys seen more than once in the body, at any nesting depth. */
  duplicateKeys?: DuplicateName[];
  pos: Pos;
};

// ----- motion layer (reusable, scoped animations) -----
export type MotionDef = {
  kind: "MotionDef";
  name: string;
  body: { [k: string]: ThemeValue };
  /**
   * Each top-level key of `body` that holds a number, with that number as written: `duration` and
   * `iteration` take an `Int`, and the number in the body cannot tell `300.0` from `300`. A key has
   * an entry exactly when its value in `body` is a number, so a repeated key's entry is its last
   * value's, as in `body`, and a key inside a nested record has none.
   */
  numbers: Readonly<Record<string, NumberLiteral>>;
  /** Keys seen more than once in the body, at any nesting depth. */
  duplicateKeys?: DuplicateName[];
  pos: Pos;
};

export type TypeDef = {
  kind: "TypeDef";
  name: string;
  params: string[];
  /** `tag="type"`: the key that holds the variant's name where JSON writes a value of the union. */
  tag?: { key: string; pos: Pos };
  body: TypeExpr;
  pos: Pos;
};

export type SlotDef = {
  kind: "SlotDef";
  name: string;
  type: TypeExpr;
  modifier?: "transient" | "volatile";
  init: Expr;
  pos: Pos;
};

/** A body that holds statements in another, and where that other starts. */
export type StatementPart = { name: "consequent" | "alternate" | "for" | "match"; pos: Pos };

/** A statement or an `else` on a line laid out after a body without braces, which takes it. */
export type LaidOutPast = {
  pos: Pos;
  /** The outermost such body. */
  part: StatementPart;
  /** How many tokens of that body come before it. */
  bodyTokens: number;
  /** For an `else`: the `if` that takes it, where `part` is of the one it is laid out for. */
  taker?: Pos;
};

export type ReducerDef = {
  kind: "ReducerDef";
  name: string;
  on: EventPattern;
  do: Statement[];
  laidOutPast?: LaidOutPast[];
  pos: Pos;
};

export type TileDef = {
  kind: "TileDef";
  name: string;
  in?: TypeExpr;
  errorBoundary?: string;
  errorBoundaryPos?: Pos;
  subRoutes?: { path: string; tile: string; tilePos?: Pos; pathPos: Pos }[];
  /** Absent ≡ default (true). `false` opts the tile out of automatic restore. */
  scrollRestoration?: boolean;
  /** Clauses written more than once — the later one won silently. */
  duplicateClauses?: DuplicateName[];
  body: TileExpr;
  /**
   * How many levels the body nests on its own, as the parser counts one definition: its
   * expressions included, the body's root at level 1 (E0237).
   */
  depth: number;
  pos: Pos;
};

export type FnDef = {
  kind: "FnDef";
  name: string;
  params: { name: string; type: TypeExpr; pos: Pos }[];
  ret?: TypeExpr;
  body: Expr;
  pos: Pos;
};

export type EffectDef = {
  kind: "EffectDef";
  name: string;
  cap: string;
  /** Where the capability is written. */
  capPos: Pos;
  inType: TypeExpr;
  outType: TypeExpr;
  policy?: PolicyExpr;
  retry?: RetryExpr;
  mapRequest?: Expr; // record literal usually
  /** Set by the checker on an HTTP effect with no `map-request`, whose input is the request. */
  sentAs?: SentAs;
  /** Clauses written more than once — the later one won silently. */
  duplicateClauses?: DuplicateName[];
  pos: Pos;
};

export type AppHttpConfig = {
  baseUrl?: Expr;
  headers?: Expr;
  on401?: NamedRef;
  on403?: NamedRef;
  on5xx?: NamedRef;
  timeout?: Expr;
  credentials?: Expr;
  pos: Pos;
};

export type AppIndexedDbStore = IndexedDbStore;

export type AppIndexedDbConfig = {
  name: string;
  version: number;
  stores: AppIndexedDbStore[];
  pos: Pos;
};

export type AppMetaConfig = {
  title?: string;
  description?: string;
  ogImage?: string;
  favicon?: string;
  lang?: string;
  dir?: "ltr" | "rtl" | "auto";
  pos: Pos;
};

export type AppAnalyticsConfig = {
  provider: "console" | "noop";
  appId?: string;
  pos: Pos;
};

export type NamedRef = { readonly name: string; readonly pos: Pos };

export type DuplicateName = NamedRef;

export type AppDef = {
  kind: "AppDef";
  name: string;
  caps: string[];
  /** Where each of `caps` is written. */
  capsPos: Pos[];
  routes: { path: string; tile: string; tilePos?: Pos; pathPos: Pos }[];
  init: Expr[];
  theme?: NamedRef;
  http?: AppHttpConfig;
  indexedDb?: AppIndexedDbConfig;
  meta?: AppMetaConfig;
  analytics?: AppAnalyticsConfig;
  /** Clauses written more than once — the later one won silently. */
  duplicateClauses?: DuplicateName[];
  configSources?: Expr[];
  pos: Pos;
};

// ----- Types -----

/** `starred: Bool = false`: `default` is what a decoded record without the field holds. */
export type TypeField = { name: string; type: TypeExpr; default?: Expr; pos: Pos };

export type TypeExpr =
  | {
      kind: "TypePrim";
      name: PrimName;
      pos: Pos;
    }
  | { kind: "TypeRef"; name: string; pos: Pos }
  | { kind: "TypeApp"; name: string; args: TypeExpr[]; pos: Pos }
  | { kind: "TypeRecord"; fields: TypeField[]; pos: Pos }
  | { kind: "TypeUnion"; variants: { name: string; payloads: TypeExpr[]; pos: Pos }[]; pos: Pos }
  | { kind: "TypeNominal"; inner: TypeExpr; refinement?: Refinement; pos: Pos }
  | { kind: "TypeRefinement"; inner: TypeExpr; refinement: Refinement; pos: Pos };

/** Where the text of a string literal starts, for a literal whose text is a name. */
export function insideQuotes(str: { pos: Pos }): Pos {
  return { ...str.pos, col: str.pos.col + 1 };
}

const TILE_EXPR_KINDS: ReadonlySet<string> = new Set([
  "TileCall",
  "TileFor",
  "TileWhen",
  "TileIf",
  "TileMatch",
  "TileNothing",
]);

export function isTileExpr(v: Expr | TileExpr): v is TileExpr {
  return TILE_EXPR_KINDS.has((v as TileExpr).kind);
}

/** A capitalised name written alone. It parses as a variant with no payload, whatever it names. */
export function isNameAlone(e: Expr): e is Expr & { kind: "Variant" } {
  return e.kind === "Variant" && e.payload.length === 0 && !e.emptyParens;
}

export type WrittenProp = { value: Expr; namePos: Pos };

/** The states a prop of the same name styles a tile in, by a block of style props. */
const TILE_STATES = new Set(["hover", "focus", "active", "disabled", "selected", "checked"]);

/** The ones a control also has a `Bool` of the same name for. */
const BOOL_STATES = new Set(["disabled", "selected"]);

/**
 * Whether the prop `name` written with `value` is the style of a state. Where a control has a
 * `Bool` of the name as well, only a block written out as `{…}` is.
 */
export function isStateStyle(name: string, value: Expr): boolean {
  return TILE_STATES.has(name) && (!BOOL_STATES.has(name) || isBlock(value));
}

/** Whether `e` is a `{…}` written out, in every branch it has. */
export function isBlock(e: Expr): boolean {
  switch (e.kind) {
    case "IfExpr":
      return isBlock(e.consequent) && isBlock(e.alternate);
    case "LetIn":
      return isBlock(e.body);
    case "MatchExpr":
      return e.arms.every((arm) => isBlock(arm.body));
    default:
      return literalEntries(e) !== null;
  }
}

/**
 * The name a prop is read by. A state's style has one that no source can write, so that it and a
 * control's `Bool` of the same name are two props.
 */
export function propId(name: string, value: Expr): string {
  return isStateStyle(name, value) ? `:${name}` : name;
}

/** Whether `id` is the {@link propId} of a state's style. */
export const isStateStyleId = (id: string): boolean => id.startsWith(":");

// A named argument and a `{…}` entry of the same name are one prop, and every prop reader asks here
// so none reads one spelling only. The block wins when a call writes both; a tile-test's expected
// tree passes no block because a snapshot does not compare it. A tile written as an argument is a
// child. A value builtin's named content is read by `contentArg` instead: it is content, which an
// expected tree compares in either spelling, and a tile written there is E0236, not a child. `name`
// is a `propId`.
export function writtenProp(
  t: TileExpr & { kind: "TileCall" },
  name: string,
  block: readonly TileProp[] = t.props,
): WrittenProp | undefined {
  const prop = block.find((p) => propId(p.name, p.value) === name);
  if (prop) return { value: prop.value, namePos: prop.pos };
  for (const arg of t.args) {
    if (arg.name === undefined || isTileExpr(arg.value)) continue;
    if (propId(arg.name, arg.value) === name) return { value: arg.value, namePos: arg.namePos };
  }
  return undefined;
}

export type LiteralEntry = { readonly name: string; readonly value: Expr; readonly pos: Pos };

/**
 * The entries of a record literal, or of a map literal whose every key is a text literal, and
 * `null` for any other expression, whose names are known only when it runs.
 */
export function literalEntries(e: Expr): readonly LiteralEntry[] | null {
  if (e.kind === "RecordLit") return e.fields;
  if (e.kind !== "MapLit") return null;
  const entries = e.entries.flatMap(({ key, value }) =>
    key.kind === "Str" ? [{ name: key.value, value, pos: key.pos }] : [],
  );
  return entries.length === e.entries.length ? entries : null;
}

/** A field that a literal of a standard-library record may leave out. */
export type LeftOutField = "query-all" | "headers";

export function assertNever(node: never): void {
  void node;
}

/** A number literal: the text it is written as, its sign included, and the number it was read as. */
export type NumberLiteral = { readonly value: number; readonly raw: string };

/**
 * Whether a number literal is an `Int`, which is written with no point. The number it
 * is read as cannot tell, since `0.99999999999999999` is read as 1.
 */
export function isIntLiteral(literal: NumberLiteral): boolean {
  return !literal.raw.includes(".");
}

/**
 * The sign is part of a number literal, but the lexer emits it as
 * its own operator, so `-1` reaches the AST as a negation of `1`. One leading `-`
 * is folded in: `- -1` is the negation of the literal `-1`, so it is `null` here.
 * Parentheses leave no node, so `-(1)` is the literal `-1`.
 */
export function numberLiteral(e: Expr): NumberLiteral | null {
  if (e.kind === "Num") return { value: e.value, raw: e.raw };
  if (e.kind === "UnaryOp" && e.op === "-" && e.rhs.kind === "Num") {
    return { value: -e.rhs.value, raw: `-${e.rhs.raw}` };
  }
  return null;
}

/** A refinement's number argument as written, where it starts, and its place in `args`. */
export type RefinementNumber = NumberLiteral & { readonly index: number; readonly pos: Pos };

/** A predicate a `where` names. The set is closed. */
export type RefinementPred =
  | "between"
  | "nonempty"
  | "len-eq"
  | "len-lt"
  | "len-gt"
  | "positive"
  | "negative"
  | "email"
  | "url"
  | "uuid"
  | "regex"
  | "one-of";

export type Refinement = {
  kind: "Refinement";
  pred: RefinementPred;
  args: (number | string)[];
  /** Each number among `args`, as written. A refinement the compiler builds itself has none. */
  numbers?: readonly RefinementNumber[];
  pos: Pos;
};

// ----- Events -----

/** A key as a trigger writes it, such as `"shift+Enter"`. */
export type WrittenKey = { readonly text: string; readonly pos: Pos };

export type EventPattern =
  | {
      kind: "UiEvent";
      ev: UiEventKind;
      selector: { tile: string; id?: string; tilePos: Pos };
      /** The keys a `ui.key` is written to run on, and otherwise it is any. */
      keys?: readonly WrittenKey[];
      pos: Pos;
    }
  | {
      kind: "EffectEvent";
      effect: string;
      outcome: EffectOutcome;
      binds: NamedRef[];
      effectPos: Pos;
      pos: Pos;
    }
  | { kind: "TimerEvent"; intervalMs: number; name?: string; pos: Pos }
  | {
      kind: "LifecycleEvent";
      name: string;
      tileTarget?: { readonly event: "tile.mount" | "tile.unmount" } & NamedRef;
      routePattern?: {
        readonly event: "route.enter" | "route.leave" | "route.error";
        readonly pattern: string;
        readonly pos: Pos;
      };
      /** The names an event that hands values over by position, such as `app.http-401`, gives them. */
      binds?: NamedRef[];
      pos: Pos;
    };

export type { UiEventKind };

// ----- Statements (reducer body) -----

export type Statement =
  | { kind: "SlotAssign"; lvalue: Lvalue; rhs: Expr; pos: Pos }
  | { kind: "LetStmt"; name: string; namePos: Pos; rhs: Expr; pos: Pos }
  | ({ kind: "Emit" } & Emitted)
  | { kind: "StopTimer"; name: string; namePos: Pos; pos: Pos }
  | { kind: "ForStmt"; bind: string; bindPos: Pos; iter: Expr; body: Statement[]; pos: Pos }
  | { kind: "IfStmt"; cond: Expr; consequent: Statement[]; alternate: Statement[]; pos: Pos }
  | ({
      kind: "MatchStmt";
      scrutinee: Expr;
      arms: { pattern: Pattern; body: Statement[] }[];
      pos: Pos;
    } & EndsOuterArm)
  | { kind: "BlockStmt"; body: Statement[]; pos: Pos }
  | { kind: "PanicStmt"; message: Expr; pos: Pos }
  | { kind: "NoopStmt"; pos: Pos };

export type Lvalue =
  | { kind: "LSlot"; name: string; pos: Pos }
  | { kind: "LIndex"; base: Lvalue; index: Expr; pos: Pos }
  | {
      kind: "LField";
      base: Lvalue;
      field: string;
      pos: Pos;
      accessKind?: "field" | "shortcut";
    };

// ----- Expressions -----

export type { KeyKind };

/**
 * How `$1` / `$2` are bound from what a `filter` / `map` / `find` / `sort-by` fragment is handed,
 * which the checker reads to type them and the lowering to bind them:
 * - `pair`: a `Tuple(A, B)` element, taken apart into `$1` and `$2`;
 * - `key-value`: a Map's entry, its key as `$1` and its value as `$2`;
 * - `key`: an entry whose key alone is `$1`, as a Set's `filter` is handed `[member, true]`;
 * - `value`: one value, `$1`, with no `$2`;
 * - `undecided`: a value whose type the checker cannot decide, taken apart when it is a two-item
 *   array.
 */
export type FragmentShape = "pair" | "key-value" | "key" | "value" | "undecided";

export type { ShowShape };

export type Expr = ExprForm & {
  /**
   * Set by the checker where the value is shown; absent without `check()`, and where the type has
   * no shape or could not be inferred, so the value is read as itself.
   */
  showShape?: ShowShape;
  /** Set by the checker on a `Time` a date field is limited by: the pattern the field's text has. */
  timePattern?: string;
  /** Set by the checker on what a `map-request` sends, a request, its body or a part of one. */
  sentAs?: SentAs;
};

/**
 * What an HTTP effect sends an expression as: a request, the body of one, or a value a body holds.
 * `type` is the body's or the value's, which decides how JSON writes it, or `null` where the checker
 * does not know it.
 */
export type SentAs = {
  readonly part: "request" | "body" | "value";
  readonly type: TypeExpr | null;
};

type ExprForm =
  | { kind: "Num"; value: number; raw: string; pos: Pos }
  | { kind: "Str"; value: string; pos: Pos }
  | { kind: "Bool"; value: boolean; pos: Pos }
  | { kind: "Unit"; pos: Pos }
  // Kumiki has no null: parsed only so the checker can report E0235 where it is written.
  | { kind: "Null"; pos: Pos }
  | { kind: "TupleLit"; items: [Expr, Expr, ...Expr[]]; pos: Pos }
  | { kind: "Ref"; name: string; pos: Pos }
  | { kind: "BinOp"; op: BinOp; lhs: Expr; rhs: Expr; pos: Pos }
  | { kind: "UnaryOp"; op: "-" | "!"; rhs: Expr; pos: Pos }
  | {
      kind: "FieldAccess";
      /** Where the field is written; `pos` is where its receiver starts. */
      namePos?: Pos;
      base: Expr;
      field: string;
      pos: Pos;
      accessKind?: "field" | "shortcut";
      /** See {@link KeyKind}. Filled in by the type checker. */
      keyKind?: KeyKind;
    }
  | { kind: "Index"; base: Expr; index: Expr; pos: Pos }
  | { kind: "Call"; callee: string; args: Expr[]; pos: Pos } // module-level fns and ctors (TodoId.fresh, Duration.ms, ...)
  | {
      kind: "MethodCall";
      /** Where the method is written; `pos` is where its receiver starts. */
      namePos?: Pos;
      receiver: Expr;
      method: string;
      args: Expr[];
      pos: Pos;
      /** See {@link KeyKind}. Filled in by the type checker. */
      keyKind?: KeyKind;
      fragmentShape?: FragmentShape;
    }
  | {
      kind: "RecordLit";
      fields: { name: string; value: Expr; pos: Pos }[];
      pos: Pos;
      /** The field of a standard-library record it leaves out. Filled in by the type checker. */
      leftOut?: LeftOutField;
    }
  | {
      kind: "ListLit";
      items: Expr[];
      pos: Pos;
      asSet?: true;
    }
  | { kind: "MapLit"; entries: { key: Expr; value: Expr }[]; pos: Pos }
  | { kind: "Wildcard"; wild: "any-id"; pos: Pos }
  | { kind: "Wildcard"; wild: "slot"; slot: string; slotPos: Pos; pos: Pos }
  | ({ kind: "MatchExpr"; scrutinee: Expr; arms: MatchArm[]; pos: Pos } & EndsOuterArm)
  | { kind: "IfExpr"; cond: Expr; consequent: Expr; alternate: Expr; pos: Pos }
  | { kind: "LetIn"; name: string; namePos: Pos; value: Expr; body: Expr; pos: Pos }
  | ({ kind: "EmitExpr" } & Emitted)
  | {
      kind: "Variant";
      name: string;
      payload: Expr[];
      pos: Pos;
      /** Set on `Name()`, which only an `expect.effects` entry reads apart from `Name`. */
      emptyParens?: true;
    } // e.g., All, Some(x), Loaded(t)
  | { kind: "TokenRef"; group: string; path: string[]; pos: Pos };

export type MatchArm = {
  pattern: Pattern;
  body: Expr;
};

export type Pattern =
  | { kind: "PVariant"; name: string; binds: string[]; pos: Pos } // All, Some(x), Loaded(x), _ has special form
  | { kind: "PWildcard"; pos: Pos }
  | { kind: "PBind"; name: string; pos: Pos } // single identifier
  | { kind: "PTuple"; items: Pattern[]; pos: Pos }; // (p1, p2, ...) — destructures Tuple values

export type BinOp = "+" | "-" | "*" | "/" | "%" | "==" | "!=" | "<" | ">" | "<=" | ">=" | "&" | "|"; // boolean and/or

// ----- Policies -----

export type PolicyExpr =
  | { kind: "PolLatest" }
  | { kind: "PolLatestKey"; key: Expr }
  | { kind: "PolQueue" }
  | { kind: "PolDebounce"; ms: number }
  | { kind: "PolThrottle"; ms: number }
  | { kind: "PolSkipWhileRunning" }
  /** Without a `key`, two inputs are of one request where they are equal. */
  | { kind: "PolShare"; key?: Expr; freshMs: number; pos: Pos }
  | { kind: "PolOnce" };

/** `emit <effect>(…)`, or `emit <effect>.refetch(…)`. */
export type Emitted = {
  effect: string;
  refetch: boolean;
  args: Expr[];
  effectPos: Pos;
  pos: Pos;
};

/** What `policy` reads off an emit's input to tell its requests apart by, where it has one. */
export const policyKey = (policy: PolicyExpr | undefined): Expr | undefined =>
  policy && "key" in policy ? policy.key : undefined;

export type RetryExpr =
  | { kind: "RetryNone" }
  | { kind: "RetryLinear"; n: number; ms: number }
  | { kind: "RetryExp"; n: number; ms: number; factor: number };

// ----- Tile expressions -----

export type TileExpr =
  | {
      kind: "TileCall";
      name: string;
      args: TileArg[];
      props: TileProp[];
      pos: Pos;
      // Written with neither `(…)` nor `{…}`: a builtin's name written so is the builtin only when no
      // value in scope has the name.
      bare?: true;
    }
  | { kind: "TileFor"; bind: string; bindPos: Pos; iter: Expr; body: TileExpr; pos: Pos }
  | { kind: "TileWhen"; cond: Expr; body: TileExpr; pos: Pos }
  | { kind: "TileIf"; cond: Expr; consequent: TileExpr; alternate: TileExpr; pos: Pos }
  | { kind: "TileNothing"; pos: Pos }
  | ({ kind: "TileMatch"; scrutinee: Expr; arms: TileMatchArm[]; pos: Pos } & EndsOuterArm);

export type TileMatchArm = {
  pattern: Pattern;
  body: TileExpr;
};

export type TileArg =
  | { kind: "TileArg"; name: string; namePos: Pos; value: Expr | TileExpr }
  | { kind: "TileArg"; name?: never; namePos?: never; value: Expr | TileExpr };

export type TileProp = {
  kind: "TileProp";
  name: string;
  pos: Pos;
  value: Expr;
};
