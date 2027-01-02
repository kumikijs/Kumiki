import {
  type AppDef,
  type EffectDef,
  type Expr,
  type FnDef,
  type FragmentShape,
  type Pos,
  type ReducerDef,
  type Refinement,
  type SlotDef,
  type TileDef,
  type TileExpr,
  type TileProp,
  type TypeDef,
  type TypeExpr,
  type WrittenProp,
  writtenProp,
} from "../ast.ts";
import { callsBuiltin } from "../builtin-calls.ts";
import type { PlaysWithoutKey } from "../loop-places.ts";
import type { Asked } from "./confirm-answers.ts";
import type { UiEvent } from "./event-payload.ts";
import { type NestedScopes, nestedScopes } from "./nested-scopes.ts";
import type { OpenMatch } from "./patterns.ts";
import type { ReducerCallers } from "./payload-binds.ts";
import type { ShownTheme } from "./theme.ts";
import type { TileKinds, WrittenTexts } from "./tile-collect.ts";
import type { TileElements } from "./tile-elements.ts";

export type Severity = "error" | "warning";

export type KumikiError = {
  code: string;
  kind: string;
  message: string;
  pos: Pos;
  severity?: Severity;
  /**
   * E0103, E0104, E0105, E0108, E0117, E0211, E0302 and E0801: what the name that names nothing may have been meant as,
   * where that is near enough to say; `kumiki fix` writes it in place of the name when it is one.
   */
  didYouMean?: readonly string[];
  /** Where that name is written, when it is not at `pos`. */
  namePos?: Pos;
  /**
   * E0208, E0209 and W0219: the match that took the arm from one around it. `kumiki fix` closes it
   * off before the arm, in braces or in parentheses, unless it is one of tiles, which nothing does.
   */
  openMatch?: { readonly pos: Pos; readonly form: "statement" | "value" | "tile" };
  /** W0239 only: how many tokens the body that takes the statement has before it. */
  bodyTokens?: number;
  unrendered?: "positional" | "text-prop" | "text-shadowed" | "positional-bound" | "text-bound";
  /**
   * E0103 only: the kind of nested scope that declared the name and ended before this read;
   * `kumiki fix` reads it to skip the rename.
   */
  endedScope?: NestedScopeKind;
  /**
   * E0103 only: the kind of nested scope that declares the name and begins after this read;
   * `kumiki fix` reads it to skip the rename.
   */
  laterScope?: NestedScopeKind;
  /**
   * E0103 only: the names a binder supplies where the undefined one is written, when there are any;
   * `kumiki fix` weighs them with the slots, as either may be the one meant.
   */
  namesInScope?: readonly string[];
  /** E0218 only: the member whose append alone makes the target a List; `kumiki fix` reads it. */
  accessor?: "keys" | "to-list";
  /**
   * E0116 `undef-variant` only: the type declared where the tag is written, which is no union and
   * so takes no tag; `kumiki fix` reads it to skip the rename.
   */
  untaggedType?: string;
  /**
   * The code of the diagnostic that says what is wrong here already: of an E0801, the one that
   * calls the name its chain starts at undefined, and of an E0301, the one that calls the
   * capability unknown. `check` leaves it out unless it is asked for `followOns`.
   */
  followsFrom?: string;
  /**
   * E0714 only: the section to rename the key to. Absent where the key is not one section
   * misspelled or cut short, and where the clause with that section would be refused: another key
   * is it or nearest to it, or one of the two is `panic`; `kumiki fix` reads it.
   */
  nearestSection?: string;
  /**
   * W0232 only: the pattern of each value no arm matches, as an arm would be written for it. Absent
   * where there are more than the message names; `kumiki fix` reads it.
   */
  missingArms?: readonly string[];
  /**
   * W0236 only: the decoder that reads the answer as `out=` declares it, for the request written at
   * `pos`. Absent where the request is computed, or no decoder written there reads the type;
   * `kumiki fix` reads it.
   */
  decoder?: string;
  /**
   * E0119 only: a link prefetches the reducer too, and the `route` slot is not the route that hands
   * it; `kumiki fix` reads it to propose no rewrite.
   */
  prefetched?: true;
};

