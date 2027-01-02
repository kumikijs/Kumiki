import {
  type Expr,
  isTileExpr,
  type Pattern,
  type Pos,
  type Program,
  type TileDef,
  type TileExpr,
  writtenProp,
} from "../ast.ts";
import { bindTarget, targetAsWritten } from "../bind-target.ts";
import { BUILTIN_TILES, tileNamedAt } from "../builtins.ts";
import { dependenciesFirst } from "../def-graph.ts";
import { fnScope } from "../fn-scope.ts";
import { type DefIndex, referencesIn } from "../references.ts";
import { fragmentArgument } from "../stdlib-members.ts";
import { HANDLER_NAMES } from "../ui-lifts.ts";
import type { KumikiError, SymbolTable } from "./context.ts";
import { isBuiltinCall } from "./context.ts";
import { childExprs, walkStatements } from "./expr-walk.ts";
import { patternBinds } from "./nested-scopes.ts";
import { expressionKey, freeNames, POSITIONALS, substitute } from "./substitute.ts";
import { visitCalls } from "./tile-collect.ts";

/** What a value is for its `.get` (`full`: a `Some` or an `Ok`) or its `.get-err` to have an answer. */
type Side = "full" | "err";
type Fact = { readonly side: Side; readonly of: Expr };
/** A condition on the input of a tile, which says something once what the tile is handed is known. */
type Held = { readonly side: "true" | "false"; readonly of: Expr };

/** A `.get` or a `.get-err`, as it is written. */
type Read = {
  readonly in: string;
  readonly of: "Option" | "Result";
  readonly side: Side;
  readonly receiver: string;
  readonly member: string;
  /** Whether it is a step of a `bind=`, where no default can stand. */
  readonly place: boolean;
  readonly pos: Pos;
};

/**
 * A read that panics unless `value`, in the names of where it is drawn from, is on the read's side.
 * `value` is null once a name it reads is out of scope: no check further out can be of it.
 */
type Need = { readonly read: Read; readonly value: Expr | null; readonly shown: string };

type Scope = {
  /** What the checks around a place say of the values there, by side and {@link expressionKey}. */
  readonly facts: ReadonlyMap<string, Fact | Held>;
  /** What each name a `let` gives stands for, or null where that cannot be written here. */
  readonly names: ReadonlyMap<string, Expr | null>;
};

/** What is known at a `route-outlet()`, in the names of a tile that is drawn around it. */
type Outlet = Scope["facts"];

const NOTHING_KNOWN: Scope = { facts: new Map(), names: new Map() };

const TAGS: Readonly<Record<Side, ReadonlySet<string>>> = {
  full: new Set(["Some", "Ok"]),
  err: new Set(["Err"]),
};
const EMPTY_TAGS: ReadonlySet<string> = new Set(["None", "Err"]);

/** The members of a `List` that answer some of its elements and no other. */
const SAME_ELEMENTS: ReadonlySet<string> = new Set([
  "sort",
  "sort-by",
  "reverse",
  "slice",
  "unique",
  "tail",
]);

/** How many outlets of a tile are told apart, where each is under a check of its own. */
const MAX_OUTLETS = 64;

/** How many `fn`s deep a check is read for what it says. */
const MAX_INLINED = 4;

/**
 * W0238 for each `.get` a tile draws, itself or in a `fn` it calls, with nothing between the page
 * and it that checks the value. A tile under an `error-boundary` says what its panic shows.
 */
export function unguardedReads(program: Program, sym: SymbolTable, index: DefIndex): KumikiError[] {
  const presence = new Presence(sym);
  const callees = namedBy(program, index, "FnDef", "fn");
  for (const fn of dependenciesFirst(callees.keys(), (name) => callees.get(name) ?? [])) {
    presence.ofFn(fn);
  }
  const drawn = namedBy(program, index, "TileDef", "tile");
  const tiles = dependenciesFirst(drawn.keys(), (name) => drawn.get(name) ?? []);
  const routed = program.defs.some((def) => def.kind === "TileDef" && def.subRoutes);
  for (const tile of tiles) {
    if (routed) presence.outletsOf(tile);
    presence.ofTile(tile);
  }
  // A page is what a route shows, or what no tile draws.
  const inside = new Set([...drawn.values()].flatMap((names) => [...names]));
  const pages = new Set([
    ...(sym.app?.routes ?? []).map((r) => r.tile),
    ...[...drawn.keys()].filter((name) => !inside.has(name)),
  ]);
  const found = new Map<string, { need: Need; page: string }>();
  for (const page of pages) {
    for (const need of presence.ofTile(page)) {
      if (need.value !== null && staysOn(need.read.side, need.value, program)) continue;
      const { read } = need;
      const key = `${read.in} ${read.receiver} ${read.side}`;
      const known = found.get(key);
      if (known === undefined || isBefore(read.pos, known.need.read.pos)) {
        found.set(key, { need, page });
      }
    }
  }
  return [...found.values()].map(({ need, page }) => report(need, page));
}

