import { readFileSync } from "node:fs";
import type {
  AppDef,
  Def,
  ReducerDef,
  SlotDef,
  Statement,
  TileDef,
  TypeDef,
  TypeExpr,
} from "@kumikijs/compiler";
import { lex, parse } from "@kumikijs/compiler";
import { app } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { PRIM_TYPE_NAMES } from "../src/stdlib-types.ts";
import { tileCall, uiEvent } from "./helpers/ast.ts";
import { defined } from "./helpers/defined.ts";

const COUNTER_PATH = app("01-counter");

describe("parser", () => {
  it("parses the counter example end-to-end", () => {
    const source = readFileSync(COUNTER_PATH, "utf8");
    const program = parse(lex(source));

    const byKind = <K extends string>(kind: K) => program.defs.filter((d) => d.kind === kind);

    expect(byKind("TypeDef")).toHaveLength(1);
    expect(byKind("SlotDef")).toHaveLength(1);
    expect(byKind("ReducerDef")).toHaveLength(3);
    expect(byKind("TileDef")).toHaveLength(4);
    expect(byKind("AppDef")).toHaveLength(1);

    const slot = byKind("SlotDef")[0] as SlotDef;
    expect(slot.name).toBe("count");
    expect(slot.init).toMatchObject({ kind: "Num", value: 0 });

    const typeN = byKind("TypeDef")[0] as TypeDef;
    expect(typeN.name).toBe("N");
    expect(typeN.body.kind).toBe("TypeNominal");

    const incReducer = defined(
      (byKind("ReducerDef") as ReducerDef[]).find((r) => r.name === "inc"),
      "a reducer named inc",
    );
    const incOn = uiEvent(incReducer.on);
    expect(incOn.ev).toBe("click");
    expect(incOn.selector.tile).toBe("IncBtn");
    expect(incReducer.do).toHaveLength(1);
    const incGuard = incReducer.do[0] as Extract<Statement, { kind: "IfStmt" }>;
    expect(incGuard).toMatchObject({ kind: "IfStmt", cond: { kind: "BinOp", op: "<" } });
    expect(incGuard.alternate).toEqual([]);
    expect(incGuard.consequent).toHaveLength(1);
    expect(incGuard.consequent[0]).toMatchObject({
      kind: "SlotAssign",
      lvalue: { kind: "LSlot", name: "count" },
      rhs: { kind: "BinOp", op: "+" },
    });

    const app = byKind("AppDef")[0] as AppDef;
    expect(app.name).toBe("Counter");
    expect(app.caps).toEqual([]);
    expect(app.routes.map((r) => r.path)).toEqual(["/"]);
    expect(app.init).toEqual([]);

    const appTile = defined(
      (byKind("TileDef") as TileDef[]).find((t) => t.name === "App"),
      "a tile named App",
    );
    expect(tileCall(appTile.body).name).toBe("column");
  });

  it("parses an effect definition", () => {
    const program = parse(lex("effect foo cap=http.get in=Unit out=Unit"));
    expect(program.defs).toHaveLength(1);
    expect(program.defs[0]).toMatchObject({ kind: "EffectDef", name: "foo", cap: "http.get" });
  });

  it("parses a small tile with props", () => {
    const src = `tile DecBtn = button(text="-")`;
    const program = parse(lex(src));
    expect(program.defs).toHaveLength(1);
    const tile = program.defs[0] as TileDef;
    expect(tile.name).toBe("DecBtn");
    const body = tileCall(tile.body);
    expect(body.name).toBe("button");
    expect(body.args[0]).toMatchObject({ name: "text" });
  });

  it("parses an expression with binary precedence", () => {
    const program = parse(lex("slot x : Int = 1 + 2 * 3"));
    const slot = program.defs[0] as SlotDef;
    expect(slot.init).toMatchObject({
      kind: "BinOp",
      op: "+",
      rhs: { kind: "BinOp", op: "*" },
    });
  });

  it("parses a selector with id", () => {
    const src = `reducer r on=ui.submit(LoginForm#new) do= x := 1`;
    const program = parse(lex(src));
    const r = program.defs[0] as ReducerDef;
    expect(uiEvent(r.on).selector).toEqual({
      tile: "LoginForm",
      id: "new",
      tilePos: { line: 1, col: 24 },
    });
  });

  it("parses a timer event", () => {
    const src = `slot x : Int = 0
reducer tick on=timer(1s) do= x := x + 1`;
    const program = parse(lex(src));
    const r = program.defs[1] as ReducerDef;
    expect(r.on.kind).toBe("TimerEvent");
    if (r.on.kind !== "TimerEvent") throw new Error("expected TimerEvent");
    expect(r.on.intervalMs).toBe(1000);
  });

  it("accepts `&` as an alias for `&&` in bool expressions", () => {
    const src = `slot a : Bool = true
slot b : Bool = false
reducer r on=ui.click(B) do= a := a & b
tile B = button(text="b")`;
    const program = parse(lex(src));
    const r = program.defs.find((d) => d.kind === "ReducerDef") as ReducerDef;
    const stmt = r.do[0] as { rhs: { kind: string; op: string } };
    expect(stmt.rhs.kind).toBe("BinOp");
    expect(stmt.rhs.op).toBe("&");
  });

  it("parses a timer event with ms unit", () => {
    const src = `slot x : Int = 0
reducer tick on=timer(250ms) do= x := x + 1`;
    const program = parse(lex(src));
    const r = program.defs[1] as ReducerDef;
    if (r.on.kind !== "TimerEvent") throw new Error("expected TimerEvent");
    expect(r.on.intervalMs).toBe(250);
  });

  it("parses a named timer event", () => {
    const src = `slot x : Int = 0
reducer tick on=timer(1s, name=countdown) do= x := x + 1`;
    const program = parse(lex(src));
    const r = program.defs[1] as ReducerDef;
    if (r.on.kind !== "TimerEvent") throw new Error("expected TimerEvent");
    expect(r.on.intervalMs).toBe(1000);
    expect(r.on.name).toBe("countdown");
  });

  it("parses a stop-timer statement", () => {
    const src = `slot x : Int = 0
reducer tick on=timer(1s, name=t) do= x := x + 1
reducer stop on=ui.click(B) do= stop-timer(t)`;
    const program = parse(lex(src));
    const r = program.defs[2] as ReducerDef;
    const stmt = defined(r.do[0], "a statement in the stop reducer");
    if (stmt.kind !== "StopTimer") throw new Error(`expected StopTimer, found ${stmt.kind}`);
    expect(stmt.name).toBe("t");
  });

  it("parses the full app.* lifecycle event set", () => {
    const src = `slot s : Bool = false
reducer aStop    on=app.stop     do= s := true
reducer aShow    on=app.visible  do= s := true
reducer aHide    on=app.hidden   do= s := true
reducer aOn      on=app.online   do= s := true
reducer aOff     on=app.offline  do= s := true
reducer a401     on=app.http-401 do= s := true
reducer a403     on=app.http-403 do= s := true
reducer a5xx     on=app.http-5xx do= s := true`;
    const program = parse(lex(src));
    const names = (program.defs.filter((d) => d.kind === "ReducerDef") as ReducerDef[]).map((r) =>
      r.on.kind === "LifecycleEvent" ? r.on.name : null,
    );
    expect(names).toEqual([
      "app.stop",
      "app.visible",
      "app.hidden",
      "app.online",
      "app.offline",
      "app.http-401",
      "app.http-403",
      "app.http-5xx",
    ]);
  });

  it("encodes tile.mount(X) / tile.unmount(X) with the tile name", () => {
    const src = `slot s : Int = 0
reducer up on=tile.mount(Panel)   do= s := s + 1
reducer dn on=tile.unmount(Panel) do= s := s - 1`;
    const program = parse(lex(src));
    const [up, dn] = (program.defs as ReducerDef[]).slice(1, 3);
    expect(up?.on.kind).toBe("LifecycleEvent");
    if (up?.on.kind !== "LifecycleEvent") throw new Error("expected LifecycleEvent");
    expect(up.on.name).toBe('tile.mount("Panel")');
    if (dn?.on.kind !== "LifecycleEvent") throw new Error("expected LifecycleEvent");
    expect(dn.on.name).toBe('tile.unmount("Panel")');
  });

  it('encodes route.error("/p") with the route pattern', () => {
    const src = `slot s : Bool = false
reducer onErr on=route.error("/p") do= s := true`;
    const program = parse(lex(src));
    const r = program.defs[1] as ReducerDef;
    if (r.on.kind !== "LifecycleEvent") throw new Error("expected LifecycleEvent");
    expect(r.on.name).toBe('route.error("/p")');
  });

  it("stores tile sub-routes on TileDef.subRoutes", () => {
    const src = `tile Layout
  sub-routes = {
    "/settings/account" -> Account,
    "/settings"         -> Home,
    "/legacy"           ->> "/settings"
  }
  = page(route-outlet())`;
    const program = parse(lex(src));
    const tile = program.defs[0] as TileDef;
    expect(tile.kind).toBe("TileDef");
    expect(tile.subRoutes).toEqual([
      {
        path: "/settings/account",
        tile: "Account",
        tilePos: { line: 3, col: 28 },
        pathPos: { line: 3, col: 5 },
      },
      {
        path: "/settings",
        tile: "Home",
        tilePos: { line: 4, col: 28 },
        pathPos: { line: 4, col: 5 },
      },
      { path: "/legacy", tile: ">>/settings", pathPos: { line: 5, col: 5 } },
    ]);
  });

  it("parses `@colors.surface` inside a style block as a TokenRef expression", () => {
    const src = `tile Card = box() {style: {background: @colors.surface}}`;
    const program = parse(lex(src));
    const tile = program.defs[0] as TileDef;
    const styleProp = tileCall(tile.body).props.find((p) => p.name === "style");
    if (!styleProp) throw new Error("expected a style prop");
    if (styleProp.value.kind !== "RecordLit") throw new Error("expected a RecordLit");
    const field = styleProp.value.fields[0];
    expect(field?.name).toBe("background");
    expect(field?.value).toMatchObject({
      kind: "TokenRef",
      group: "colors",
      path: ["surface"],
    });
  });

  it("parses nested token paths like `@typography.size.lg`", () => {
    const src = `tile Card = box() {style: {font-size: @typography.size.lg}}`;
    const program = parse(lex(src));
    const tile = program.defs[0] as TileDef;
    const styleProp = tileCall(tile.body).props.find((p) => p.name === "style");
    if (styleProp?.value.kind !== "RecordLit") throw new Error("expected style record");
    expect(styleProp.value.fields[0]?.value).toMatchObject({
      kind: "TokenRef",
      group: "typography",
      path: ["size", "lg"],
    });
  });

  it("rejects a bare `@` with no identifier", () => {
    expect(() => parse(lex(`tile Card = box() {style: {bg: @}}`))).toThrow(/token reference|@/i);
  });

  it("rejects an ungrouped `@name` token reference", () => {
    // `@colors` alone is meaningless — a token always lives under a group
    expect(() => parse(lex(`tile Card = box() {style: {bg: @colors}}`))).toThrow(
      /token reference|@/i,
    );
  });

  it("rejects unknown lifecycle event names", () => {
    expect(() =>
      parse(
        lex(`slot s : Int = 0
reducer bad on=app.bogus do= s := 1`),
      ),
    ).toThrow(/Unknown app lifecycle event/);
    expect(() =>
      parse(
        lex(`slot s : Int = 0
reducer bad on=tile.bogus(X) do= s := 1`),
      ),
    ).toThrow(/Unknown tile lifecycle event/);
    expect(() =>
      parse(
        lex(`slot s : Int = 0
reducer bad on=route.bogus("/p") do= s := 1`),
      ),
    ).toThrow(/Unknown route lifecycle event/);
  });

  it("parses ui.key(Tile) event pattern", () => {
    const src = `slot k : Text = ""
reducer onKey on=ui.key(Box) do= k := "hit"
tile Box = input(bind=k)`;
    const program = parse(lex(src));
    const r = program.defs.find((d) => d.kind === "ReducerDef") as ReducerDef;
    if (r.on.kind !== "UiEvent") throw new Error("expected UiEvent");
    expect(r.on.ev).toBe("key");
    expect(r.on.selector.tile).toBe("Box");
  });

  it("parses ui.hover(Tile) event pattern", () => {
    const src = `slot h : Bool = false
reducer onHover on=ui.hover(Card) do= h := true
tile Card = box() {}`;
    const program = parse(lex(src));
    const r = program.defs.find((d) => d.kind === "ReducerDef") as ReducerDef;
    if (r.on.kind !== "UiEvent") throw new Error("expected UiEvent");
    expect(r.on.ev).toBe("hover");
    expect(r.on.selector.tile).toBe("Card");
  });

  it("parses ui.focus(Tile) event pattern", () => {
    const src = `slot f : Text = ""
reducer onFocus on=ui.focus(InputX) do= f := "focused"
tile InputX = input(bind=f)`;
    const program = parse(lex(src));
    const r = program.defs.find((d) => d.kind === "ReducerDef") as ReducerDef;
    if (r.on.kind !== "UiEvent") throw new Error("expected UiEvent");
    expect(r.on.ev).toBe("focus");
    expect(r.on.selector.tile).toBe("InputX");
  });

  it("parses ui.blur(Tile) event pattern", () => {
    const src = `slot b : Int = 0
reducer onBlur on=ui.blur(InputX) do= b := b + 1
tile InputX = input(bind=b)`;
    const program = parse(lex(src));
    const r = program.defs.find((d) => d.kind === "ReducerDef") as ReducerDef;
    if (r.on.kind !== "UiEvent") throw new Error("expected UiEvent");
    expect(r.on.ev).toBe("blur");
    expect(r.on.selector.tile).toBe("InputX");
  });

  it("parses a tuple pattern `(x, y)` in a match arm", () => {
    const src = `type Light = Red | Green
fn f(p: Tuple(Light, Light)) -> Text = match p with
  | (Red, Green) -> "rg"
  | (x, y) -> "other"`;
    const program = parse(lex(src));
    const fn = program.defs.find((d) => d.kind === "FnDef") as { kind: "FnDef"; body: unknown };
    const body = fn.body as { kind: string; arms: { pattern: { kind: string } }[] };
    expect(body.kind).toBe("MatchExpr");
    expect(body.arms[0]?.pattern.kind).toBe("PTuple");
    expect(body.arms[1]?.pattern.kind).toBe("PTuple");
  });

  it("rejects a single-element parenthesized pattern (no grouping in patterns)", () => {
    const src = `type Light = Red | Green
fn f(p: Tuple(Light, Light)) -> Text = match p with
  | (x) -> "n/a"`;
    expect(() => parse(lex(src))).toThrow(/Tuple pattern requires at least 2 items/);
  });

  it("parses `let id = emit X(...)` as a LetStmt with an EmitExpr rhs", () => {
    const src = `slot id : EffectId = EffectId.none
effect fetchQuote cap=http.get in=Unit out=Result(Text, HttpError)
reducer load on=ui.click(Btn) do= let h = emit fetchQuote()
                                  id := h
tile Btn = button(text="go", onClick=load)
tile App = column(Btn)
app A caps=[http.get] routes={"/" -> App, "/404" -> App} init=[]`;
    const program = parse(lex(src));
    const r = program.defs.find((d) => d.kind === "ReducerDef") as ReducerDef;
    expect(r.do[0]).toMatchObject({
      kind: "LetStmt",
      name: "h",
      rhs: { kind: "EmitExpr", effect: "fetchQuote" },
    });
    expect(r.do[1]).toMatchObject({
      kind: "SlotAssign",
      lvalue: { kind: "LSlot", name: "id" },
      rhs: { kind: "Ref", name: "h" },
    });
  });

  it("parses `EffectId` as a primitive type and `EffectId.none` as a Call", () => {
    const src = `slot id : EffectId = EffectId.none
tile App = text("x")
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]`;
    const program = parse(lex(src));
    const slot = program.defs.find((d) => d.kind === "SlotDef") as SlotDef;
    expect(slot.type).toMatchObject({ kind: "TypePrim", name: "EffectId" });
    expect(slot.init).toMatchObject({ kind: "Call", callee: "EffectId.none" });
  });
});

