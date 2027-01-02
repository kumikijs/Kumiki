import type {
  AppDef,
  Def,
  EffectDef,
  Expr,
  FnDef,
  Pos,
  Program,
  ReducerDef,
  SlotDef,
  Statement,
  TestDef,
  ThemeDef,
  TileArg,
  TileDef,
  TileExpr,
  TypeDef,
  TypeExpr,
} from "./ast.ts";
import { assertNever, insideQuotes, isNameAlone, isTileExpr, policyKey } from "./ast.ts";
import {
  callsBuiltin,
  QUALIFIED_CALL_NAMESPACES,
  RUN_REDUCER,
  typeMemberQualifier,
  UNQUALIFIED_BUILTIN_CALLS,
  visitDecodedParts,
} from "./builtin-calls.ts";
import { BUILTIN_TILES, positionalIsTile, tileNamedAt } from "./builtins.ts";
import { BUILTIN_EFFECTS, fieldNamesReducer } from "./capabilities.ts";
import { runningRead } from "./effect-member.ts";
import { handedOver } from "./handed-over.ts";
import { renews, statusHandlersOf } from "./status-handlers.ts";
import { isReservedTypeName, STDLIB_TYPES } from "./stdlib-types.ts";
import {
  eventParts,
  listedEffect,
  type RecordField,
  recordFieldsOf,
  testSections,
} from "./test-sections.ts";
import { HANDLER_NAMES, handlerReducerName } from "./ui-lifts.ts";

/** The layers a name can denote. `app` and `test` are never referenced by name. */
export type RefLayer = "type" | "slot" | "effect" | "reducer" | "tile" | "fn" | "theme" | "motion";

export type Reference = {
  layer: RefLayer;
  name: string;
  /**
   * Where the name's text starts, so the source at `pos` spells `name`: one column past the
   * opening quote of a string literal. Absent when the name has no spelling of its own to rewrite.
   * A string literal that spells the name with an escape is the exception, and `rename` refuses it.
   */
  pos?: Pos;
  /**
   * Set on a builtin tile's call where the program defines a tile of the same name: the build
   * renders the builtin there, not the program's tile.
   */
  builtin?: true;
};

/**
 * Whether `name` reads something built in where the program defines no `layer` of that name, and
 * the program's own where it does: a builtin function, or a standard type a program may declare.
 */
export function readsBuiltin(layer: RefLayer, name: string): boolean {
  if (layer === "fn") return UNQUALIFIED_BUILTIN_CALLS.has(name);
  if (layer === "type")
    return !isReservedTypeName(name) && STDLIB_TYPES.some((t) => t.name === name);
  return false;
}

/** Definition names by layer, for resolving a bare name to a definition. */
export type DefIndex = Record<RefLayer, Set<string>>;

const LAYER_OF_DEF: Record<Def["kind"], RefLayer | null> = {
  TypeDef: "type",
  SlotDef: "slot",
  EffectDef: "effect",
  ReducerDef: "reducer",
  TileDef: "tile",
  FnDef: "fn",
  ThemeDef: "theme",
  MotionDef: "motion",
  // Never referenced by name from another definition.
  AppDef: null,
  TestDef: null,
};

const REF_LAYERS: ReadonlySet<string | null> = new Set(Object.values(LAYER_OF_DEF));

const isRefLayer = (layer: string | undefined): layer is RefLayer =>
  layer !== undefined && REF_LAYERS.has(layer);

/** The layer a definition occupies, or null for `app` / `test` (never referenced). */
export function layerOfDef(def: Def): RefLayer | null {
  return LAYER_OF_DEF[def.kind];
}

/** The names `program` defines, those of a definition that does not parse among them. */
export function buildDefIndex(program: Program): DefIndex {
  const index: DefIndex = {
    type: new Set(),
    slot: new Set(),
    effect: new Set(),
    reducer: new Set(),
    tile: new Set(),
    fn: new Set(),
    theme: new Set(),
    motion: new Set(),
  };
  for (const d of program.defs) {
    const layer = layerOfDef(d);
    if (layer && "name" in d) index[layer].add(d.name);
  }
  for (const { layer, name } of program.unread?.defs ?? []) {
    if (name !== undefined && isRefLayer(layer)) index[layer].add(name);
  }
  return index;
}