const isBefore = (a: Pos, b: Pos): boolean =>
  a.line < b.line || (a.line === b.line && a.col < b.col);

function report({ read, shown }: Need, page: string): KumikiError {
  const { receiver, member, side, of, place } = read;
  const empty = side === "err" ? "Ok" : of === "Option" ? "None" : "Err";
  const check = side === "err" ? "is-err" : of === "Option" ? "is-some" : "is-ok";
  const around = `a check of ${receiver}.${check} around it`;
  const ways =
    place || side === "err"
      ? `a match on ${receiver} or ${around}`
      : `a match on ${receiver}, ${around}, or ${receiver}.get-or(…) in its place`;
  return {
    code: "W0238",
    kind: "unguarded-get",
    severity: "warning",
    message: `Drawing "${page}" panics while ${shown} is ${empty}: "${receiver}.${member}" needs ${ways}`,
    pos: read.pos,
  };
}

/** The names each tile, or each `fn`, gives of its own layer, but for its own. */
function namedBy(
  program: Program,
  index: DefIndex,
  kind: "TileDef" | "FnDef",
  layer: "tile" | "fn",
): ReadonlyMap<string, ReadonlySet<string>> {
  return new Map(
    program.defs.flatMap((def) =>
      def.kind === kind
        ? [
            [
              def.name,
              new Set(
                referencesIn(def, index).flatMap((r) =>
                  r.layer === layer && r.name !== def.name ? [r.name] : [],
                ),
              ),
            ],
          ]
        : [],
    ),
  );
}

class Presence {
  private readonly sym: SymbolTable;
  private readonly tiles = new Map<string, readonly Need[]>();
  private readonly fns = new Map<string, readonly Need[]>();
  private readonly outlets = new Map<string, readonly Outlet[]>();
  private inlined = 0;

  constructor(sym: SymbolTable) {
    this.sym = sym;
  }

  /** What drawing the tile asks of the values of the program, and of its input, as `$1`. */
  ofTile(name: string): readonly Need[] {
    return this.once(this.tiles, name, () => {
      const def = this.sym.tiles.get(name);
      if (def === undefined) return [];
      if (def.errorBoundary === undefined) return new TileReads(this, def).all();
      // The fallback stands in the tile's place, and what it is handed is not the program's to check.
      return outOfScope(this.ofTile(def.errorBoundary), ["$1"]);
    });
  }

  /**
   * The outlets that drawing the tile reaches, where a child is put in once its boundary is done, so
   * that the boundary does not take the child's panic.
   */
  outletsOf(name: string): readonly Outlet[] {
    const found = this.outlets.get(name);
    if (found !== undefined) return found;
    this.outlets.set(name, []);
    const def = this.sym.tiles.get(name);
    const outlets = def === undefined ? [] : new OutletReads(this, def).outlets(def.body);
    this.outlets.set(name, outlets);
    return outlets;
  }

  /** What a call of the `fn` asks of its arguments, by the names of its parameters. */
  ofFn(name: string): readonly Need[] {
    return this.once(this.fns, name, () => {
      const def = this.sym.fns.get(name);
      if (def === undefined) return [];
      const names = new Map<string, Expr>();
      for (const bind of fnScope(def)) {
        if (bind.name !== bind.param) {
          names.set(bind.name, { kind: "Ref", name: bind.param, pos: def.pos });
        }
      }
      return new Reads(this, name).expr(def.body, { ...NOTHING_KNOWN, names });
    });
  }

  /** One that reaches itself asks nothing more of itself than it asks of any caller. */
  private once(
    known: Map<string, readonly Need[]>,
    name: string,
    find: () => readonly Need[],
  ): readonly Need[] {
    const found = known.get(name);
    if (found !== undefined) return found;
    known.set(name, []);
    const needs = distinct(find());
    known.set(name, needs);
    return needs;
  }

  unwraps(e: Expr): "Option" | "Result" | undefined {
    return this.sym.unwraps.get(e);
  }

  tile(name: string): TileDef | undefined {
    return this.sym.tiles.get(name);
  }

  calledFn(name: string): boolean {
    return this.sym.fns.has(name) && !isBuiltinCall(name, this.sym);
  }