/** What a read of a name no call of the reducer can be relied on to fill is told. */
export type UnfilledBind = Pick<KumikiError, "message" | "prefetched">;

export function severityOf(d: Pick<KumikiError, "severity">): Severity {
  return d.severity ?? "error";
}

/** Whether `diagnostics` holds an error at or after index `from`; a warning refuses nothing. */
export function hasError(diagnostics: readonly KumikiError[], from = 0): boolean {
  return diagnostics.slice(from).some((d) => severityOf(d) === "error");
}

/**
 * Every field a JSON diagnostic passes on is a string, a number, a boolean or a list of strings: a
 * field that is none of them, such as a node of the AST, would reach a tool's JSON as it is, or break `JSON.stringify`.
 */
type JsonFields<T extends { [K in keyof T]: string | number | boolean | readonly string[] }> = T;

/**
 * A diagnostic as a tool that answers in JSON gives it: `pos` as `line` and `col`, `severity`
 * always set and always last, and every other field kept, so a client tells which repair applies
 * from the field `kumiki fix` reads rather than from the message's wording.
 */
export type JsonDiagnostic = JsonFields<
  Omit<KumikiError, "pos" | "namePos" | "openMatch" | "bodyTokens" | "severity">
> & {
  /** The file, from the program's directory, when the program is several; `line` is then its line. */
  file?: string;
  line: number;
  col: number;
  severity: Severity;
};

export function toJsonDiagnostic(e: KumikiError): JsonDiagnostic {
  const { pos, namePos: _, openMatch: __, bodyTokens: ___, severity = "error", ...fields } = e;
  const { file, line } = pos;
  return {
    ...fields,
    ...(file === undefined ? { line } : { file: file.path, line: file.line }),
    col: pos.col,
    severity,
  };
}

/** The nested statement bodies of a reducer, each a scope of its own. */
export type StatementScope = "if" | "for" | "match" | "block";

/**
 * A reducer's nested statement bodies, and the expressions that bind a name for their own body:
 * `let … in`, a tile's `for`, an arm of a `match` expression.
 */
export type NestedScopeKind = StatementScope | "let-in" | "for-expr" | "match-expr";

/**
 * The scope a name ended with. `sibling` is set while a later branch or arm of its statement or
 * `match` expression is checked; a `let … in` and a tile's `for` have one body, and so no sibling.
 */
export type EndedScope =
  | { kind: StatementScope | "match-expr"; sibling: boolean }
  | { kind: "let-in" | "for-expr" };

/** Which props of the tile that fired an event some reducer reads; `whole` when one reads the element itself. */
export type ElReads = { readonly names: ReadonlySet<string>; readonly whole: boolean };

