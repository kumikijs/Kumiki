import { codegen, compile, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_CALLS,
  BUILTIN_MEMBERS,
  type BuiltinArity,
  QUALIFIED_BUILTIN_CALLS,
  QUALIFIED_CALL_NAMESPACES,
  TYPE_MEMBER_CALLS,
  UNIMPLEMENTED_CALLS,
  UNQUALIFIED_BUILTIN_CALLS,
} from "../src/builtin-calls.ts";
import { fnVar } from "../src/codegen/context.ts";
import { checkSource, codesOf, messagesOf, posOf } from "./helpers/diagnostics.ts";
import { compileOrFail, fnLowering } from "./helpers/module.ts";
import { initCalling, withApp } from "./helpers/programs.ts";

function inReducer(expr: string): string {
  return `slot a : Int = 0
slot t : Text = ""
fn double(x: Int) -> Int = x * 2
reducer r on=ui.click(B) do= ${expr}
tile B = button(text="b")
tile App = column(B, text(a.show), text(t))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
type Probe = Text
slot upload : Option(File) = None
`;
}

const inFn = (callSite: string): string => `slot a : Int = 0
slot upload : Option(File) = None
fn probe(picked: File) -> Int = [${callSite}].length
tile App = column(when(upload.is-some, text(probe(upload.get))))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
type Probe = Text
`;

const loweringOf = (callSite: string): string => fnLowering(inFn(callSite));

describe("E0116 undef-call", () => {
  it("reports a misspelled call to a user fn", () => {
    expect(checkSource(inReducer("a := doubel(a)"))).toEqual([
      {
        code: "E0116",
        kind: "undef-call",
        message: 'Call to undefined function "doubel"',
        pos: { line: 4, col: 35 },
      },
    ]);
  });

  it("reports a misspelled qualified builtin", () => {
    expect(codesOf(inReducer("t := Decoder.Jsonn(Text)"))).toEqual(["E0116"]);
  });

  it("accepts a declared fn", () => {
    expect(codesOf(inReducer("a := double(a)"))).toEqual([]);
  });

  it("accepts a type member on a qualifier that names a type", () => {
    for (const member of TYPE_MEMBER_CALLS.keys()) {
      const arg = member === "fresh" ? "" : "t";
      expect(codesOf(inReducer(`t := Probe.${member}(${arg}).show`)), member).toEqual([]);
    }
  });

  it("rejects an unknown member on a capitalised qualifier", () => {
    expect(codesOf(inReducer("t := Whatever.frish()"))).toEqual(["E0116"]);
  });

  it("still walks the arguments", () => {
    expect(codesOf(inReducer("a := doubel(missing)")).sort()).toEqual(["E0103", "E0116"]);
  });
});

// A `map-request` field other than `decode` is a position no declared type judges, so a
// capitalised name there is decided by its own resolution alone. `Status` is declared below
// its first use.
function inRequest(request: string, answer = request.includes("decode") ? "Text" : "Unit"): string {
  return `slot s : Status = Idle
effect load cap=http.post in=Unit out=Result(${answer}, HttpError) map-request=${request}
reducer go on=ui.click(B) do= emit load()
tile B = button(text="b")
tile App = column(B, text(s.show))
app A caps=[http.post] routes={"/" -> App, "/404" -> App} init=[]
type Status = Idle | Busy
`;
}

// A `let` in a reducer body: the other position no declared type judges.
function inLet(expr: string): string {
  return `slot t : Text = ""
reducer go on=ui.click(B) do= let v = ${expr}
    t := "x"
tile B = button(text="b")
tile App = column(B, text(t))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
type Status = Idle | Busy
type Load(T) = Waiting | Loaded(T)
type Cents = nominal Int
`;
}

describe("E0116 undef-variant / undef-qualifier", () => {
  it.each([
    {
      name: "a tag no type declares",
      request: '{url: "/x", body: Nonsense}',
      at: "Nonsense",
      kind: "undef-variant",
      message: 'Reference to undefined variant "Nonsense"',
    },
    {
      name: "the qualifier of a bare member when the qualifier names nothing",
      request: '{url: "/x", body: Decodr.None}',
      at: "Decodr.None",
      kind: "undef-qualifier",
      message:
        'Reference to undefined qualifier "Decodr" in "Decodr.None" — did you mean "Decoder"?',
    },
  ])("reports $name", ({ request, at, kind, message }) => {
    const src = inRequest(request);
    expect(checkSource(src)).toEqual([{ code: "E0116", kind, message, pos: posOf(src, at) }]);
  });

  it.each(["Nonsense", "Decodr.None"])("refuses to build %s", (expr) => {
    expect(compile(inFn(expr), { runtimeSpecifier: "./runtime.js" })).toMatchObject({
      kind: "fail",
      errors: [{ code: "E0116" }],
    });
  });

  it.each([
    ["Idel", 'Reference to undefined variant "Idel" — did you mean "Idle"?'],
    ["Loadd(1)", 'Reference to undefined variant "Loadd" — did you mean "Loaded"?'],
    ["Som(1)", 'Reference to undefined variant "Som" — did you mean "Some"?'],
    ['Jsn({"a": 1})', 'Reference to undefined variant "Jsn" — did you mean "Json"?'],
    ["Idel.show", 'Reference to undefined qualifier "Idel" in "Idel.show" — did you mean "Idle"?'],
  ])("suggests the closest declared or built-in name for %s", (expr, message) => {
    expect(messagesOf(inLet(expr))).toEqual([message]);
  });

  // A nominal has no construction form, so `Cents(1)` is a variant record where
  // a number belongs, and a `Map(Cents, …)` keyed by it never meets `1`.
  it.each([
    ["Cents(1)", "Cents"],
    ["Status", "Status"],
  ])("reports a type's name written as a constructor: %s", (expr, name) => {
    expect(messagesOf(inLet(expr))).toEqual([`Reference to undefined variant "${name}"`]);
  });

  it("accepts every tag a type declares, wherever the type is written", () => {
    // Every `let` is a position no type judges, so only the tag's own resolution
    // stands between it and a report.
    const src = `slot inline : Red | Green = Red
slot rec : {mode: On | Off} = {mode: Off}
slot t : Text = ""
reducer go on=ui.click(B) do= let a = Busy
    let b = Loaded(1)
    let c = Green
    let d = On
    let e = Some(1)
    let f = None
    let g = Ok(1)
    let h = Err("x")
    let i = TextV("x")
    let j = Idle.show
    let k = Time.now
    t := match a with | Idle -> "i" | Busy -> "b"
tile B = button(text="b")
tile App = column(B, text(t))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
type Status = Idle | Busy
type Load(T) = Waiting | Loaded(T)
`;
    expect(codesOf(src)).toEqual([]);
  });

  it.each([
    'Json({"a": 1})',
    'Form({"a": "b"})',
    'Multipart({"a": TextV("b")})',
    'Text("t")',
    'Bytes(Bytes.from-text("b"))',
    "Empty",
  ])("accepts the HttpBody variant %s as a request body", (body) => {
    expect(codesOf(inRequest(`{url: "/x", body: ${body}, decode: Decoder.Text}`))).toEqual([]);
  });

  it.each([
    "Status",
    "Map(Text, Status)",
    "{id: Text, s: Status}",
    "List(Text)",
  ])("reads the argument of Decoder.Json(%s) as the type it spells", (type) => {
    expect(codesOf(inRequest(`{url: "/x", decode: Decoder.Json(${type})}`, type))).toEqual([]);
  });

  // A union names the tags the position takes, so its report is the more precise one; a type
  // that is no union names none, so the tag is the undefined variant there. Either way a second
  // report at the same name would be one mistake reported twice.
  it.each([
    ["slot s : Status = Zork", "E0216"],
    ["slot n : Int = Zork", "E0116"],
    ["reducer r on=app.start do= emit save(Zork)", "E0216"],
  ])("reports the tag in %s once, as %s", (defs, code) => {
    const src = `${defs}
effect save cap=storage.write in=Status out=Result(Unit, Text) map-request={key: "k", value: $1}
tile App = column(text("a"))
app A caps=[storage.write] routes={"/" -> App, "/404" -> App} init=[]
type Status = Idle | Busy
`;
    expect(codesOf(src)).toEqual([code]);
  });

  it("leaves a capitalised reducer named by confirm to the reducer-name report", () => {
    const src = `slot n : Int = 0
reducer Yes on=app.start do= n := 1
reducer no on=app.start do= n := 2
reducer ask on=ui.click(B) do= emit confirm({title: "sure?", onYes: Yes, onNo: no})
tile B = button(text="ask")
tile App = column(B, text(n.show))
app A caps=[notification.show] routes={"/" -> App, "/404" -> App} init=[]
`;
    expect(codesOf(src)).toEqual(["E0202"]);
  });
});