  /** The body of the `fn` called, with what the call hands it in place of its parameters. */
  private bodyCalled(name: string, args: readonly Expr[]): Expr | null {
    const def = this.sym.fns.get(name);
    if (def === undefined || !this.calledFn(name) || this.sym.fnLoops.has(name)) return null;
    return substitute(def.body, argumentsOf(def, args));
  }

  /** What `answer` finds in the body of the `fn` called, unless it is too many `fn`s away. */
  private inBodyCalled(
    name: string,
    args: readonly Expr[],
    answer: (body: Expr) => readonly Fact[],
  ): readonly Fact[] {
    if (this.inlined >= MAX_INLINED) return [];
    const body = this.bodyCalled(name, args);
    if (body === null) return [];
    this.inlined++;
    try {
      return answer(body);
    } finally {
      this.inlined--;
    }
  }

  argumentsTo(name: string, args: readonly Expr[]): ReadonlyMap<string, Expr | null> {
    const def = this.sym.fns.get(name);
    return def === undefined ? new Map() : argumentsOf(def, args);
  }

  /** What holds of the values `cond` reads where it is `truth`. */
  facts(cond: Expr, truth: boolean): readonly Fact[] {
    switch (cond.kind) {
      case "UnaryOp":
        return cond.op === "!" ? this.facts(cond.rhs, !truth) : [];
      case "BinOp":
        if (cond.op === (truth ? "&" : "|")) {
          return [...this.facts(cond.lhs, truth), ...this.facts(cond.rhs, truth)];
        }
        return comparisonFacts(cond, truth);
      case "FieldAccess":
        return memberFacts(cond.base, cond.field, [], truth, cond.pos);
      case "MethodCall":
        return memberFacts(cond.receiver, cond.method, cond.args, truth, cond.pos);
      case "LetIn": {
        const body = substitute(cond.body, new Map([[cond.name, cond.value]]));
        return body === null ? [] : this.facts(body, truth);
      }
      case "Call":
        return this.inBodyCalled(cond.callee, cond.args, (body) => this.facts(body, truth));
      default:
        return [];
    }
  }

  /** What holds of each element of `list`, which is read by the names of `as`. */
  elementFacts(list: Expr, as: ReadonlyMap<string, Expr | null>): readonly Fact[] {
    if (list.kind === "Call") {
      return this.inBodyCalled(list.callee, list.args, (body) => this.elementFacts(body, as));
    }
    if (list.kind !== "FieldAccess" && list.kind !== "MethodCall") return [];
    const [receiver, member, args]: [Expr, string, readonly Expr[]] =
      list.kind === "FieldAccess"
        ? [list.base, list.field, []]
        : [list.receiver, list.method, list.args];
    const element = as.get("$1") ?? null;
    if (SAME_ELEMENTS.has(member)) return this.elementFacts(receiver, as);
    if (member === "values") {
      return this.elementFacts(
        receiver,
        new Map([
          ["$1", null],
          ["$2", element],
        ]),
      );
    }
    if (member === "keys") {
      const entries = this.elementFacts(
        receiver,
        new Map([
          ["$1", element],
          ["$2", null],
        ]),
      );
      return element === null
        ? entries
        : [...entries, { side: "full", of: lookup(receiver, element, list.pos) }];
    }
    const [predicate] = args;
    if (member !== "filter" || predicate === undefined) return [];
    const kept = this.fragment(predicate, (body) => this.facts(body, true)).flatMap(
      ({ side, of }) => {
        const said = substitute(of, as);
        return said === null ? [] : [{ side, of: said }];
      },
    );
    return [...kept, ...this.elementFacts(receiver, as)];
  }

  /** What `answer` finds in a fragment, which may be the name of the `fn` that is called for it. */
  private fragment(e: Expr, answer: (body: Expr) => readonly Fact[]): readonly Fact[] {
    if (e.kind !== "Ref" || !this.calledFn(e.name)) return answer(e);
    return this.inBodyCalled(e.name, positionalsAt(e.pos), answer);
  }
}

const positionalsAt = (pos: Pos): readonly Expr[] =>
  POSITIONALS.map((name) => ({ kind: "Ref", name, pos }));

const lookup = (map: Expr, key: Expr, pos: Pos): Expr => ({
  kind: "MethodCall",
  receiver: map,
  method: "get",
  args: [key],
  pos,
});

function argumentsOf(
  def: Parameters<typeof fnScope>[0],
  args: readonly Expr[],
): ReadonlyMap<string, Expr | null> {
  const handed = new Map(def.params.map((p, i) => [p.name, args[i] ?? null]));
  return new Map(fnScope(def).map((bind) => [bind.name, handed.get(bind.param) ?? null]));
}