export type SymbolTable = {
  types: Map<string, TypeDef>;
  slots: Map<string, SlotDef>;
  reducers: Map<string, ReducerDef>;
  tiles: ReadonlyMap<string, TileDef>;
  fns: Map<string, FnDef>;
  effects: Map<string, EffectDef>;
  /** Names declared by `timer(d, name=N)` triggers — the `stop-timer` namespace. */
  timerNames: Set<string>;
  prefetchTargets: Set<string>;
  /** What calls each reducer beside its trigger and a link's prefetch. */
  reducerCallers: ReducerCallers;
  /** What each `confirm` the program emits hands the reducers it names, by the reducer. */
  asked: Map<string, Asked[]>;
  /** The effects that read what is stored by a type, a `Decoder.Json(T)`. */
  typedReads: Set<string>;
  /** Each `.get` and `.get-err` that reads what an `Option` or a `Result` holds, and which it is of. */
  unwraps: Map<Expr, "Option" | "Result">;
  /** Names declared by `motion N = {…}` — the `motion` prop namespace. */
  motions: Set<string>;
  /** Names declared by `theme N = {…}` — the `app.theme` namespace. */
  themes: Set<string>;
  /** The themes the program may render with. */
  shownThemes: readonly ShownTheme[];
  /** The keys a prop that follows the width of the window is read at, `base` first. */
  widths: ReadonlySet<string>;
  iconDomain: Set<string>;
  elementIds: ReadonlySet<string>;
  /** What each `for` of the program names. */
  labelTargets: WrittenTexts;
  /** The props call sites merge onto each builtin call at a tile's root. */
  propsFromCallSites: ReadonlyMap<TileExpr, ReadonlySet<string>>;
  tabStops: ReadonlySet<TileExpr>;
  /** The props the program's reducers read off `$el` or `$event`. */
  elReads: ElReads;
  /** The builtin kinds each tile renders, along the edges each check follows. */
  tileKinds: TileKinds;
  /** What the program may name as a capability. */
  capabilities: ReadonlySet<string>;
  /** The matches whose arms are being checked, or were, by where each starts. */
  matches: WeakMap<Pos, OpenMatch>;
  /** The elements an event reaches, and what each is written with. */
  elements: TileElements;
  /** The scope each call in a tile's body reads its props in, once that tile is checked. */
  callScopes: WeakMap<TileExpr, Ctx>;
  playsWithoutKey: PlaysWithoutKey;
  // The program's own tags come first, so a did-you-mean tie goes to one of them.
  constructorTags: ReadonlySet<string>;
  /** The name of every definition the program declares, a tag close to which is no likelier meant. */
  definedNames: ReadonlySet<string>;
  qualifiers: ReadonlySet<string>;
  // `checkExpr` reports a variant whose tag no union declares (E0116), or whose payload count no
  // union declaring its tag gives (E0213), wherever it is written. A declared type that judged the
  // variant reports it naming that type, so those reports are dropped for it: one mistake, one
  // diagnostic.
  judgedVariants: WeakSet<Expr>;
  // A variant whose tag no union declares, written where a type that is no union is declared, and
  // that type: its undefined-variant report carries it.
  tagsInUntaggedTypes: WeakMap<Expr, string>;
  // The arguments of a call to an undefined function, which the call may have meant as types, as
  // `Decoder.Json(Pt)` does: the E0213 of a variant among them is dropped.
  undefinedCallArgs: WeakSet<Expr>;
  variantReports: Map<KumikiError, Expr>;
  /**
   * The refinements over a type parameter an application has put over `Int` whose number arguments
   * have been judged as `Int`s, so that a literal in one is reported once however often its generic
   * is applied.
   */
  appliedIntArgs: WeakSet<Refinement>;
  /** The result of each `fn` declared without `->`, read off its body once per check. */
  fnResults: Map<string, TypeExpr | null>;
  /** The type of the place each `fold` from a `{}` lands in, which its accumulator has. */
  declaredFolds: Map<Expr, TypeExpr>;
  /** The `fn`s that can reach themselves through the `fn`s they call: those E0006 reports. */
  fnLoops: ReadonlySet<string>;
  /**
   * Every union that declares each tag, by the tag: the program's own in the order it writes them,
   * then the standard library's (`unionsByTag`).
   */
  unionsByTag: ReadonlyMap<string, readonly TypeExpr[]>;
  /**
   * `met`: each number literal `checkExpr` meets. `judged`: each one a declared type reads, which
   * `checkAgainst` records where it compares a value with that type (the literal, or the one its
   * signs negate) and where the type is written but resolves to nothing. Once every definition is
   * checked, `checkUndeclaredIntLiterals` holds each literal met and not judged to the safe range.
   */
  numberLiterals: { readonly met: Set<Expr>; readonly judged: Set<Expr> };
  app?: AppDef;
  // The same for a Map literal keyed by a Decoder: a declared type that judged the literal is
  // refused itself or reports the key's mismatch, so the literal's own E0204 is dropped.
  judgedMapLiterals: WeakSet<Expr>;
  decoderKeyedLiterals: Map<KumikiError, Expr>;
  // The same for a value of several parts whose types are joined: a declared type that judged each
  // part leaves nothing to join, so what a part is told of the others is dropped.
  judgedJoins: WeakSet<Expr>;
  joinReports: Map<KumikiError, Expr>;
  /** Each value of several parts that is told its parts share no type, and so has none itself. */
  apart: WeakSet<Expr>;
  /** Each value of several parts that `readApart` in expr.ts was called on, before it is checked. */
  readApart: WeakSet<Expr>;
};