describe("E0213 call-arity-mismatch", () => {
  it("reports too many arguments to a declared fn", () => {
    expect(checkSource(inReducer("a := double(a, a)"))).toEqual([
      {
        code: "E0213",
        kind: "call-arity-mismatch",
        message: 'Function "double" expects 1 argument(s) but got 2',
        pos: { line: 4, col: 35 },
      },
    ]);
  });

  it("reports too few", () => {
    expect(codesOf(inReducer("a := double()"))).toEqual(["E0213"]);
  });

  it("says nothing when the count matches", () => {
    expect(codesOf(inReducer("a := double(a)"))).toEqual([]);
  });

  it("applies to built-in calls too", () => {
    expect(codesOf(inReducer("a := Duration.s()"))).toEqual(["E0213"]);
    expect(codesOf(inReducer('a := Duration.s(1, 2, "x")'))).toEqual(["E0213"]);
  });

  it("says how many, and where", () => {
    expect(checkSource(inReducer("a := Duration.s()"))).toEqual([
      {
        code: "E0213",
        kind: "call-arity-mismatch",
        message: 'Function "Duration.s" expects 1 argument(s) but got 0',
        pos: { line: 4, col: 35 },
      },
    ]);
  });

  it("counts a template and calls the rest of `fmt` optional", () => {
    expect(codesOf(inReducer('t := fmt("nothing to fill")'))).toEqual([]);
    expect(codesOf(inReducer('t := fmt("{0} {1}", a, a)'))).toEqual([]);
    expect(checkSource(inReducer("t := fmt()"))).toEqual([
      {
        code: "E0213",
        kind: "call-arity-mismatch",
        message: 'Function "fmt" expects at least 1 argument(s) but got 0',
        pos: { line: 4, col: 35 },
      },
    ]);
  });
});

describe("W0214 fmt-placeholder-argument-mismatch", () => {
  it("reports a placeholder the arguments do not reach", () => {
    expect(checkSource(inReducer('t := fmt("{0} {1}", a)'))).toEqual([
      {
        code: "W0214",
        kind: "fmt-placeholder-argument-mismatch",
        message: "fmt template and arguments disagree: {1} has no argument",
        pos: { line: 4, col: 35 },
        severity: "warning",
      },
    ]);
  });

  it("reports an argument no placeholder names", () => {
    expect(checkSource(inReducer('t := fmt("{0}", a, a)'))).toEqual([
      {
        code: "W0214",
        kind: "fmt-placeholder-argument-mismatch",
        message: "fmt template and arguments disagree: argument 3 is named by no placeholder",
        pos: { line: 4, col: 35 },
        severity: "warning",
      },
    ]);
  });

  it("says both halves in one warning when a call is wrong in both directions", () => {
    expect(checkSource(inReducer('t := fmt("{1}", a)')).map((e) => e.message)).toEqual([
      "fmt template and arguments disagree: {1} has no argument; argument 2 is named by no placeholder",
    ]);
  });

  it("is silent on a call that agrees, in any order and with repeats", () => {
    expect(codesOf(inReducer('t := fmt("{1} {0} {1}", a, a)'))).toEqual([]);
    expect(codesOf(inReducer('t := fmt("{0}{01}", a, a)'))).toEqual([]);
  });

  it("says nothing about a template it cannot count", () => {
    expect(codesOf(inReducer("t := fmt(t, a, a)"))).toEqual([]);
    expect(codesOf(inReducer('t := fmt(t + "{0}", a, a)'))).toEqual([]);
  });

  it("leaves a call with no template to E0213, which is fatal", () => {
    expect(codesOf(inReducer("t := fmt()"))).toEqual(["E0213"]);
  });
});