function memberFacts(
  receiver: Expr,
  member: string,
  args: readonly Expr[],
  truth: boolean,
  pos: Pos,
): readonly Fact[] {
  const full: readonly Fact[] = [{ side: "full", of: receiver }];
  const err: readonly Fact[] = [{ side: "err", of: receiver }];
  const [arg] = args;
  switch (member) {
    case "is-some":
      return truth ? full : [];
    case "is-none":
      return truth ? [] : full;
    case "is-ok":
      return truth ? full : err;
    case "is-err":
      return truth ? err : full;
    case "is-empty":
      return truth ? [] : endsOf(receiver, pos);
    case "has":
      return truth && arg ? [{ side: "full", of: lookup(receiver, arg, pos) }] : [];
    // The default is the other answer, so this one is of what the value holds.
    case "get-or":
      return arg?.kind === "Bool" && arg.value !== truth ? full : [];
    default:
      return [];
  }
}

/** A list that is not empty has a first element and a last one. */
const endsOf = (list: Expr, pos: Pos): readonly Fact[] =>
  ["head", "last"].map((field) => ({
    side: "full",
    of: { kind: "FieldAccess", base: list, field, pos },
  }));

const MIRRORED: Readonly<Record<string, string>> = { "<": ">", ">": "<", "<=": ">=", ">=": "<=" };

function comparisonFacts(
  { op, lhs, rhs, pos }: Expr & { kind: "BinOp" },
  truth: boolean,
): readonly Fact[] {
  const equal = (op === "==" && truth) || (op === "!=" && !truth);
  const unequal = (op === "!=" && truth) || (op === "==" && !truth);
  const read = (value: Expr, op: string, other: Expr): readonly Fact[] => {
    if (other.kind === "Variant") {
      if (equal && TAGS.full.has(other.name)) return [{ side: "full", of: value }];
      if (equal && other.name === "Err") return [{ side: "err", of: value }];
      return unequal && other.name === "None" ? [{ side: "full", of: value }] : [];
    }
    const list = lengthRead(value);
    if (list === null || other.kind !== "Num") return [];
    const least = leastOf(op, other.value, truth);
    return least >= 1 ? endsOf(list, pos) : [];
  };
  return [...read(lhs, op, rhs), ...read(rhs, MIRRORED[op] ?? op, lhs)];
}

function lengthRead(e: Expr): Expr | null {
  if (e.kind === "FieldAccess") return e.field === "length" ? e.base : null;
  return e.kind === "MethodCall" && e.method === "length" ? e.receiver : null;
}

/** The least length for which `length op n` is `truth`. */
function leastOf(op: string, n: number, truth: boolean): number {
  switch (op) {
    case ">":
      return truth ? n + 1 : 0;
    case ">=":
      return truth ? n : 0;
    case "<":
      return truth ? 0 : n;
    case "<=":
      return truth ? 0 : n + 1;
    case "==":
      return truth ? n : n === 0 ? 1 : 0;
    case "!=":
      return truth ? (n === 0 ? 1 : 0) : n;
    default:
      return 0;
  }
}

/** The reads of one definition, each judged in the scope it stands in. */
class Reads {
  protected readonly presence: Presence;
  private readonly def: string;
  protected readonly places = new Set<Expr>();

  constructor(presence: Presence, def: string) {
    this.presence = presence;
    this.def = def;
  }

  expr(e: Expr, scope: Scope): readonly Need[] {
    switch (e.kind) {
      case "BinOp":
        return [
          ...this.expr(e.lhs, scope),
          ...this.expr(
            e.rhs,
            e.op === "&" || e.op === "|" ? this.where(scope, e.lhs, e.op === "&") : scope,
          ),
        ];
      case "IfExpr":
        return [
          ...this.expr(e.cond, scope),
          ...this.expr(e.consequent, this.where(scope, e.cond, true)),
          ...this.expr(e.alternate, this.where(scope, e.cond, false)),
        ];
      case "MatchExpr":
        return [
          ...this.expr(e.scrutinee, scope),
          ...this.arms(e.scrutinee, e.arms, scope, (body, inner) => this.expr(body, inner)),
        ];
      case "LetIn":
        return [...this.expr(e.value, scope), ...this.expr(e.body, named(scope, e.name, e.value))];
      case "FieldAccess":
        return [...this.expr(e.base, scope), ...this.unwrap(e, e.base, e.field, scope)];
      case "MethodCall":
        return [
          ...this.expr(e.receiver, scope),
          ...this.methodArgs(e, scope),
          ...this.unwrap(e, e.receiver, e.method, scope),
        ];
      case "Call":
        return [
          ...e.args.flatMap((a) => this.expr(a, scope)),
          ...(this.presence.calledFn(e.callee) ? this.called(e.callee, e.args, scope) : []),
        ];
      default:
        return childExprs(e).flatMap((child) => this.expr(child, scope));
    }
  }