export type LocalBinder = "input" | "for";

export type Ctx = {
  kind: "slot-init" | "tile" | "reducer" | "fn" | "app-init" | "request" | "test";
  localBinds: Set<string>;
  capsAvailable?: Set<string>; // for reducer context
  localTypes: Map<string, TypeExpr>;
  /**
   * What bound each local a tile reads: its input, or a `for`. Any other local has no entry, and
   * outside a tile it stays empty. E0229 reads it to say what a bind target's root is.
   */
  localBinders: Map<string, LocalBinder>;
  /** The locals whose value, or the list a `for` reads them from, is itself reported. */
  reportedBinds?: ReadonlySet<string>;
  runReducerScope?: boolean;
  wildcardsReportedElsewhere?: boolean;
  /** What a `ui.*` trigger hands the reducer as `$el` and `$event`, where that is known. */
  uiEvent?: UiEvent;
  /** Where a tile's own body is checked: each call in it is noted with the scope its props are read in. */
  callScopes?: WeakMap<TileExpr, Ctx>;
  /** The payload names no call of the reducer can be relied on to fill. */
  unfilledBinds?: ReadonlyMap<string, UnfilledBind>;
  routeReadsSeen?: { name: string; pos: Pos }[];
  fragmentFnCallsSeen?: { name: string; pos: Pos }[];
  undeclaredInputReads?: Pos[];
  /**
   * Names the ended scopes declared and the enclosing scope does not bind. Every inner scope shares
   * this one map (`innerScope` spreads it), so a read in a sibling or an enclosing scope sees what
   * an inner one ended.
   */
  endedScopes: Map<string, EndedScope>;
  /** Built before the check: a read can come before the scope that declares its name. */
  nestedScopes: NestedScopes;
  /**
   * The expressions checked in this scope are separate entries, fields or sections, so no
   * `let … in` can be written around reads in two of them.
   */
  rootsShareNoExpression?: true;
  /** The trigger of the reducer this is the body of, with a name for each value it hands over. */
  namingTrigger?: string;
  /** The effect whose own expressions are checked, when it declares `in=Unit` and so binds no `$1`. */
  noInputEffect?: string;
  /** The fragment this scope is the body of, when it is handed one value and binds no `$2`. */
  oneValueFragment?: { method: string; hides: boolean; shape: FragmentShape };
  /** A tile-test's expected tree, whose lowering reads no `{…}` block. */
  expectedTree?: boolean;
  /** A reducer-test's `expect`, where a `<slots.X>` stands for slot X's value and so has its type. */
  reducerExpect?: true;
  /**
   * Whether a wildcard of that `expect` stands where the test compares no whole value, so it is
   * E0109 and has no type. Asked as the wildcard is typed, once any Set literal around it is known
   * to be one.
   */
  misplacedWildcard?: (w: Expr & { kind: "Wildcard" }) => boolean;
};

/** The `{…}` block a call's props are read from: none in an expected tree, as its lowering reads. */
export function propBlock(t: TileExpr & { kind: "TileCall" }, ctx: Ctx): readonly TileProp[] {
  return ctx.expectedTree ? [] : t.props;
}