describe("E0802 unimplemented-function", () => {
  it("reports `trace`, which the spec documents and codegen does not lower", () => {
    expect(checkSource(inReducer('a := trace("a", a + 1)'))).toEqual([
      {
        code: "E0802",
        kind: "unimplemented-function",
        message: 'Function "trace" is documented but not implemented by the runtime',
        pos: { line: 4, col: 35 },
      },
    ]);
  });

  it("says nothing when the program declares a `fn` of that name", () => {
    const src = `slot a : Int = 0
fn trace(x: Int) -> Int = x + 1
reducer r on=ui.click(B) do= a := trace(a)
tile B = button(text="b")
tile App = column(B, text(a.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;
    expect(checkSource(src)).toEqual([]);
    const result = compile(src, { runtimeSpecifier: "./runtime.js" });
    expect(result.kind).toBe("ok");
  });
});

describe("run-reducer is legal only where it lowers", () => {
  it("is rejected in an ordinary reducer", () => {
    expect(codesOf(inReducer('t := run-reducer("inc").show'))).toEqual(["E0116"]);
  });

  it("still resolves inside a property-test invariant", () => {
    const src = `slot count : Int = 0
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="b")
tile App = column(B, text(count.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test round-trips =
    property-test
        for-all   = {count: Int}
        given     = {slots: {count: count}, event: {type: ui.click, target: B}}
        invariant = run-reducer(inc).slots.count == count + 1
`;
    expect(checkSource(src)).toEqual([]);
  });
});

// Generated from the table the checker and codegen both decide by, so a builtin added to it is
// held to this without a line here.
describe("a declared fn wins over a builtin of its name", () => {
  const NAMES = [...UNQUALIFIED_BUILTIN_CALLS, ...UNIMPLEMENTED_CALLS];
  const isKeyword = (name: string) => lex(name)[0]?.kind === "kw";

  // Two `Int`s to an `Int` is no builtin's signature, so a call checked or lowered as the builtin
  // cannot pass for the fn's.
  const declaring = (name: string) => `slot a : Int = 0
slot b : Int = 0
slot xs : List(Int) = [1, 2]
fn ${name}(x: Int, y: Int) -> Int = x + y
fn viaFn(x: Int) -> Int = ${name}(x, 10)
reducer r on=ui.click(B) do=
  a := ${name}(a, 1)
  b := xs.fold(0, ${name})
tile B = button(text="b")
tile App = column(B, text(${name}(a, 2).show), text(viaFn(b).show))
tile Missing = text("missing")
app A caps=[] routes={"/" -> App, "/404" -> Missing} init=[]
test r-adds =
    reducer-test r
        given  = {slots: {a: ${name}(0, 0), b: 0, xs: [1]}, event: {type: ui.click, target: B}}
        expect = {slots: {a: ${name}(0, 1), b: 1}, effects: []}
test holds =
    property-test
        for-all   = {n: Int}
        given     = {slots: {a: n}, event: {type: ui.click, target: B}}
        invariant = ${name}(n, 0) >= n
`;

  const OWN = "plus";

  // Codegen alone, so the lowering is asserted whatever the checker says.
  const emit = (name: string, src = declaring(name)) =>
    codegen(parse(lex(src)), { runtimeSpecifier: "./runtime.js", includeTests: true }).js;

  it("is a program the checker accepts under a name no builtin has", () => {
    expect(checkSource(declaring(OWN))).toEqual([]);
  });

  it("reaches every name but the one the lexer reserves", () => {
    expect(NAMES.filter(isKeyword)).toEqual(["now"]);
    expect(() => parse(lex(declaring("now")))).toThrow(
      "Expected a name, got `now`, a reserved word",
    );
  });

  const DECLARABLE = NAMES.filter((n) => !isKeyword(n));

  it.each(DECLARABLE)("checks a call to fn %s against the fn's signature", (name) => {
    expect(checkSource(declaring(name))).toEqual([]);
  });

  // The same fn called the way no `(Int, Int) -> Int` accepts, so an empty answer cannot pass for
  // a call checked against the fn: only its signature explains each diagnostic.
  const misCalling = (name: string, call: string) => `slot a : Int = 0
fn ${name}(x: Int, y: Int) -> Int = x + y
reducer r on=ui.click(B) do= a := ${call}
tile B = button(text="b")
tile App = column(B, text(a.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

  it.each(DECLARABLE)("reports a call to fn %s with one argument by the fn's arity", (name) => {
    const found = checkSource(misCalling(name, `${name}(1)`));
    expect(found.map((e) => `${e.code} ${e.message}`)).toEqual([
      `E0213 Function "${name}" expects 2 argument(s) but got 1`,
    ]);
  });

  it.each(DECLARABLE)("reports a Text argument to fn %s by the fn's parameter type", (name) => {
    expect(codesOf(misCalling(name, `${name}("x", 1)`))).toEqual(["E0201"]);
  });

  it("gives a call to a declared fn fmt no W0214", () => {
    const calling = (fn: string) => `slot t : Text = ""
${fn}
reducer r on=ui.click(B) do= t := fmt("{1}", 1)
tile B = button(text="b")
tile App = column(B, text(t))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;
    expect(codesOf(calling(""))).toEqual(["W0214"]);
    expect(checkSource(calling("fn fmt(t: Text, n: Int) -> Text = t + n.show"))).toEqual([]);
  });

  it("leaves the chained `.run-reducer(r)` no builtin once a fn has the name", () => {
    const src = `fn run-reducer(x: Int) -> Int = x + 1
slot count : Int = 0
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="b")
tile App = column(B, text(count.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test chain =
    property-test
        for-all   = {n: Int}
        given     = {slots: {count: n}, event: {type: ui.click, target: B}}
        invariant = run-reducer(n).run-reducer(inc).slots.count >= 0
`;
    expect(checkSource(src).map((e) => `${e.code} ${e.message}`)).toEqual([
      'E0801 There is no method ".run-reducer"',
      'E0103 Reference to undefined name "inc"',
    ]);
    expect(emit("run-reducer", src)).toContain('reducers: { total: ["inc"], used: [] }');
  });

  it.each(DECLARABLE)("lowers every call to fn %s to the fn", (name) => {
    expect(emit(name).replaceAll(`${fnVar(name)}(`, `${fnVar(OWN)}(`)).toBe(emit(OWN));
  });

  it("leaves the reducer statement `panic(message)` the builtin", () => {
    const src = `slot t : Text = ""
fn panic(x: Text) -> Text = "soft " + x
reducer r on=ui.click(B) do=
  t := panic("expr")
  panic("stmt")
tile B = button(text="b")
tile App = column(B, text(t))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;
    expect(checkSource(src)).toEqual([]);
    const js = emit("panic", src);
    expect(js).toContain('_next["t"] = _fn_panic("expr");');
    expect(js).toContain('_s.panic("stmt");');
    expect(js).not.toContain('_s.panic("expr")');
  });

  it("leaves run-reducer the builtin where no fn has the name", () => {
    const src = `slot count : Int = 0
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="b")
tile App = column(B, text(count.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test holds =
    property-test
        for-all   = {n: Int}
        given     = {slots: {count: n}, event: {type: ui.click, target: B}}
        invariant = run-reducer(inc).slots.count == n + 1
`;
    expect(checkSource(src)).toEqual([]);
    const js = emit("run-reducer", src);
    expect(js).toContain('_s.runReducerStep(App, _init, "inc", _event)');
    expect(js).toContain('reducers: { total: ["inc"], used: ["inc"] }');
  });

  it("counts no reducer as run by a property-test call to fn run-reducer", () => {
    // Called as the fn, `inc` is the for-all value of that name, and no reducer runs.
    const src = `slot count : Int = 0
fn run-reducer(x: Int) -> Int = x + 1
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="b")
tile App = column(B, text(count.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test holds =
    property-test
        for-all   = {inc: Int}
        given     = {slots: {count: inc}, event: {type: ui.click, target: B}}
        invariant = run-reducer(inc) == inc + 1
`;
    expect(checkSource(src)).toEqual([]);
    expect(emit("run-reducer", src)).toContain('reducers: { total: ["inc"], used: [] }');
  });
});

describe("prefers-dark", () => {
  const DARK_MODE = `slot themeName : Text = "Light"
reducer initTheme on=app.start do= themeName := if prefers-dark() then "Dark" else "Light"
tile App = column(text(themeName))
theme Light = { colors: { bg: "#fff" } }
theme Dark  = { colors: { bg: "#000" } }
app A caps=[] routes={"/" -> App, "/404" -> App} init=[] theme=Light
`;

  it("typechecks the dark-mode reducer from the style spec", () => {
    expect(checkSource(DARK_MODE)).toEqual([]);
  });

  it("lowers to the runtime helper rather than an undefined global", () => {
    const js = compileOrFail(DARK_MODE);
    expect(js).toContain("_s.prefersDark()");
    expect(js).not.toContain("prefers_dark(");
  });
});

describe("app.init entries are validated like an emit", () => {
  const app = (init: string, caps = "storage.read") => initCalling(init, { caps });

  it("accepts a declared effect", () => {
    expect(codesOf(app('load("k")'))).toEqual([]);
  });

  it("reports an undefined one as E0104, not as a missing function", () => {
    expect(codesOf(app('looad("k")'))).toEqual(["E0104"]);
  });

  it("accepts the built-in effects, which are not in the effect table", () => {
    expect(
      codesOf(app('toast({kind: "info", text: "hello"})', "storage.read, notification.show")),
    ).toEqual([]);
  });

  it("holds a built-in effect to its capability too", () => {
    expect(codesOf(app('toast({kind: "info", text: "hello"})'))).toEqual(["E0301"]);
  });

  it("holds a built-in effect's argument to its in= too", () => {
    expect(codesOf(app('navigate("/x")', "nav.push"))).toEqual(["E0202"]);
    expect(codesOf(app("toast()", "notification.show"))).toEqual(["E0213"]);
    expect(codesOf(app('navigate({path: "/"})', "nav.push"))).toEqual([]);
  });

  it("reports a capability the app does not declare", () => {
    expect(codesOf(app('load("k")', ""))).toEqual(["E0301"]);
  });

  it("rejects a qualified callee, which names no effect at all", () => {
    expect(codesOf(app("Duration.ms(5)"))).toEqual(["E0104"]);
  });

  it("rejects an entry that is not a call", () => {
    expect(checkSource(app("got"))).toEqual([
      {
        code: "E0104",
        kind: "init-not-effect-call",
        message: "app.init entries must be effect calls",
        pos: { line: 5, col: 68 },
      },
    ]);
  });
});

describe("the checker accepts exactly what codegen lowers", () => {
  const CALL_SITE: Record<string, string> = {
    now: "now",
    random: "random()",
    fmt: 'fmt("{0}", 1)',
    panic: 'panic("x")',
    "file-url": "file-url(picked)",
    "prefers-dark": "prefers-dark()",
    "EffectId.none": "EffectId.none",
    "Decoder.Json": "Decoder.Json(Text)",
    "Decoder.Text": "Decoder.Text()",
    "Decoder.Bytes": "Decoder.Bytes()",
    "Decoder.None": "Decoder.None()",
    "Decoder.Response": "Decoder.Response(Decoder.Text)",
    "Decoder.Event": "Decoder.Event(Decoder.Text)",
    "Bytes.from-text": 'Bytes.from-text("x")',
    "Bytes.from-base64": 'Bytes.from-base64("x")',
    "Bytes.from-bytes": "Bytes.from-bytes([1])",
  };

  const named = [...BUILTIN_CALLS.keys(), ...QUALIFIED_BUILTIN_CALLS.keys()];

  it("has a call site for every builtin in the tables", () => {
    const missing = named.filter((n) => !CALL_SITE[n] && !n.startsWith("Duration."));
    expect(missing).toEqual([]);
  });

  it("covers the whole of both name tables, not a subset", () => {
    expect(named.length).toBe(BUILTIN_CALLS.size + QUALIFIED_BUILTIN_CALLS.size);
    expect([...TYPE_MEMBER_CALLS.keys()].some((m) => named.includes(m))).toBe(false);
  });

  for (const name of named) {
    const site = CALL_SITE[name] ?? `${name}(1)`;
    it(`${name} does not lower to the user-fn fallback`, () => {
      const body = loweringOf(site);
      expect(body, `${name} fell through to the fallback`).not.toContain(`${fnVar(name)}(`);
    });
  }

  it("multiplies by the unit it names", () => {
    const MILLISECONDS: Record<string, string> = {
      "Duration.ms": "(2)",
      "Duration.s": "((2) * 1000)",
      "Duration.m": "((2) * 60000)",
      "Duration.min": "((2) * 60000)",
      "Duration.h": "((2) * 3600000)",
      "Duration.d": "((2) * 86400000)",
      "Duration.days": "((2) * 86400000)",
    };
    for (const [name, js] of Object.entries(MILLISECONDS)) {
      expect(loweringOf(`${name}(2)`), name).toContain(js);
    }
    expect(Object.keys(MILLISECONDS).sort()).toEqual(
      [...QUALIFIED_BUILTIN_CALLS.keys()].filter((n) => n.startsWith("Duration.")).sort(),
    );
  });

  it("a name codegen has no lowering for is not in the tables", () => {
    for (const name of UNIMPLEMENTED_CALLS) {
      expect(BUILTIN_CALLS.has(name)).toBe(false);
      expect(QUALIFIED_BUILTIN_CALLS.has(name)).toBe(false);
    }
  });
});

describe("a qualified stdlib member is read the same way without its parentheses", () => {
  const SENTINEL: Record<string, string> = {
    "Decoder.Text": '"text"',
    "Decoder.Bytes": '"bytes"',
    "Decoder.None": '"none"',
    "EffectId.none": '""',
  };

  it("pins the lowering of every member the parser reads bare, and nothing stale", () => {
    const listed = new Set(Object.keys(SENTINEL));
    const inNamespace = (n: string) => QUALIFIED_CALL_NAMESPACES.has(n.slice(0, n.indexOf(".")));
    for (const [name, arity] of QUALIFIED_BUILTIN_CALLS) {
      if (!inNamespace(name) || arity.min > 0) continue;
      expect(listed.has(name), name).toBe(true);
    }
    // Nothing stale: every sentinel names a member of a listed namespace.
    for (const name of listed) {
      expect(inNamespace(name) && QUALIFIED_BUILTIN_CALLS.has(name), name).toBe(true);
    }
  });

  it("holds the qualifiers of the qualified builtins, and only those", () => {
    const qualifierOf = (n: string) => n.slice(0, n.indexOf("."));
    const declared = new Set([...QUALIFIED_BUILTIN_CALLS.keys()].map(qualifierOf));
    expect([...QUALIFIED_CALL_NAMESPACES].sort()).toEqual([...declared].sort());
  });

  it("reads a member that takes an argument, written bare, as a call with none", () => {
    for (const [name, arity] of QUALIFIED_BUILTIN_CALLS) {
      if (arity.min === 0) continue;
      // Bound by a `let`, not shown: rendering a `Decoder` is E0204 of its own.
      expect(codesOf(inLet(name)), name).toEqual(["E0213"]);
    }
  });

  it("gives the bare spelling the sentence and the position of the written one", () => {
    const bare = checkSource(inReducer("t := (Duration.s).show"));
    expect(bare).toEqual([
      {
        code: "E0213",
        kind: "call-arity-mismatch",
        message: 'Function "Duration.s" expects 1 argument(s) but got 0',
        pos: { line: 4, col: 36 },
      },
    ]);
    expect(checkSource(inReducer("t := (Duration.s()).show"))).toEqual(bare);
    expect(checkSource(inReducer("t := (Duration.nope).show"))).toEqual([
      {
        code: "E0116",
        kind: "undef-call",
        message: 'Call to undefined function "Duration.nope"',
        pos: { line: 4, col: 36 },
      },
    ]);
  });

  it("reports it in a fn body too, where it used to compile", () => {
    expect(codesOf(inFn("Duration.s"))).toEqual(["E0213"]);
    expect(codesOf(inFn("Duration.nope"))).toEqual(["E0116"]);
  });

  it("reads a keyword member the same way, in either spelling", () => {
    for (const where of ["Decoder.if", "Duration.if", "Bytes.if", "Time.if"]) {
      expect(codesOf(inReducer(`t := (${where}).show`)), where).toEqual(["E0116"]);
    }
    expect(codesOf(inReducer("t := (Decoder.if(a)).show"))).toEqual(["E0116"]);
  });

  it("leaves a listed name usable as a value and as a pattern", () => {
    const src = `type Span = Duration | Instant
slot p : Span = Duration
slot t : Text = ""
reducer flip on=ui.click(B) do= t := match p with | Duration -> "d" | Instant -> "i"
tile B = button(text="b")
tile App = column(B, text(t))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;
    expect(codesOf(src)).toEqual([]);
  });

  it("reports a bare member the namespace does not declare by name", () => {
    expect(codesOf(inReducer("t := (Duration.nope).show"))).toEqual(["E0116"]);
    expect(codesOf(inReducer("t := (Bytes.from-json).show"))).toEqual(["E0116"]);
  });

  it("a member of a listed namespace is only what the table lists", () => {
    for (const namespace of QUALIFIED_CALL_NAMESPACES) {
      for (const member of TYPE_MEMBER_CALLS.keys()) {
        const where = `${namespace}.${member}`;
        expect(codesOf(inReducer(`t := (${where}).show`)), where).toEqual(["E0116"]);
        expect(codesOf(inReducer(`t := (${where}()).show`)), `${where}()`).toEqual(["E0116"]);
      }
    }
  });

  it("still accepts a type member that was given its argument", () => {
    expect(codesOf(inReducer("t := EffectId.show(a)"))).toEqual([]);
  });

  for (const [name, sentinel] of Object.entries(SENTINEL)) {
    it(`${name} lowers to ${sentinel} with no parentheses`, () => {
      const body = loweringOf(name);
      expect(body).toContain(`[${sentinel}]`);
      expect(body).not.toContain("_tag:");
    });

    it(`${name} lowers the same way written as a call`, () => {
      expect(loweringOf(`${name}()`)).toContain(`[${sentinel}]`);
    });
  }

  it("the constant that carries a payload type is an argument short without it", () => {
    expect(codesOf(inLet("Decoder.Json"))).toEqual(["E0213"]);
    expect(codesOf(inLet("Decoder.Json(Text)"))).toEqual([]);
  });

  it("reports a misspelt member of a listed namespace", () => {
    expect(codesOf(inReducer("t := (Decoder.Nope).show"))).toEqual(["E0116"]);
    expect(codesOf(inReducer("t := (EffectId.nope).show"))).toEqual(["E0116"]);
  });

  it("still reports one written with parentheses", () => {
    expect(codesOf(inReducer("t := (Decoder.Nope(Text)).show"))).toEqual(["E0116"]);
  });

  it("accepts the constants themselves", () => {
    expect(codesOf(inLet("Decoder.None"))).toEqual([]);
    expect(codesOf(inReducer("a := [EffectId.none].length"))).toEqual([]);
  });
});

describe("`Time.now` is the builtin `now`", () => {
  // Asserted against what the bare keyword gets, never against a copy of it.
  const SPELLINGS = ["Time.now", "Time.now()"];

  const EVERYWHERE = `slot at : Time = NOW
fn later(t: Time) -> Time = NOW.plus(Duration.s(1))
reducer stamp on=ui.click(B) do= at := NOW
tile B = button(text="b")
tile App = column(B, text(NOW.format("yyyy")), text(later(at).show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test stamps =
    reducer-test stamp
        given  = {slots: {at: NOW}, event: {type: ui.click, target: B}}
        expect = {slots: {}}
`;

  const moduleWith = (spelling: string): string =>
    compileOrFail(EVERYWHERE.replaceAll("NOW", spelling), {
      runtimeSpecifier: "./runtime.js",
      includeTests: true,
    });

  it("lowers to the module `now` lowers to, in a slot, fn, reducer, tile and test", () => {
    // Codegen embeds no source positions, so a byte-identical module is "the same builtin" in
    // every position at once, the environment read the runtime journals included. Each position's
    // lowering is looked for, so the comparison cannot hold vacuously.
    const bare = moduleWith("now");
    const POSITIONS = [
      "function _fn_later(t) { return ((_s.now())",
      '"at": { ..._s.slotInitial("at", () => (_s.now())) }',
      '_next["at"] = _s.now();',
      '_s.formatTime(_s.now(), "yyyy")',
      '{ "at": _s.now() }',
    ];
    for (const lowered of POSITIONS) expect(bare, lowered).toContain(lowered);
    // The tile is emitted once per route that mounts `App` and once more for the tests.
    expect(bare.match(/_s\.now\(\)/g)?.length).toBe(7);
    for (const spelling of SPELLINGS) expect(moduleWith(spelling), spelling).toBe(bare);
  });

  it("is a Time, refused where a Bool is declared in the sentence `now` gets", () => {
    const flag = (body: string) =>
      checkSource(`fn flag() -> Bool = ${body}
tile App = column(text(flag().show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`);
    const bare = flag("now");
    expect(bare).toEqual([
      {
        code: "E0201",
        kind: "type-mismatch",
        message: "Expected Bool but got Time",
        pos: { line: 1, col: 21 },
      },
    ]);
    for (const spelling of SPELLINGS) expect(flag(spelling), spelling).toEqual(bare);
  });

  it.each(SPELLINGS)("%s is a Time where one is declared, with Time's members", (spelling) => {
    expect(codesOf(inReducer(`t := ${spelling}.plus(Duration.s(1)).format("yyyy")`))).toEqual([]);
  });

  it("takes no argument, as `now` takes none", () => {
    expect(checkSource(inReducer("t := Time.now(1).show"))).toEqual([
      {
        code: "E0213",
        kind: "call-arity-mismatch",
        message: 'Function "now" expects 0 argument(s) but got 1',
        pos: { line: 4, col: 35 },
      },
    ]);
  });

  it("reads a member Time does not have as a call to nothing, in either spelling", () => {
    const bare = checkSource(inReducer("t := (Time.nope).show"));
    expect(bare).toEqual([
      {
        code: "E0116",
        kind: "undef-call",
        message: 'Call to undefined function "Time.nope"',
        pos: { line: 4, col: 36 },
      },
    ]);
    expect(checkSource(inReducer("t := (Time.nope()).show"))).toEqual(bare);
  });

  const BARE_TYPE_MEMBERS: [string, string][] = [
    ["parse", "E0213"],
    ["from-json", "E0213"],
    ["show", "E0213"],
    ["fresh", "E0802"],
  ];

  it("covers every type member", () => {
    expect(BARE_TYPE_MEMBERS.map(([m]) => m).sort()).toEqual([...TYPE_MEMBER_CALLS.keys()].sort());
  });

  it.each(
    BARE_TYPE_MEMBERS,
  )("reports a bare Time.%s as its called spelling (%s)", (member, code) => {
    const bare = checkSource(inReducer(`t := (Time.${member}).show`));
    expect(bare.map((e) => e.code)).toEqual([code]);
    expect(checkSource(inReducer(`t := (Time.${member}()).show`))).toEqual(bare);
  });

  it("keeps fresh and an argument-less parse / show as type members, which Decoder / EffectId / Duration / Bytes report as E0116", () => {
    expect(loweringOf('Time.parse("2026-08-14")')).toContain('_s.parseTime("2026-08-14")');
    expect(codesOf(inReducer("t := Time.show(a)"))).toEqual([]);
    expect(checkSource(inReducer("t := (Time.parse()).show"))[0]?.message).toBe(
      'Function "Time.parse" expects 1 argument(s) but got 0',
    );
  });

  it("is the spelling `Time`, not a type whose base is Time", () => {
    const src = `type Stamp = nominal Time
slot s : Stamp = Stamp.now()
tile App = column(text(s.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;
    expect(codesOf(src)).toEqual(["E0116"]);
  });
});

describe("a member written without parentheses on a type's name is its call with no arguments", () => {
  const program = (read: string) =>
    withApp(`type Stamp  = nominal Time
type Clock  = Time
type NoteId = nominal Text
type Mood   = Mood | Calm
type Shape  = Shape(Int) | Point
type Color  = Red | Green(Int)
type Box(T) = {v: T}
fn read(s: Stamp) -> Text = let m = ${read} in "x"
tile App = column(text("x"))`);
  const parenthesised = (read: string) => read.replace(/^\w+/, "($&)");
  const messagesOf = (read: string) => checkSource(program(read)).map((e) => e.message);

  it.each([
    ["Stamp.now", "E0116"],
    ["Clock.now", "E0116"],
    ["Stamp.yesterday", "E0116"],
    ["Text.length", "E0116"],
    ["Shape.nope", "E0116"],
    ["Stamp.show", "E0213"],
    ["Text.show", "E0213"],
    ["Shape.show", "E0213"],
    ["Int.parse", "E0213"],
    ["Stamp.parse", "E0213"],
    ["Stamp.fresh", "E0802"],
    ["NoteIdd.fresh", "E0117"],
    ["Calm.fresh", "E0117"],
    ["Box.show", "E0124"],
    ["List.show", "E0124"],
    ["List.length", "E0116"],
  ])("%s has the %s of its call", (bare, code) => {
    const called = checkSource(program(`${bare}()`));
    expect(called.map((e) => e.code)).toEqual([code]);
    expect(checkSource(program(bare))).toEqual(called);
    expect(messagesOf(parenthesised(bare))).toEqual(called.map((e) => e.message));
  });

  // With an argument list, a name that is both a type's and a tag's is the type.
  it.each([
    ["Stamp.now()", "E0116"],
    ["Stamp.nope(1)", "E0116"],
    ["Stamp.show()", "E0213"],
    ["Mood.show()", "E0213"],
    ["Shape.show()", "E0213"],
    ["Red.show(1)", "E0213"],
    ["Red.nope()", "E0801"],
    ['Red.parse("x")', "E0117"],
    ["Green.show()", "E0117"],
    ["Some.show()", "E0117"],
    ["Nope.x()", "E0116"],
  ])("%s has the same %s with its name in parentheses", (call, code) => {
    const reports = checkSource(program(call));
    expect(reports.map((e) => e.code)).toEqual([code]);
    expect(messagesOf(parenthesised(call))).toEqual(reports.map((e) => e.message));
  });

  it.each([
    ["NoteId.fresh", "NoteId.fresh()"],
    ["(NoteId).fresh", "NoteId.fresh()"],
    ["(NoteId).fresh()", "NoteId.fresh()"],
    ["(Time).now", "Time.now"],
    ["(Time).now()", "Time.now"],
    ["(EffectId).none", "EffectId.none"],
    ["(Duration).s(1)", "Duration.s(1)"],
    ["(Stamp).show(s)", "Stamp.show(s)"],
    ["NoteId.fresh.show", "NoteId.fresh().show"],
    ["(NoteId).fresh.show.length", "NoteId.fresh().show.length"],
    ["Time.now.show", "Time.now().show"],
    ["Red.show()", "Red.show"],
    ["(Red).show()", "Red.show"],
    ["None.is-none()", "(None).is-none()"],
    ["None.or(Some(1))", "(None).or(Some(1))"],
  ])("%s compiles to what %s does", (written, called) => {
    expect(compileOrFail(program(written))).toBe(compileOrFail(program(called)));
  });

  it.each([
    "Red.show",
    "Calm.show",
    "Mood.show",
    "Point.show",
    "None.is-none",
  ])("%s reads the value of the tag", (read) => {
    expect(codesOf(program(read))).toEqual([]);
  });

  it.each([
    "Green",
    "Some",
    "Ok",
    "Err",
  ])("holds %s to the payload its member is read from", (tag) => {
    expect(messagesOf(`${tag}.show`)).toEqual([`Variant "${tag}" carries 1 payload(s) but got 0`]);
  });

  it("reads Stamp() as a value, as it is without a member", () => {
    const message = 'Reference to undefined variant "Stamp"';
    for (const read of ["Stamp()", "Stamp().now"]) {
      expect(messagesOf(read), read).toEqual([message]);
    }
  });

  // Read as fields of nothing, both sides would be `undefined` and compare equal.
  it("reports it in a reducer-test's given and expect", () => {
    const src = `type Stamp = nominal Time
slot at : Stamp = Time.now
reducer touch on=ui.click(Touch) do= at := Time.now
tile Touch = button(text="touch")
tile App = column(Touch, text(at.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
test stamps =
    reducer-test touch
        given  = {slots: {at: Stamp.yesterday}, event: {type: ui.click, target: Touch}}
        expect = {slots: {at: Stamp.tomorrow}, effects: []}
`;
    expect(checkSource(src).map((e) => e.message)).toEqual([
      'Call to undefined function "Stamp.yesterday"',
      'Call to undefined function "Stamp.tomorrow"',
    ]);
  });
});

describe("every built-in is held to the count its lowering reads", () => {
  const TYPED_FILLER: Record<string, string> = {
    fmt: `"1"`,
    "file-url": "upload.get",
    parse: `"1"`,
    panic: `"1"`,
    "Bytes.from-text": `"1"`,
    "Bytes.from-base64": `"1"`,
    "Bytes.from-bytes": "[1]",
    "Decoder.Response": "Decoder.Text",
    "Decoder.Event": "Decoder.Text",
    "from-json": `"1"`,
  };
  const fillerOf = (name: string) => TYPED_FILLER[name] ?? "1";

  /** A type member resolves on any capitalised qualifier. */
  const QUALIFIER = "Probe";

  // `now` is a keyword and takes no parentheses, so its count is written through `Time.now`.
  const QUALIFIED_SPELLING = new Map(
    [...BUILTIN_MEMBERS].map(([written, builtin]) => [builtin, written]),
  );

  function callOf(name: string): (n: number) => string {
    const spelling = TYPE_MEMBER_CALLS.has(name)
      ? `${QUALIFIER}.${name}`
      : (QUALIFIED_SPELLING.get(name) ?? name);
    const filler = fillerOf(name);
    return (n) => `${spelling}(${Array.from({ length: n }, () => filler).join(", ")})`;
  }

  const ALL: [string, BuiltinArity][] = [
    ...BUILTIN_CALLS,
    ...QUALIFIED_BUILTIN_CALLS,
    ...TYPE_MEMBER_CALLS,
  ];

  it("covers all three tables", () => {
    expect(ALL.length).toBe(
      BUILTIN_CALLS.size + QUALIFIED_BUILTIN_CALLS.size + TYPE_MEMBER_CALLS.size,
    );
    expect([...QUALIFIED_SPELLING.keys()].every((n) => BUILTIN_CALLS.has(n))).toBe(true);
  });

  const EXPECTED: Record<string, string> = {
    now: "0",
    random: "0",
    "prefers-dark": "0",
    fmt: "1+",
    panic: "1",
    "file-url": "1",
    "EffectId.none": "0",
    "Duration.ms": "1",
    "Duration.s": "1",
    "Duration.m": "1",
    "Duration.min": "1",
    "Duration.h": "1",
    "Duration.d": "1",
    "Duration.days": "1",
    "Bytes.from-text": "1",
    "Bytes.from-base64": "1",
    "Bytes.from-bytes": "1",
    "Decoder.Json": "1",
    "Decoder.Text": "0",
    "Decoder.Bytes": "0",
    "Decoder.None": "0",
    "Decoder.Response": "1",
    "Decoder.Event": "1",
    fresh: "0",
    "from-json": "1",
    parse: "1",
    show: "1",
  };

  it("takes what the standard library says it takes", () => {
    const spelled = ([name, a]: [string, BuiltinArity]): [string, string] => [
      name,
      a.min === a.max ? `${a.min}` : `${a.min}+`,
    ];
    expect(Object.fromEntries(ALL.map(spelled))).toEqual(EXPECTED);
  });

  it("the keyword now takes no parentheses, so its count is checked through Time.now", () => {
    expect(codesOf(inReducer("t := now.show"))).toEqual([]);
    expect(() => parse(lex(inReducer("t := now(1).show")))).toThrow(
      "`now` is a value and takes no parentheses — write `now`",
    );
  });

  for (const [name, arity] of ALL) {
    const call = callOf(name);

    it(`${name} accepts ${arity.min}`, () => {
      expect(codesOf(inReducer(`a := [${call(arity.min)}].length`))).toEqual([]);
    });

    if (arity.min > 0) {
      it(`${name} reports one argument too few`, () => {
        expect(codesOf(inReducer(`a := [${call(arity.min - 1)}].length`))).toEqual(["E0213"]);
      });
    }

    if (Number.isFinite(arity.max)) {
      it(`${name} reports one argument too many`, () => {
        expect(codesOf(inReducer(`a := [${call(arity.max + 1)}].length`))).toEqual(["E0213"]);
      });
    }
  }
});

describe("codegen no longer supplies what the call omitted", () => {
  const src = (expr: string) => `slot a : Int = 0
slot t : Text = ""
reducer r on=ui.click(B) do= t := (${expr}).show
tile B = button(text="b")
tile App = column(B, text(a.show), text(t))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

  const emit = (source: string) =>
    codegen(parse(lex(source)), { runtimeSpecifier: "./runtime.js" });

  /** `Q.m()` for a qualified name, `Probe.m()` for a bare type member. */
  const spellingOf = (name: string) => (TYPE_MEMBER_CALLS.has(name) ? `Probe.${name}` : name);

  const REQUIRES_ONE = [...BUILTIN_CALLS, ...QUALIFIED_BUILTIN_CALLS, ...TYPE_MEMBER_CALLS]
    .filter(([, arity]) => arity.min > 0)
    .map(([name]) => name);

  for (const name of REQUIRES_ONE) {
    const expr = `${spellingOf(name)}()`;
    if (name === "Decoder.Json") {
      it(`${expr} lowers to its sentinel, which reads no argument to be missing`, () => {
        expect(emit(src(expr))).toBeTruthy();
      });
      continue;
    }
    it(`${expr} throws out of codegen instead of lowering`, () => {
      expect(() => emit(src(expr))).toThrow(/missing its argument/);
    });
  }

  it("says where, since that is all the author is given", () => {
    expect(() => emit(src("Duration.s()"))).toThrow(/Duration\.s\(\) at 3:36 is missing/);
  });

  it("compile() reports the diagnostic rather than throwing", () => {
    const result = compile(src("Duration.s()"), { runtimeSpecifier: "./runtime.js" });
    expect(result.kind).toBe("fail");
    expect(result.kind === "fail" && result.errors.map((e) => e.code)).toEqual(["E0213"]);
  });

  it("reaches an app.http field, which the checker used to walk past", () => {
    const inHttpField = `slot t : Text = ""
tile App = column(text(t))
app A caps=[http.get]
    routes={"/" -> App, "/404" -> App}
    http={base-url: "https://x", timeout: Duration.s()}
    init=[]
`;
    expect(checkSource(inHttpField)).toEqual([
      {
        code: "E0213",
        kind: "call-arity-mismatch",
        message: 'Function "Duration.s" expects 1 argument(s) but got 0',
        pos: { line: 5, col: 43 },
      },
    ]);
    const result = compile(inHttpField, { runtimeSpecifier: "./runtime.js" });
    expect(result.kind === "fail" && result.errors.map((e) => e.code)).toEqual(["E0213"]);
  });
});

describe("the qualifier of a type-member call", () => {
  it("reports a qualifier that names no type", () => {
    expect(checkSource(inReducer('t := Itn.parse(t).get-or("")'))).toEqual([
      {
        code: "E0117",
        kind: "undef-type",
        message: 'Reference to undefined type "Itn" — did you mean "Int"?',
        didYouMean: ["Int"],
        pos: { line: 4, col: 35 },
      },
    ]);
  });

  it("accepts the primitives, which are not in the type table", () => {
    expect(codesOf(inReducer("a := Int.parse(t).get-or(0)"))).toEqual([]);
    expect(codesOf(inReducer("t := Float.parse(t).get-or(0.0).show"))).toEqual([]);
    expect(codesOf(inReducer("t := Time.show(a)"))).toEqual([]);
    expect(codesOf(inReducer("t := EffectId.show(a)"))).toEqual([]);
  });

  it("accepts a type the program declares, and a standard-library one", () => {
    expect(codesOf(inReducer("t := Probe.fresh()"))).toEqual([]);
    expect(codesOf(inReducer("t := Url.show(a)"))).toEqual([]);
  });

  it("leaves an unknown member to E0116, which is a different mistake", () => {
    expect(codesOf(inReducer("t := Whatever.frish()"))).toEqual(["E0116"]);
    expect(codesOf(inReducer("t := Probe.frish()"))).toEqual(["E0116"]);
  });

  it("reports a namespace whose type has no reading of a text", () => {
    expect(codesOf(inReducer("t := Decoder.parse(t).show"))).toEqual(["E0802"]);
  });

  it("keeps a qualified E0116's message shape readable too", () => {
    expect(checkSource(inReducer("a := Int.pasre(t).get-or(0)"))).toEqual([
      {
        code: "E0116",
        kind: "undef-call",
        message: 'Call to undefined function "Int.pasre"',
        pos: { line: 4, col: 35 },
      },
    ]);
  });
});

describe("the result type of a qualified `show`", () => {
  const QUALIFIERS = [
    // The primitives, which never reach `sym.types`.
    "Int",
    "Float",
    "Time",
    "EffectId",
    // The standard library's types.
    "Duration",
    "Bytes",
    "Url",
    // A type the program declares.
    "Probe",
  ];

  it("is Text for every qualifier, so a Text target accepts it", () => {
    for (const q of QUALIFIERS) {
      expect(codesOf(inReducer(`t := ${q}.show(a)`)), q).toEqual([]);
    }
  });

  it("is Text rather than undecidable, so a non-Text target still refuses it", () => {
    for (const q of QUALIFIERS) {
      expect(codesOf(inReducer(`a := ${q}.show(a)`)), q).toEqual(["E0201"]);
    }
  });

  it("names Text in the diagnostic, whichever qualifier was written", () => {
    for (const q of QUALIFIERS) {
      const [err] = checkSource(inReducer(`a := ${q}.show(a)`));
      expect(err?.message, q).toBe("Expected Int but got Text");
    }
  });

  it("lowers to the one helper, whichever qualifier was written", () => {
    for (const q of QUALIFIERS) {
      expect(loweringOf(`${q}.show(1)`), q).toContain("_s.show(1)");
    }
  });

  it("still answers a Duration / Bytes constructor with its own type", () => {
    expect(codesOf(inReducer("t := Duration.ms(500)"))).toEqual(["E0201"]);
    expect(codesOf(inReducer("t := Bytes.from-text(t)"))).toEqual(["E0201"]);
  });
});