  private unwrap(e: Expr, receiver: Expr, member: string, scope: Scope): readonly Need[] {
    const of = this.presence.unwraps(e);
    if (of === undefined) return [];
    const read: Read = {
      in: this.def,
      of,
      side: member === "get-err" ? "err" : "full",
      receiver: targetAsWritten(receiver),
      member,
      place: this.places.has(e),
      pos: e.pos,
    };
    return unmet(read, receiver, scope);
  }

  private methodArgs(e: Expr & { kind: "MethodCall" }, scope: Scope): readonly Need[] {
    const fragment = fragmentArgument(e.method)?.index;
    return e.args.flatMap((a, i) => {
      if (i !== fragment) return this.expr(a, scope);
      const inner = this.overElements(scope, e, a.pos);
      const needs =
        a.kind === "Ref" && this.presence.calledFn(a.name)
          ? this.called(a.name, positionalsAt(a.pos), inner)
          : this.expr(a, inner);
      return outOfScope(needs, POSITIONALS);
    });
  }

  /** The scope of a fragment of `call`, which runs for an element its receiver has. */
  private overElements(
    scope: Scope,
    { receiver, method }: Expr & { kind: "MethodCall" },
    pos: Pos,
  ): Scope {
    const list = substitute(receiver, scope.names);
    const inner = hiding(scope, POSITIONALS);
    if (list === null) return inner;
    const [first = null, second = null] = positionalsAt(pos);
    const element =
      method === "fold"
        ? new Map([
            ["$1", second],
            ["$2", null],
          ])
        : new Map([
            ["$1", first],
            ["$2", second],
          ]);
    const readsPositional = POSITIONALS.some((name) => freeNames(list).has(name));
    return knowing(inner, [
      ...this.presence.elementFacts(list, element),
      ...(readsPositional ? [] : [{ side: "full" as const, of: list }]),
    ]);
  }

  /** What a call of a `fn` asks of the values it hands it. */
  private called(name: string, args: readonly Expr[], scope: Scope): readonly Need[] {
    return handed(this.presence.ofFn(name), this.presence.argumentsTo(name, args), scope);
  }

  protected where(scope: Scope, cond: Expr, truth: boolean): Scope {
    const said = substitute(cond, scope.names);
    return said === null ? scope : knowing(scope, this.presence.facts(said, truth));
  }

  protected arms<Body>(
    scrutinee: Expr,
    arms: readonly { readonly pattern: Pattern; readonly body: Body }[],
    scope: Scope,
    visit: (body: Body, scope: Scope) => readonly Need[],
  ): readonly Need[] {
    const taken = new Set<string>();
    return arms.flatMap(({ pattern, body }) => {
      const facts = patternFacts(pattern, scrutinee, taken).flatMap(({ side, of }) => {
        const said = substitute(of, scope.names);
        return said === null ? [] : [{ side, of: said }];
      });
      if (pattern.kind === "PVariant") taken.add(pattern.name);
      const known = knowing(scope, facts);
      if (pattern.kind === "PBind") return visit(body, named(known, pattern.name, scrutinee));
      const binds = patternBinds(pattern).map((b) => b.name);
      return outOfScope(visit(body, hiding(known, binds)), binds);
    });
  }
}

/** What `value` is in the arm of `pattern`, where the arms before it took the variants `taken`. */
function patternFacts(pattern: Pattern, value: Expr, taken: ReadonlySet<string>): readonly Fact[] {
  switch (pattern.kind) {
    case "PVariant":
      if (TAGS.full.has(pattern.name)) return [{ side: "full", of: value }];
      return pattern.name === "Err" ? [{ side: "err", of: value }] : [];
    case "PTuple":
      if (value.kind !== "TupleLit") return [];
      return pattern.items.flatMap((item, i) => {
        const part = value.items[i];
        return part === undefined ? [] : patternFacts(item, part, new Set());
      });
    default:
      if ([...taken].some((tag) => EMPTY_TAGS.has(tag))) return [{ side: "full", of: value }];
      return taken.has("Ok") ? [{ side: "err", of: value }] : [];
  }
}

class TileReads extends Reads {
  private readonly tile: TileDef;