/** The prop `name` of `t`, read as the lowering reads it in this context. */
export function propOf(
  t: TileExpr & { kind: "TileCall" },
  name: string,
  ctx: Ctx,
): WrittenProp | undefined {
  return writtenProp(t, name, propBlock(t, ctx));
}

export function bindLocal(
  ctx: Ctx,
  name: string,
  type: TypeExpr | null,
  binder?: LocalBinder,
  reported = false,
): void {
  ctx.localBinds.add(name);
  if (type) ctx.localTypes.set(name, type);
  else ctx.localTypes.delete(name);
  if (binder) ctx.localBinders.set(name, binder);
  else ctx.localBinders.delete(name);
  if (reported === (ctx.reportedBinds?.has(name) ?? false)) return;
  const others = [...(ctx.reportedBinds ?? [])].filter((held) => held !== name);
  ctx.reportedBinds = new Set(reported ? [...others, name] : others);
}

/** `ctx`'s bindings a program spells itself, as an E0103 carries them; `$1` and its like are not. */
export function boundNames(ctx: Ctx): Pick<KumikiError, "namesInScope"> {
  const names = [...ctx.localBinds].filter((name) => !name.startsWith("$"));
  return names.length === 0 ? {} : { namesInScope: names };
}

/** A copy of `ctx` whose bindings can be extended without touching the parent. */
export function innerScope<C extends Ctx>(ctx: C): C {
  return {
    ...ctx,
    localBinds: new Set(ctx.localBinds),
    localTypes: new Map(ctx.localTypes),
    localBinders: new Map(ctx.localBinders),
  };
}

/**
 * End `inner`, an expression's scope of the kind `kind` opened in `ctx`: its names end with it. A
 * statement body around it does not take them over as it does a nested statement's, because a read
 * moved into that body would still be after the expression.
 */
export function endScope(kind: "let-in" | "for-expr", inner: Ctx, ctx: Ctx): void {
  for (const name of inner.localBinds) {
    if (!ctx.localBinds.has(name)) ctx.endedScopes.set(name, { kind });
  }
}

/**
 * Check the arms of a `match` expression in order, each by `checkArm` in a scope of its own opened
 * in `ctx`. A name an arm binds ends with the arm, so a read in a later arm is in a sibling of the
 * arm that bound it, and a read after the expression is after every arm.
 */
export function checkArms<A>(
  arms: readonly A[],
  ctx: Ctx,
  checkArm: (arm: A, inner: Ctx) => void,
): void {
  const ended = new Set<string>();
  for (const arm of arms) {
    const inner = innerScope(ctx);
    checkArm(arm, inner);
    for (const name of inner.localBinds) {
      if (ctx.localBinds.has(name)) continue;
      ctx.endedScopes.set(name, { kind: "match-expr", sibling: true });
      ended.add(name);
    }
  }
  for (const name of ended) ctx.endedScopes.set(name, { kind: "match-expr", sibling: false });
}

/** `exprs` are the expressions checked in this scope, whose nested scopes it knows. */
export function pureScope(
  kind: "slot-init" | "request",
  binds: readonly { name: string; type: TypeExpr }[],
  ...exprs: (Expr | undefined)[]
): Ctx {
  const ctx: Ctx = {
    kind,
    localBinds: new Set(),
    endedScopes: new Map(),
    nestedScopes: nestedScopes(...exprs),
    localTypes: new Map(),
    localBinders: new Map(),
  };
  for (const b of binds) bindLocal(ctx, b.name, b.type);
  return ctx;
}

export function wildcardText(e: Expr & { kind: "Wildcard" }): string {
  return e.wild === "any-id" ? "<any-id>" : `<slots.${e.slot}>`;
}

export function isBuiltinCall(callee: string, sym: SymbolTable): boolean {
  return callsBuiltin(callee, (name) => sym.fns.has(name));
}