describe("a union alternative", () => {
  const defOf = (src: string): Def => defined(parse(lex(src)).defs[0], "a def");
  const typeBody = (src: string) => (defOf(src) as TypeDef).body;
  const PRIMITIVES = [...PRIM_TYPE_NAMES];

  it.each(PRIMITIVES)("named %s is a nullary variant, first or after another", (p) => {
    expect(typeBody(`type V = ${p} | Name | Size`)).toEqual({
      kind: "TypeUnion",
      variants: [
        { name: p, payloads: [], pos: { line: 1, col: 10 } },
        { name: "Name", payloads: [], pos: { line: 1, col: 13 + p.length } },
        { name: "Size", payloads: [], pos: { line: 1, col: 20 + p.length } },
      ],
      pos: { line: 1, col: 10 },
    });
    expect(typeBody(`type V = Name | ${p} | Size`)).toMatchObject({
      kind: "TypeUnion",
      variants: [
        { name: "Name", payloads: [] },
        { name: p, payloads: [] },
        { name: "Size", payloads: [] },
      ],
    });
    expect(typeBody(`type V = Name | Size | ${p}`)).toMatchObject({
      kind: "TypeUnion",
      variants: [{ name: "Name" }, { name: "Size" }, { name: p, payloads: [] }],
    });
  });

  it("is a variant in a union whose every alternative is a primitive's name", () => {
    expect(typeBody(`type P = Int | Text`)).toMatchObject({
      kind: "TypeUnion",
      variants: [
        { name: "Int", payloads: [] },
        { name: "Text", payloads: [] },
      ],
    });
  });

  it.each([
    ["in front of each", "type U = | A | B(Int)", "type U =   A | B(Int)"],
    ["on a line of its own", "type U =\n  | A\n  | B(Int)", "type U =\n    A\n  | B(Int)"],
    ["as a slot's type", "slot s : | A | B(Int) = A", "slot s :   A | B(Int) = A"],
    ["as a field's type", "type R = {u: | A | B(Int)}", "type R = {u:   A | B(Int)}"],
  ])("may have its `|` %s, the first one too", (_, opened, plain) => {
    expect(defOf(opened)).toEqual(defOf(plain));
  });

  it("is the only one of a union that opens with its `|`", () => {
    expect(typeBody("type Id = | Only(Int)")).toMatchObject({
      kind: "TypeUnion",
      variants: [{ name: "Only", payloads: [{ kind: "TypePrim", name: "Int" }] }],
    });
  });

  it("a primitive's name read as a type stays the primitive", () => {
    expect(typeBody(`type T = Time`)).toMatchObject({ kind: "TypePrim", name: "Time" });
    expect(typeBody(`type V = Blank | Text(Text)`)).toMatchObject({
      kind: "TypeUnion",
      variants: [
        { name: "Blank", payloads: [] },
        { name: "Text", payloads: [{ kind: "TypePrim", name: "Text" }] },
      ],
    });
    expect(typeBody(`type R = {t: Time, xs: List(Text)}`)).toMatchObject({
      kind: "TypeRecord",
      fields: [
        { name: "t", type: { kind: "TypePrim", name: "Time" } },
        { name: "xs", type: { kind: "TypeApp", name: "List", args: [{ kind: "TypePrim" }] } },
      ],
    });
  });

  const pick = <K extends Def["kind"]>(d: Def, kind: K): Extract<Def, { kind: K }> => {
    expect(d.kind).toBe(kind);
    return d as Extract<Def, { kind: K }>;
  };
  const arg = (t: TypeExpr): TypeExpr =>
    t.kind === "TypeApp" ? defined(t.args[0], "a type argument") : t;
  const field = (t: TypeExpr): TypeExpr =>
    t.kind === "TypeRecord" ? defined(t.fields[0], "a field").type : t;
  const POSITIONS: [string, (t: string) => string, (d: Def) => TypeExpr][] = [
    ["a slot's type", (t) => `slot s : ${t} = Other`, (d) => pick(d, "SlotDef").type],
    [
      "a fn parameter",
      (t) => `fn f(x: ${t}) -> Int = 1`,
      (d) => defined(pick(d, "FnDef").params[0], "a parameter").type,
    ],
    [
      "a fn result",
      (t) => `fn f(x: Int) -> ${t} = Other`,
      (d) => defined(pick(d, "FnDef").ret, "a result"),
    ],
    ["a record field", (t) => `type R = {t: ${t}}`, (d) => field(pick(d, "TypeDef").body)],
    ["a type argument", (t) => `slot s : Option(${t}) = None`, (d) => arg(pick(d, "SlotDef").type)],
    [
      "an effect's in=",
      (t) =>
        `effect e cap=log.write in=${t} out=Result(Unit, Text) map-request={level: "info", message: "m"}`,
      (d) => pick(d, "EffectDef").inType,
    ],
  ];

  it.each(POSITIONS)("is a variant in a union written as %s", (_, write, typeAt) => {
    expect(typeAt(defOf(write("Time | Other")))).toMatchObject({
      kind: "TypeUnion",
      variants: [
        { name: "Time", payloads: [] },
        { name: "Other", payloads: [] },
      ],
    });
  });

  it.each(POSITIONS)("stays the primitive written alone as %s", (_, write, typeAt) => {
    expect(typeAt(defOf(write("Time")))).toMatchObject({ kind: "TypePrim", name: "Time" });
  });

  it.each([
    ["a record", `type V = A | {x: Int}`, 14, /not a record/],
    ["a record, first", `type V = {x: Int} | A`, 10, /not a record/],
    ["a nominal type", `type V = A | nominal Int`, 14, /not a `nominal` type/],
    ["a refinement", `type V = A | B where nonempty`, 14, /not a refinement/],
  ])("is refused as %s, saying what the alternative is", (_label, src, col, why) => {
    expect(() => parse(lex(src))).toThrow(
      /Unsupported variant form: a variant is a name, optionally with a payload/,
    );
    expect(() => parse(lex(src))).toThrow(why);
    expect(() => parse(lex(src))).toThrow(new RegExp(`at 1:${col}:`));
  });
});