export function referencesIn(def: Def, index: DefIndex): Reference[] {
  const out: Reference[] = [];
  const w = new Walker(index, out, def.kind === "TestDef");
  switch (def.kind) {
    case "TypeDef":
      w.typeExpr((def as TypeDef).body);
      break;
    case "SlotDef": {
      const s = def as SlotDef;
      w.typeExpr(s.type);
      if (s.init) w.expr(s.init, new Set());
      break;
    }
    case "EffectDef": {
      const e = def as EffectDef;
      w.typeExpr(e.inType);
      w.typeExpr(e.outType);
      w.expr(policyKey(e.policy), new Set());
      if (e.mapRequest) w.expr(e.mapRequest, new Set());
      break;
    }
    case "ReducerDef":
      w.reducer(def as ReducerDef);
      break;
    case "TileDef":
      w.tile(def as TileDef);
      break;
    case "FnDef": {
      const f = def as FnDef;
      const locals = new Set<string>();
      for (const p of f.params) {
        w.typeExpr(p.type);
        locals.add(p.name);
      }
      if (f.ret) w.typeExpr(f.ret);
      w.expr(f.body, locals);
      break;
    }
    case "AppDef":
      w.app(def as AppDef);
      break;
    case "TestDef":
      w.test(def as TestDef);
      break;
    case "ThemeDef":
      w.themeBase(def);
      break;
    default:
      // The body of a `motion`, as that of a theme, is literal values.
      break;
  }
  return out;
}

class Walker {
  private readonly index: DefIndex;
  private readonly out: Reference[];
  // Outside a test body a `<slots.X>` is E0109 and reads nothing, so an edge there would be a
  // read that does not happen, which E0304 would report a second time.
  private readonly wildcardsNameSlots: boolean;

  constructor(index: DefIndex, out: Reference[], wildcardsNameSlots: boolean) {
    this.index = index;
    this.out = out;
    this.wildcardsNameSlots = wildcardsNameSlots;
  }

  private add(layer: RefLayer, name: string, pos: Pos | undefined, builtin = false): void {
    if (!pos) return;
    if (!this.index[layer].has(name)) return;
    this.out.push(builtin ? { layer, name, pos, builtin } : { layer, name, pos });
  }

  themeBase({ base }: ThemeDef): void {
    if (base) this.add("theme", base.name, base.pos);
  }

  private addQuoted(layer: RefLayer, str: { value: string; pos: Pos }): void {
    this.add(layer, str.value, insideQuotes(str));
  }

  typeExpr(t: TypeExpr | undefined): void {
    if (!t) return;
    switch (t.kind) {
      case "TypeRef":
        this.add("type", t.name, t.pos);
        return;
      case "TypeApp":
        this.add("type", t.name, t.pos);
        for (const a of t.args) this.typeExpr(a);
        return;
      case "TypeRecord":
        for (const f of t.fields) {
          this.typeExpr(f.type);
          this.expr(f.default, new Set());
        }
        return;
      case "TypeUnion":
        for (const v of t.variants) for (const p of v.payloads) this.typeExpr(p);
        return;
      case "TypeNominal":
      case "TypeRefinement":
        this.typeExpr(t.inner);
        return;
      default:
        return;
    }
  }

  private bareName(
    name: string,
    pos: Pos,
    locals: ReadonlySet<string>,
    layers: readonly RefLayer[] = ["slot", "fn", "theme"],
  ): void {
    if (locals.has(name)) return;
    if (name === "route" || name === "now" || name.startsWith("$")) return;
    const layer = layers.find((l) => this.index[l].has(name));
    if (layer) this.add(layer, name, pos);
  }

  /** Adds the effect `e` asks about, and says whether it does ask. */
  private asksRunning(e: Expr, locals: ReadonlySet<string>): boolean {
    const read = runningRead(e);
    if (read === null || locals.has(read.name) || this.index.slot.has(read.name)) return false;
    if (!this.index.effect.has(read.name) && !BUILTIN_EFFECTS.has(read.name)) return false;
    this.add("effect", read.name, read.pos);
    this.effectArgs(read.name, read.args, locals);
    return true;
  }