  constructor(presence: Presence, tile: TileDef) {
    super(presence, tile.name);
    this.tile = tile;
  }

  all(): readonly Need[] {
    const { subRoutes = [], body, name } = this.tile;
    const inOutlets =
      subRoutes.length === 0
        ? []
        : this.presence
            .outletsOf(name)
            .flatMap((facts) =>
              subRoutes.flatMap((r) => this.placed(r.tile, undefined, { ...NOTHING_KNOWN, facts })),
            );
    return [...this.drawn(body, NOTHING_KNOWN), ...inOutlets];
  }

  drawn(t: TileExpr, scope: Scope): readonly Need[] {
    switch (t.kind) {
      case "TileNothing":
        return [];
      case "TileWhen":
        return [
          ...this.expr(t.cond, scope),
          ...this.drawn(t.body, this.where(scope, t.cond, true)),
        ];
      case "TileIf":
        return [
          ...this.expr(t.cond, scope),
          ...this.drawn(t.consequent, this.where(scope, t.cond, true)),
          ...this.drawn(t.alternate, this.where(scope, t.cond, false)),
        ];
      case "TileMatch":
        return [
          ...this.expr(t.scrutinee, scope),
          ...this.arms(t.scrutinee, t.arms, scope, (body, inner) => this.drawn(body, inner)),
        ];
      case "TileFor": {
        const list = substitute(t.iter, scope.names);
        const inner = hiding(scope, [t.bind]);
        const element: Expr = { kind: "Ref", name: t.bind, pos: t.bindPos };
        const facts =
          list === null || freeNames(list).has(t.bind)
            ? []
            : this.presence.elementFacts(
                list,
                new Map([
                  ["$1", element],
                  ["$2", null],
                ]),
              );
        return [
          ...this.expr(t.iter, scope),
          ...outOfScope(this.drawn(t.body, knowing(inner, facts)), [t.bind]),
        ];
      }
      case "TileCall":
        return this.call(t, scope);
    }
  }

  protected call(t: TileExpr & { kind: "TileCall" }, scope: Scope): readonly Need[] {
    // What the call hands over is read where the boundary takes its panic too.
    if (!BUILTIN_TILES.has(t.name) && this.presence.tile(t.name)?.errorBoundary !== undefined) {
      return this.placed(t.name, undefined, scope);
    }
    const needs: Need[] = [];
    for (const arg of t.args) {
      const named = tileNamedAt(t.name, arg, (name) => this.presence.tile(name));
      if (isTileExpr(arg.value)) needs.push(...this.drawn(arg.value, scope));
      else if (named) needs.push(...this.call(named.call, scope));
      else needs.push(...this.prop(t.name, arg.name, arg.value, scope));
    }
    for (const p of t.props) needs.push(...this.prop(t.name, p.name, p.value, scope));
    if (!BUILTIN_TILES.has(t.name)) {
      const input = t.args.find((a) => a.name === undefined)?.value;
      needs.push(...this.placed(t.name, input && !isTileExpr(input) ? input : undefined, scope));
    }
    return needs;
  }

  private prop(tile: string, name: string | undefined, value: Expr, scope: Scope): readonly Need[] {
    if (name !== undefined && HANDLER_NAMES.has(name)) return [];
    const places = name === "bind" || (tile === "error" && name === "field");
    if (!places) return this.expr(value, scope);
    const { steps } = bindTarget(value);
    if (name === "bind") {
      for (const step of steps) this.places.add(step);
      return this.expr(value, scope);
    }
    // `error` passes over a place that is not there; only the keys on the way to it are read.
    return steps.flatMap((step) => (step.kind === "Index" ? this.expr(step.index, scope) : []));
  }

  /** What drawing the tile with `input` in `scope` asks. */
  protected placed(name: string, input: Expr | undefined, scope: Scope): readonly Need[] {
    return handed(this.presence.ofTile(name), new Map([["$1", input ?? null]]), scope);
  }
}

/** Where the outlets of a tile are, which draws nothing by itself. */
class OutletReads extends TileReads {
  private readonly found: Outlet[] = [];

  outlets(body: TileExpr): readonly Outlet[] {
    this.drawn(body, NOTHING_KNOWN);
    return leastKnown(this.found);
  }

  override expr(): readonly Need[] {
    return [];
  }

  protected override where(scope: Scope, cond: Expr, truth: boolean): Scope {
    const said = substitute(cond, scope.names);
    return said === null ? scope : knowing(scope, this.holds(said, truth));
  }