  expr(e: Expr | undefined, locals: ReadonlySet<string>): void {
    if (!e || this.asksRunning(e, locals)) return;
    switch (e.kind) {
      case "Ref":
        this.bareName(e.name, e.pos, locals);
        return;
      case "BinOp":
        this.expr(e.lhs, locals);
        this.expr(e.rhs, locals);
        return;
      case "UnaryOp":
        this.expr(e.rhs, locals);
        return;
      case "FieldAccess":
        this.expr(e.base, locals);
        return;
      case "Index":
        this.expr(e.base, locals);
        this.expr(e.index, locals);
        return;
      case "Call": {
        // `run-reducer(name)` takes a reducer NAME, not a value, unless a declared fn has the name.
        if (e.callee === RUN_REDUCER && callsBuiltin(e.callee, (n) => this.index.fn.has(n))) {
          this.runReducerArg(e.args[0]);
          return;
        }
        // Codegen decodes by this argument, so its names are types, though it parses as a value.
        if (e.callee === "Decoder.Json") {
          const [first, ...rest] = e.args;
          visitDecodedParts(
            first,
            (t) => this.typeExpr(t),
            (v) => this.expr(v, locals),
          );
          for (const a of rest) this.expr(a, locals);
          return;
        }
        if (e.callee.includes(".")) this.qualifier(e, locals);
        else this.add("fn", e.callee, e.pos);
        for (const a of e.args) this.expr(a, locals);
        return;
      }
      case "MethodCall":
        this.expr(e.receiver, locals);
        if (e.method === RUN_REDUCER && callsBuiltin(e.method, (n) => this.index.fn.has(n))) {
          this.runReducerArg(e.args[0]);
          return;
        }
        for (const a of e.args) this.expr(a, locals);
        return;
      case "RecordLit":
        // Field names are keys, not references (see TypeRecord above).
        for (const f of e.fields) this.expr(f.value, locals);
        return;
      case "ListLit":
      case "TupleLit":
        for (const i of e.items) this.expr(i, locals);
        return;
      case "MapLit":
        for (const en of e.entries) {
          this.expr(en.key, locals);
          this.expr(en.value, locals);
        }
        return;
      case "MatchExpr":
      case "IfExpr":
      case "LetIn":
        this.branches(e, locals, (branch, inner) => this.expr(branch, inner));
        return;
      case "EmitExpr":
        this.add("effect", e.effect, e.effectPos);
        this.effectArgs(e.effect, e.args, locals);
        return;
      case "Variant": {
        const { name, pos } = e;
        // The checker takes a capitalised name for the value declared under it, so a rename that
        // gives the declaration the lowercase name E0130 asks for has to reach its reads.
        if (isNameAlone(e)) this.bareName(name, pos, locals, ["slot", "fn"]);
        else this.add("fn", name, pos);
        for (const p of e.payload) this.expr(p, locals);
        return;
      }
      case "Wildcard":
        // The name is spelled as a slot's, never a bare one, so no local can
        // shadow it.
        if (e.wild === "slot" && this.wildcardsNameSlots) this.add("slot", e.slot, e.slotPos);
        return;
      default:
        return;
    }
  }

  private branches(
    e: Expr & { kind: "MatchExpr" | "IfExpr" | "LetIn" },
    locals: ReadonlySet<string>,
    branch: (e: Expr, locals: ReadonlySet<string>) => void,
  ): void {
    switch (e.kind) {
      case "MatchExpr":
        this.expr(e.scrutinee, locals);
        for (const arm of e.arms) branch(arm.body, withPatternBinds(locals, arm.pattern));
        return;
      case "IfExpr":
        this.expr(e.cond, locals);
        branch(e.consequent, locals);
        branch(e.alternate, locals);
        return;
      case "LetIn":
        this.expr(e.value, locals);
        branch(e.body, new Set([...locals, e.name]));
        return;
    }
  }

  /** The `Name` of a call to `Name.member`: a type's, or the value a capitalised name declares. */
  private qualifier(e: Expr & { kind: "Call" }, locals: ReadonlySet<string>): void {
    const name = e.callee.slice(0, e.callee.indexOf("."));
    // A reserved name's member is the built-in type's, whatever the program declares under it.
    if (isReservedTypeName(name) || QUALIFIED_CALL_NAMESPACES.has(name)) return;
    if (!this.index.type.has(name) && !readsBuiltin("type", name)) {
      this.bareName(name, e.pos, locals, ["slot", "fn"]);
    } else if (typeMemberQualifier(e.callee, e.args.length) !== undefined) {
      this.add("type", name, e.pos);
    }
  }

  /** A capitalised reducer name parses as `Variant`, a lowercase one as `Ref`. */
  private runReducerArg(arg: Expr | undefined): void {
    if (arg?.kind === "Ref") this.add("reducer", arg.name, arg.pos);
    else if (arg?.kind === "Variant") this.add("reducer", arg.name, arg.pos);
  }

  /** One body, which adds each name it declares to `locals` for the statements after it. */
  statements(body: readonly Statement[], locals: Set<string>): void {
    for (const s of body) this.statement(s, locals);
  }

  private statement(s: Statement, locals: Set<string>): void {
    switch (s.kind) {
      case "SlotAssign": {
        let lv = s.lvalue;
        while (lv.kind !== "LSlot") {
          if (lv.kind === "LIndex") this.expr(lv.index, locals);
          lv = lv.base;
        }
        this.add("slot", lv.name, lv.pos);
        this.expr(s.rhs, locals);
        return;
      }
      case "LetStmt":
        this.expr(s.rhs, locals);
        locals.add(s.name);
        return;
      case "PanicStmt":
        this.expr(s.message, locals);
        return;
      case "Emit":
        this.add("effect", s.effect, s.effectPos);
        this.effectArgs(s.effect, s.args, locals);
        return;
      case "ForStmt": {
        this.expr(s.iter, locals);
        const inner = new Set(locals);
        inner.add(s.bind);
        this.statements(s.body, inner);
        return;
      }
      case "IfStmt":
        this.expr(s.cond, locals);
        this.statements(s.consequent, new Set(locals));
        this.statements(s.alternate, new Set(locals));
        return;
      case "BlockStmt":
        this.statements(s.body, new Set(locals));
        return;
      case "MatchStmt": {
        this.expr(s.scrutinee, locals);
        for (const arm of s.arms) {
          this.statements(arm.body, new Set(withPatternBinds(locals, arm.pattern)));
        }
        return;
      }
      default:
        return;
    }
  }

  private effectArgs(effect: string, args: readonly Expr[], locals: ReadonlySet<string>): void {
    for (const a of args) {
      if (a.kind === "MatchExpr" || a.kind === "IfExpr" || a.kind === "LetIn") {
        this.branches(a, locals, (branch, inner) => this.effectArgs(effect, [branch], inner));
        continue;
      }
      if (a.kind !== "RecordLit") {
        this.expr(a, locals);
        continue;
      }
      for (const f of a.fields) {
        if (f.value.kind === "Ref" && fieldNamesReducer(effect, f.name)) {
          this.add("reducer", f.value.name, f.value.pos);
        } else this.expr(f.value, locals);
      }
    }
  }

  reducer(r: ReducerDef): void {
    const locals = new Set<string>();
    if (r.on.kind === "UiEvent") {
      this.add("tile", r.on.selector.tile, r.on.selector.tilePos);
    } else if (r.on.kind === "EffectEvent") {
      this.add("effect", r.on.effect, r.on.effectPos);
    } else if (r.on.kind === "LifecycleEvent" && r.on.tileTarget) {
      this.add("tile", r.on.tileTarget.name, r.on.tileTarget.pos);
    }
    for (const b of handedOver(r.on)?.binds ?? []) if (b.name !== "_") locals.add(b.name);
    this.statements(r.do, locals);
  }

  tile(t: TileDef): void {
    this.typeExpr(t.in);
    this.add("tile", t.errorBoundary ?? "", t.errorBoundaryPos);
    for (const sr of t.subRoutes ?? []) this.add("tile", sr.tile, sr.tilePos);
    this.tileExpr(t.body, new Set(), true);
  }