  /** `cond` itself where it reads the input, and what it says of the values of the program. */
  private holds(cond: Expr, truth: boolean): readonly (Fact | Held)[] {
    const facts = this.presence.facts(cond, truth);
    if (!freeNames(cond).has("$1")) return facts;
    return [...facts, { side: truth ? "true" : "false", of: cond }];
  }

  protected override call(t: TileExpr & { kind: "TileCall" }, scope: Scope): readonly Need[] {
    if (t.name !== "route-outlet") return super.call(t, scope);
    this.found.push(scope.facts);
    return [];
  }

  protected override placed(name: string, input: Expr | undefined, scope: Scope): readonly Need[] {
    const said = new Map([["$1", input ? substitute(input, scope.names) : null]]);
    for (const outlet of this.presence.outletsOf(name)) {
      const facts = [...outlet.values()].flatMap(({ side, of }) => {
        const value = substitute(of, said);
        if (value === null) return [];
        if (side === "true" || side === "false") return this.holds(value, side === "true");
        return [{ side, of: value }];
      });
      this.found.push(knowing(scope, facts).facts);
    }
    return [];
  }
}

/**
 * `outlets` without each one where all that is known at another is known too: what is asked there is
 * asked at the other. Of more than {@link MAX_OUTLETS}, the ones with the least known are kept.
 */
function leastKnown(outlets: readonly Outlet[]): readonly Outlet[] {
  const kept: Outlet[] = [];
  for (const outlet of [...outlets].sort((a, b) => a.size - b.size)) {
    if (kept.length === MAX_OUTLETS) break;
    if (!kept.some((k) => [...k.keys()].every((fact) => outlet.has(fact)))) kept.push(outlet);
  }
  return kept;
}

/** `needs` in the names of a caller that hands over `values`, without those its checks answer. */
function handed(
  needs: readonly Need[],
  values: ReadonlyMap<string, Expr | null>,
  scope: Scope,
): readonly Need[] {
  return needs.flatMap((need) => {
    if (need.value === null) return [need];
    const value = substitute(need.value, values);
    return value === null ? [] : unmet(need.read, value, scope);
  });
}

/** What `read` still asks of `value`, past what `scope` knows of it. */
function unmet(read: Read, value: Expr, scope: Scope): readonly Need[] {
  const said = substitute(value, scope.names);
  return said === null ? [] : unmetOf(read, said, scope.facts);
}

function unmetOf(read: Read, value: Expr, facts: Scope["facts"]): readonly Need[] {
  const { side } = read;
  if (isKnown(facts, side, value)) return [];
  if (value.kind === "Variant" && TAGS[side].has(value.name)) return [];
  const source = sourceOf(value, side);
  if (source !== null) return unmetOf(read, source, facts);
  if (value.kind === "MethodCall" && value.method === "or" && side === "full") {
    const [other] = value.args;
    const first = unmetOf(read, value.receiver, facts);
    return first.length === 0 || other === undefined ? first : unmetOf(read, other, facts);
  }
  // A value that reads nothing is the same at every draw, which the first one shows.
  if (expressionKey(value) === null || freeNames(value).size === 0) return [];
  return [{ read, value, shown: targetAsWritten(value) }];
}

/** The value that is on `side` exactly where `value`, made of it, is. */
function sourceOf(value: Expr, side: Side): Expr | null {
  if (value.kind === "MethodCall") {
    return value.method === "map" || value.method === "map-err" ? value.receiver : null;
  }
  return value.kind === "FieldAccess" && value.field === "to-option" && side === "full"
    ? value.base
    : null;
}

const factKey = (side: Side | Held["side"], of: Expr): string | null => {
  const key = expressionKey(of);
  return key === null ? null : `${side} ${key}`;
};

function isKnown(facts: Scope["facts"], side: Side, of: Expr): boolean {
  const key = factKey(side, of);
  return key !== null && facts.has(key);
}

function knowing(scope: Scope, said: readonly (Fact | Held)[]): Scope {
  if (said.length === 0) return scope;
  const facts = new Map(scope.facts);
  const add = (fact: Fact | Held): void => {
    const { side, of } = fact;
    const key = factKey(side, of);
    if (key !== null) facts.set(key, fact);
    if (side === "true" || side === "false") return;
    // What is made of an empty value is empty too.
    const madeOf =
      side === "full" &&
      of.kind === "MethodCall" &&
      (of.method === "filter" || of.method === "flat-map")
        ? of.receiver
        : sourceOf(of, side);
    if (madeOf !== null) add({ side, of: madeOf });
  };
  for (const fact of said) add(fact);
  return { ...scope, facts };
}