  /**
   * `tilePlace`: the checker requires a tile at `t` (an arm, a body, an `expect`, a container's
   * child).
   */
  tileExpr(t: TileExpr | undefined, locals: ReadonlySet<string>, tilePlace: boolean): void {
    if (!t) return;
    switch (t.kind) {
      case "TileCall":
        // So `rename` and `remove --cascade` reach the read the checker reports as E0128: there it
        // takes such a name as a local, a slot's or a fn's (a theme's is no value), and otherwise
        // as the builtin, as a variant's constructor (E0128 too, naming no definition), or as E0105.
        if (tilePlace && !this.index.tile.has(t.name) && (t.bare || !BUILTIN_TILES.has(t.name))) {
          this.bareName(t.name, t.pos, locals, ["slot", "fn"]);
        } else this.add("tile", t.name, t.pos, BUILTIN_TILES.has(t.name));
        for (const a of t.args) {
          if (a.name !== undefined && this.namingProp(t.name, a.name, a.value)) continue;
          this.tileArg(t.name, a, locals);
        }
        for (const p of t.props) {
          if (this.namingProp(t.name, p.name, p.value)) continue;
          this.expr(p.value, locals);
        }
        return;
      case "TileFor": {
        this.expr(t.iter, locals);
        const inner = new Set(locals);
        inner.add(t.bind);
        this.tileExpr(t.body, inner, true);
        return;
      }
      case "TileWhen":
        this.expr(t.cond, locals);
        this.tileExpr(t.body, locals, true);
        return;
      case "TileIf":
        this.expr(t.cond, locals);
        this.tileExpr(t.consequent, locals, true);
        this.tileExpr(t.alternate, locals, true);
        return;
      case "TileMatch": {
        this.expr(t.scrutinee, locals);
        for (const arm of t.arms) {
          this.tileExpr(arm.body, withPatternBinds(locals, arm.pattern), true);
        }
        return;
      }
      default:
        return;
    }
  }

  /**
   * A prop, in either spelling, whose value names a reducer or a motion rather than reading one:
   * a handler, a link's prefetch target, a motion. False for any other prop.
   */
  private namingProp(tile: string, name: string, value: Expr | TileExpr): boolean {
    if (HANDLER_NAMES.has(name)) {
      const reducer = handlerReducerName(value);
      if (reducer === null) return false;
      this.add("reducer", reducer, value.pos);
      return true;
    }
    if (isTileExpr(value)) return false;
    if (tile === "link" && name === "prefetch") {
      // A bare ident or a string literal, both naming a reducer.
      if (value.kind === "Ref") this.add("reducer", value.name, value.pos);
      else if (value.kind === "Str") this.addQuoted("reducer", value);
      return true;
    }
    if (name !== "motion" || value.kind !== "Str") return false;
    this.addQuoted("motion", value);
    return true;
  }

  private tileArg(callee: string, a: TileArg, locals: ReadonlySet<string>): void {
    const v = a.value;
    if (isTileExpr(v)) {
      this.tileExpr(v, locals, a.name === undefined && positionalIsTile(callee));
      return;
    }
    const tile = tileNamedAt(callee, a, (name) => (this.index.tile.has(name) ? name : undefined));
    if (tile) {
      this.add("tile", tile.def, tile.call.pos);
      for (const input of tile.call.args) this.tileArg(tile.def, input, locals);
      return;
    }
    this.expr(v, locals);
  }

  test(t: TestDef): void {
    if (t.testKind === "reducer-test") this.add("reducer", t.target ?? "", t.targetPos);
    if (t.testKind === "tile-test") this.add("tile", t.target ?? "", t.targetPos);
    for (const v of t.forAll ?? []) this.typeExpr(v.type);
    const generated = new Set((t.forAll ?? []).map((v: { name: string }) => v.name));
    for (const { section, value } of testSections(t, t.testKind, "given")) {
      switch (section) {
        case "slots":
          this.slotValues(value, generated);
          break;
        case "event": {
          const { tile, effect, payload } = eventParts(value);
          if (tile) this.add("tile", tile.name, tile.pos);
          if (effect) this.add("effect", effect.name, effect.pos);
          for (const f of payload) this.expr(f.value, generated);
          break;
        }
        case "mocks":
          this.mocks(value, generated);
          break;
        case "in":
        case "time":
        case "random":
        case "fresh":
          this.expr(value, generated);
          break;
        case "running":
          this.listedEffects(value, generated);
          break;
        default:
          assertNever(section);
      }
    }
    // A tile-test's `expect` is a tile expression, with no sections.
    if (t.expect && isTileExpr(t.expect)) this.tileExpr(t.expect, new Set(), true);
    for (const { section, value } of testSections(t, t.testKind, "expect")) {
      switch (section) {
        case "slots":
        case "slots-equal":
          this.slotValues(value, generated);
          break;
        case "effects":
          this.listedEffects(value, generated);
          break;
        case "panic":
        case "no-panics":
        case "no-errors":
          this.expr(value, generated);
          break;
        default:
          assertNever(section);
      }
    }
    if (t.invariant) this.expr(t.invariant, generated);
    if (t.mocks) this.mocks(t.mocks, generated);
  }