/** `scope` inside a `let`, whose name is read as the value it stands for. */
function named(scope: Scope, name: string, value: Expr): Scope {
  const said = substitute(value, scope.names);
  const inner = hiding(scope, [name]);
  const own = said === null || freeNames(said).has(name) ? null : said;
  return { ...inner, names: new Map(inner.names).set(name, own) };
}

/** `scope` where `binds` stand for something else, so nothing that is known is of them. */
function hiding(scope: Scope, binds: readonly string[]): Scope {
  if (binds.length === 0) return scope;
  const reads = (e: Expr): boolean => {
    const free = freeNames(e);
    return binds.some((name) => free.has(name));
  };
  return {
    facts: new Map([...scope.facts].filter(([, { of }]) => !reads(of))),
    names: new Map(
      [...scope.names].flatMap(([name, value]) =>
        binds.includes(name) ? [] : [[name, value === null || reads(value) ? null : value]],
      ),
    ),
  };
}

/** `needs` outside what binds `binds`, where a value that reads one can be checked no more. */
function outOfScope(needs: readonly Need[], binds: readonly string[]): readonly Need[] {
  if (binds.length === 0) return needs;
  return needs.map((need) => {
    if (need.value === null) return need;
    const free = freeNames(need.value);
    return binds.some((name) => free.has(name)) ? { ...need, value: null } : need;
  });
}

function distinct(needs: readonly Need[]): readonly Need[] {
  const seen = new Map<string, Need>();
  for (const need of needs) {
    const { read, value, shown } = need;
    const key = `${read.pos.line}:${read.pos.col} ${read.in} ${value === null ? shown : expressionKey(value)}`;
    if (!seen.has(key)) seen.set(key, need);
  }
  return [...seen.values()];
}

/** Whether the value is a place in a slot that is never written anything but one on `side`. */
function staysOn(side: Side, value: Expr, program: Program): boolean {
  const steps: string[] = [];
  let root = value;
  while (root.kind === "FieldAccess") {
    steps.unshift(root.field);
    root = root.base;
  }
  if (root.kind !== "Ref") return false;
  const slot = root.name;
  let written = false;
  let stays = true;
  // `rhs` is undefined for a value known only as the program runs.
  const write = (path: readonly (string | null)[], rhs?: Expr): void => {
    written = true;
    // A write further in leaves the value what it is, and one beside it is of another value.
    if (path.length > steps.length) return;
    if (path.some((step, i) => step !== null && step !== steps[i])) return;
    stays &&=
      rhs !== undefined &&
      !path.includes(null) &&
      isOnSideAt(rhs, steps.slice(path.length), TAGS[side]);
  };
  for (const def of program.defs) {
    if (def.kind === "SlotDef" && def.name === slot) write([], def.init);
    if (def.kind === "TileDef") {
      visitCalls(def.body, (call) => {
        const bind = writtenProp(call, "bind")?.value;
        if (bind === undefined || isTileExpr(bind)) return;
        const place = bindTarget(bind);
        if (place.root.kind !== "Ref" || place.root.name !== slot) return;
        write(place.steps.map((step) => (step.kind === "FieldAccess" ? step.field : null)));
      });
    }
    if (def.kind !== "ReducerDef") continue;
    walkStatements(
      def.do,
      () => {},
      (s) => {
        if (s.kind !== "SlotAssign") return;
        const path: (string | null)[] = [];
        let lv = s.lvalue;
        while (lv.kind !== "LSlot") {
          path.unshift(lv.kind === "LField" ? lv.field : null);
          lv = lv.base;
        }
        if (lv.name === slot) write(path, s.rhs);
      },
    );
  }
  return written && stays;
}

/** Whether `e`, as it is written, holds a variant of one of `tags` at `steps`. */
function isOnSideAt(e: Expr, steps: readonly string[], tags: ReadonlySet<string>): boolean {
  switch (e.kind) {
    case "IfExpr":
      return isOnSideAt(e.consequent, steps, tags) && isOnSideAt(e.alternate, steps, tags);
    case "MatchExpr":
      return e.arms.every((arm) => isOnSideAt(arm.body, steps, tags));
    case "LetIn":
      return isOnSideAt(e.body, steps, tags);
    default:
  }
  const [step, ...rest] = steps;
  if (step === undefined) return e.kind === "Variant" && tags.has(e.name);
  if (e.kind === "RecordLit") {
    const field = e.fields.find((f) => f.name === step);
    return field !== undefined && isOnSideAt(field.value, rest, tags);
  }
  if (e.kind !== "Variant" || step !== "get" || !TAGS.full.has(e.name)) return false;
  const [payload] = e.payload;
  return payload !== undefined && isOnSideAt(payload, rest, tags);
}