  private slotValues(rec: Expr, locals: ReadonlySet<string>): void {
    for (const f of recordFieldsOf(rec)) {
      this.recordKey("slot", f, () => this.expr(f.value, locals));
    }
  }

  private listedEffects(list: Expr, locals: ReadonlySet<string>): void {
    if (list.kind !== "ListLit") return;
    for (const entry of list.items) {
      const named = listedEffect(entry);
      if (!named) continue;
      this.add("effect", named.name, named.pos);
      this.effectArgs(named.name, named.args ?? [], locals);
    }
  }

  private mocks(rec: Expr, locals: ReadonlySet<string>): void {
    for (const m of recordFieldsOf(rec)) {
      this.recordKey("effect", m, () => this.mockScript(m.value, locals));
    }
  }

  // `ok`, `err`, `delay` and `stream` are the mock's own vocabulary, never a fn of the same name.
  private mockScript(v: Expr, locals: ReadonlySet<string>): void {
    if (v.kind !== "Call") return;
    if (v.callee === "ok" || v.callee === "err") {
      for (const a of v.args) this.expr(a, locals);
    } else if (v.callee === "delay" || v.callee === "stream") {
      const [before, end] = v.args;
      this.expr(before, locals);
      if (end) this.mockScript(end, locals);
    }
  }

  // `{count}` is one token for the key and its value. When the value names something else
  // (a `for-all` name, a mock's script), a rewrite for the key would change it too, so the key
  // gets no position and `rename` refuses the name.
  private recordKey(layer: RefLayer, f: RecordField, walkValue: () => void): void {
    if (!isWrittenAsItsValue(f)) {
      this.add(layer, f.name, f.pos);
      walkValue();
      return;
    }
    const from = this.out.length;
    walkValue();
    if (this.out.slice(from).some((r) => r.layer === layer && r.name === f.name)) return;
    if (this.index[layer].has(f.name)) this.out.push({ layer, name: f.name });
  }

  app(a: AppDef): void {
    for (const r of a.routes) this.add("tile", r.tile, r.tilePos);
    for (const e of a.init) {
      if (e.kind === "Call" && !e.callee.includes(".")) {
        this.add("effect", e.callee, e.pos);
        this.effectArgs(e.callee, e.args, new Set());
        continue;
      }
      this.expr(e, new Set());
    }
    if (a.theme) {
      const layer = this.index.theme.has(a.theme.name) ? "theme" : "slot";
      this.add(layer, a.theme.name, a.theme.pos);
    }
    if (a.http) {
      this.expr(a.http.baseUrl, new Set());
      this.expr(a.http.headers, new Set());
      this.expr(a.http.timeout, new Set());
      this.expr(a.http.credentials, new Set());
      for (const handler of statusHandlersOf(a.http)) {
        const layer = renews(handler, this.index.reducer, this.index.effect) ? "effect" : "reducer";
        this.add(layer, handler.named.name, handler.named.pos);
      }
    }
  }
}

/** `{name}`: the parser reads it as `{name: name}`, its value a `Ref` at the key's own token. */
function isWrittenAsItsValue(f: RecordField): boolean {
  return f.value.kind === "Ref" && f.value.pos.line === f.pos.line && f.value.pos.col === f.pos.col;
}

function withPatternBinds(
  locals: ReadonlySet<string>,
  p: { kind: string; name?: string; binds?: string[]; items?: unknown[] },
): ReadonlySet<string> {
  const inner = new Set(locals);
  const walk = (pat: typeof p): void => {
    if (pat.kind === "PBind" && pat.name) inner.add(pat.name);
    if (pat.kind === "PVariant") for (const b of pat.binds ?? []) if (b !== "_") inner.add(b);
    if (pat.kind === "PTuple") for (const i of pat.items ?? []) walk(i as typeof p);
  };
  walk(p);
  return inner;
}
