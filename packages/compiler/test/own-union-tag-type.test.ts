import { readFileSync } from "node:fs";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { codesOf, nonExhaustiveMessage, summariesOf } from "./helpers/diagnostics.ts";
import { respelled, withApp, withReducer } from "./helpers/programs.ts";

const UNIONS = `type Pt = Pt(Float) | Origin
type Tagged(A) = Tag(A) | Untagged
type Pair(A, B) = Both(A, B) | Neither
type L(A) = Nil | Cons(A, L(A))
type Two(A) = Two(A, A) | Zero
type Three(A) = Three(A, A, A) | NoThree
type Box(A) = Box({v: A}) | NoBox
type Cell(A) = {v: A}
type Wrap(A) = Wrap(Cell(A)) | NoWrap
type FL = L(Float)
type Mark = Hit(Float) | Miss
type Shot = Hit(Float) | Wide
type Square = Empty | Full(Int)
type Input = TextV(Text) | Blank
type Step = Hold | Go(Int)
type Wait = Hold(Int) | Stop
type Pause = Rest(Int) | Run
type Idle = Rest | Busy
type At = Time(Int) | Never
fn hold-of(s: Step) -> Int = 0
slot sq : Square = Empty
slot step : Step = Hold
slot rec : {s: Step} = {s: Hold}
slot lf : FL = Nil
slot b : Bool = true
slot n : Int = 0`;

/** The messages `n := <expr> + 1` draws: the operand's type is what `+` names when it is no number. */
const operandErrors = (expr: string, defs = UNIONS): string[] =>
  summariesOf(withReducer(defs, `n := ${expr} + 1`));

const notANumber = (type: string): string[] => [
  `E0201 Operator "+" expects a number but got ${type}`,
];

describe("a variant written where no type is declared is a value of the union that declares its tag", () => {
  it.each([
    ["a tag with a payload", "Pt(1.5)", "Pt"],
    ["a tag without one", "Origin", "Pt"],
    ["a generic union's tag, its parameter read off the payload", "Tag(1.5)", "Tagged(Float)"],
    ["a generic union's tag that decides no parameter", "Untagged", "Tagged(?)"],
    ["a tag deciding one parameter of two", 'Both("a", Nil)', "Pair(Text, L(?))"],
    ["a recursive generic union's tag", "Cons(1, Cons(2.5, Nil))", "L(Float)"],
    ["a generic union's tag over Text", 'Tag("a")', "Tagged(Text)"],
    ["a parameter read off a record payload", "Box({v: 1.5})", "Box(Float)"],
    ["a parameter read through an alias of the payload's type", "Cons(1, lf)", "L(Float)"],
    ["a parameter placed by a generic record alias", "Wrap({v: 1.5})", "Wrap(Float)"],
    ["a parameter whose two readings do not join", 'Two(1.5, "a")', "Two(?)"],
    ["a tag only a standard-library union declares", "Json(1.5)", "HttpBody(Float)"],
    [
      "a tag only a standard-library union without parameters declares",
      "NumberV(1.5)",
      "FormValue",
    ],
  ])("%s", (_what, expr, type) => {
    expect(operandErrors(expr)).toEqual(notANumber(type));
  });
});

describe("a tag two or more unions declare is a value of the union of that variant alone", () => {
  it.each([
    ["a tag two of the program's unions declare", "Hit(1.5)", "Hit(Float)"],
    ["a tag a standard-library union declares too, with no payload", "Empty", "Empty"],
    ["a tag a standard-library union declares too, with a payload", 'TextV("x")', "TextV(Text)"],
    ["a payload no union declaring the tag takes", 'Hit("a")', "Hit(Text)"],
  ])("%s", (_what, expr, type) => {
    expect(operandErrors(expr)).toEqual(notANumber(type));
  });
});

describe("a variant written with as many payloads as no union declaring its tag gives it", () => {
  it.each([
    ["fewer than its one union declares", "Both(1)", "Both", "2", "1"],
    ["more than its one union declares", "Pt(1.5, 2.5)", "Pt", "1", "2"],
    ["more than a standard-library union declares too", "Empty(1)", "Empty", "0", "1"],
    ["more than only a standard-library union declares", "Json(1, 2)", "Json", "1", "2"],
    ["as many as neither of two unions declares", "Hold(1, 2)", "Hold", "0 or 1", "2"],
    [
      "as many as neither of two unions declares, the one with a payload written first",
      "Rest(1, 2)",
      "Rest",
      "0 or 1",
      "2",
    ],
    ["more than a standard-library union gives a primitive's name", "Text(1, 2)", "Text", "1", "2"],
    ["more than a program's union gives a primitive's name", "Time(1, 2)", "Time", "1", "2"],
  ])("is E0213 where no type is declared: %s", (_what, expr, tag, declared, got) => {
    expect(operandErrors(expr)).toEqual([
      `E0213 Variant "${tag}" carries ${declared} payload(s) but got ${got}`,
    ]);
  });

  // Alone, a primitive's name is as much the primitive's as a union's tag, so its type stays
  // undecided.
  it.each([
    ["a standard-library union's tag", "Text"],
    ["a program's union's tag", "Time"],
  ])("is no E0213 for a primitive's name written alone that is %s", (_what, expr) => {
    expect(operandErrors(expr)).toEqual([]);
  });

  // `Step` gives `Hold` no payload, so its report says 0 where the undeclared one says 0 or 1.
  it.each([
    [
      "a union declaring the tag",
      "step := Hold(1, 2)",
      'E0213 Variant "Hold" carries 0 payload(s) but got 2',
    ],
    [
      "a fn's parameter",
      "n := hold-of(Hold(1, 2))",
      'E0213 Variant "Hold" carries 0 payload(s) but got 2',
    ],
    [
      "a record's field",
      "rec := {s: Hold(1, 2)}",
      'E0213 Variant "Hold" carries 0 payload(s) but got 2',
    ],
    [
      "a union lacking the tag",
      "sq := Hold(1, 2)",
      'E0216 Variant "Hold" is not a member of type "Square"',
    ],
    ["a type that is no union", "n := Hit(1, 2)", 'E0201 Expected Int but got variant "Hit"'],
  ])("is reported once where %s is declared", (_what, body, message) => {
    expect(summariesOf(withReducer(UNIONS, body))).toEqual([message]);
  });

  // An undefined call's argument may be a type it was meant to read, as `Decoder.Json`'s is.
  it.each([
    ["a union's own name", "type Pt = Pt(Float) | Origin", "Decoder.Jsonn(Pt)"],
    ["a record type's name", "type Form = {name: Text}", "Decoder.Jsonn(Form)"],
  ])("is not reported for %s passed to an undefined call", (_what, type, call) => {
    const src = withReducer(`${type}\nslot b : Bool = true`, `let d = ${call}\nb := true`);
    expect(summariesOf(src)).toEqual(['E0116 Call to undefined function "Decoder.Jsonn"']);
  });

  it("is reported for the same name bound by a let", () => {
    const src = withReducer(
      "type Pt = Pt(Float) | Origin\nslot b : Bool = true",
      "let p = Pt\nb := true",
    );
    expect(summariesOf(src)).toEqual(['E0213 Variant "Pt" carries 1 payload(s) but got 0']);
  });

  it("leaves a tag no union declares reported beside an undefined call", () => {
    const src = withReducer("slot b : Bool = true", "let d = Decoder.Jsonn(Ptt)\nb := true");
    expect(summariesOf(src)).toEqual([
      'E0116 Reference to undefined variant "Ptt"',
      'E0116 Call to undefined function "Decoder.Jsonn"',
    ]);
  });
});

const SHARED = `type Grade = Hit(Text) | Miss
type Mark = Hit(Float) | Miss
type Shot = Hit(Float) | Wide
type Tagged(A) = Tag(A) | Untagged
type Label = Tag(Text) | Plain
type Step = Hold | Go(Int)
type Wait = Hold(Int) | Stop
type Square = Empty | Full(Int)
type Opt2(A) = Some(A) | Nada
type Outcome = Ok(Int) | Fail
type Other = Done | Fail
type Theme = Light | Dark
slot mark : Mark = Miss
slot shot : Shot = Wide
slot mode : Light | Dark | Auto = Auto
slot theme : Theme = Light
slot tf : Tagged(Float) = Untagged
slot tt : Tagged(Text) = Untagged
slot label : Label = Plain
slot step : Step = Hold
slot wait : Wait = Stop
slot sq : Square = Empty
slot n : Int = 0
slot f : Float = 0.5
slot t : Text = ""`;

/** The diagnostics a reducer of `defs` draws that binds `v` to `value` and then runs `use`. */
const sharedErrors = (value: string, use: string, defs = SHARED): string[] =>
  summariesOf(withReducer(defs, `let v = ${value}\n${use}`));

describe("a value of the union of one variant lands in each union whose variant holds it", () => {
  it.each([
    ["Hit(1.5)", "mark", []],
    ["Hit(1.5)", "shot", []],
    ["Hit(1)", "mark", []],
    ["Tag(1.5)", "tf", []],
    ['Tag("a")', "label", []],
    ['Tag("a")', "tt", []],
    ["Hold", "step", []],
    ["Hold(1)", "wait", []],
    ["Empty", "sq", []],
    ["Light", "mode", []],
    ["Light", "theme", []],
    ["Hit(1.5)", "n", ["E0201 Expected Int but got Hit(Float)"]],
    ["Light", "n", ["E0201 Expected Int but got Light"]],
    ['Hit("a")', "mark", ["E0201 Expected Mark but got Hit(Text)"]],
    ["Tag(1.5)", "tt", ["E0201 Expected Tagged(Text) but got Tag(Float)"]],
    ["Tag(1.5)", "label", ["E0201 Expected Label but got Tag(Float)"]],
    ["Hold", "wait", ["E0201 Expected Wait but got Hold"]],
    ["Hold(1)", "step", ["E0201 Expected Step but got Hold(Int)"]],
  ])("`let v = %s` written into `%s`", (value, target, messages) => {
    expect(sharedErrors(value, `${target} := v`)).toEqual(messages);
  });

  it.each([
    [
      "a name no union has",
      "Hit(1.5)",
      "n := v.nope",
      [
        'E0108 Type "Hit(Float)" has no member ".nope" — a union has no fields; read a variant\'s payload with a match',
      ],
    ],
    [
      "a member only a Map, an Option or a Result has",
      "Fail",
      "n := v.get-or(7)",
      [
        'E0108 Type "Fail" has no member ".get-or" — a union has no fields; read a variant\'s payload with a match — it is a member of Map / Option / Result',
      ],
    ],
    ["a member every value has", "Hit(1.5)", "t := v.show", []],
  ])("has a union's members: %s", (_what, value, use, messages) => {
    expect(sharedErrors(value, use)).toEqual(messages);
  });
});

const STDLIB_ONLY = `type Note = {id: Text}
slot body : HttpBody(Note) = Empty
slot n : Int = 0`;

describe("a value of a tag only a standard-library union declares lands as that union's", () => {
  it.each([
    ["Empty", "body", []],
    ["Empty", "n", ["E0201 Expected Int but got HttpBody(?)"]],
    ["Json(1.5)", "body", ["E0201 Expected HttpBody(Note) but got HttpBody(Float)"]],
  ])("`let v = %s` written into `%s`", (value, target, messages) => {
    expect(sharedErrors(value, `${target} := v`, STDLIB_ONLY)).toEqual(messages);
  });
});

describe("a variant of a union without parameters, where no type is declared", () => {
  const defs = `type Color = Red | Green | Blue
type Paint = Wrap(Color) | Bare
slot c : Color = Red
slot b : Bool = true
slot n : Int = 0`;
  const uncovered = [`E0227 ${nonExhaustiveMessage("Color", "Green, Blue")}`];

  it.each([
    ["a tag as an operand", "Blue + 1", notANumber("Color")],
    ["a tag carrying another as an operand", "Wrap(Blue) + 1", notANumber("Paint")],
    ["a match on the tag itself", "match Blue with | Red -> 1", uncovered],
    [
      "a match on an if of a slot's value and a tag",
      "match (if b then c else Green) with | Red -> 1",
      uncovered,
    ],
    [
      "a match on an if of a tag and a slot's value",
      "match (if b then Green else c) with | Red -> 1",
      uncovered,
    ],
  ])("%s", (_what, value, messages) => {
    expect(summariesOf(withReducer(defs, `n := ${value}`))).toEqual(messages);
  });
});

describe("a match on a value of the union of one variant", () => {
  it.each([
    ["the variant's own arm", "Hit(1.5)", "f := match v with | Hit(x) -> x", []],
    [
      "the arms of the first union whose variant holds it",
      "Hit(1.5)",
      "f := match v with | Hit(x) -> x | Miss -> 0.5",
      [],
    ],
    [
      "the arms of the second union",
      "Hit(1.5)",
      "f := match v with | Hit(x) -> x | Wide -> 0.5",
      [],
    ],
    [
      "the arms of a program's union beside a standard-library one",
      "Empty",
      "n := match v with | Empty -> 0 | Full(x) -> x",
      [],
    ],
    [
      "arms that leave the union they name uncovered",
      "Hit(1.5)",
      "f := match v with | Miss -> 0.5",
      [`E0227 ${nonExhaustiveMessage("Mark", "Hit(_)")}`],
    ],
    [
      "a payload bound as the union the arms name declares it",
      "Hit(1.5)",
      "n := match v with | Hit(x) -> x | Miss -> 0",
      ["E0201 Expected Int but got Float"],
    ],
    [
      "a generic union applied to what the payload written binds",
      "Tag(1.5)",
      "n := match v with | Tag(x) -> x | Untagged -> 0",
      ["E0201 Expected Int but got Float"],
    ],
    [
      "a generic union declaring a built-in tag, applied to what the payload written binds",
      "Some(1.5)",
      "n := match v with | Some(x) -> x | Nada -> 0",
      ["E0201 Expected Int but got Float"],
    ],
    [
      "the union of the variant where no union declares every arm's tag",
      "Fail",
      "n := match v with | Done -> 1 | Fail -> 2 | Ok(x) -> 3",
      [
        'E0209 Variant "Done" is not a member of scrutinee type "Fail"',
        'E0209 Variant "Ok" is not a member of scrutinee type "Fail"',
      ],
    ],
  ])("reads it by %s", (_what, value, use, messages) => {
    expect(sharedErrors(value, use)).toEqual(messages);
  });
});

const ORDERED = `type Mk1 = Hit(Float) | Miss
type Mk2 = Hit(Float) | Miss | Wide
type Body2 = Empty | Json(Float)
slot f : Float = 0.5
slot n : Int = 0`;

describe("a match tries the unions declaring a tag in the order the program writes them, then the standard library's", () => {
  it.each([
    [
      "the first of two that declare every arm's tag",
      "Hit(1.5)",
      "f := match v with | Hit(x) -> x | Miss -> 0.5",
      [],
    ],
    [
      "the program's before the standard library's",
      "Empty",
      "n := match v with | Empty -> 0 | Json(_) -> 1",
      [],
    ],
    [
      "the standard library's when only it declares every arm's tag, applied to the payload written",
      "Json(1.5)",
      "n := match v with | Json(_) -> 1 | Text(_) -> 0",
      [
        `E0227 ${nonExhaustiveMessage("HttpBody(Float)", "Form(_), Multipart(_), Bytes(_), Empty")}`,
      ],
    ],
  ])("reads %s", (_what, value, use, messages) => {
    expect(sharedErrors(value, use, ORDERED)).toEqual(messages);
  });
});

const RECEIVERS = `type Cell = Empty | Full(Int)
type Mark = Hit(Float) | Miss
type Shot = Hit(Float) | Wide
type Block = Text(Text) | Image(Text)
slot cells : List(Cell) = []
slot cm : Map(Text, Cell) = {}
slot c : Cell = Empty
slot marks : List(Mark) = []
slot blocks : List(Block) = []
slot b : Bool = true
slot n : Int = 0`;

describe("a receiver whose element is a value of the union of one variant", () => {
  it.each([
    ["push", "let row = [Empty, Empty]\ncells := row.push(Full(1))"],
    ["push, the sibling written first", "cells := [Full(1)].push(Empty)"],
    ["contains", "b := [Empty, Empty].contains(Full(1))"],
    ["get-or", "c := Some(Empty).get-or(Full(1))"],
    ["a fold seed", "cells := [1, 2].fold([Empty], $1.push(Full($2)))"],
    ["insert", 'cm := {"a": Empty}.insert("b", Full(1))'],
    ["concat", "cells := [Empty].concat([Full(1)])"],
    ["push, of two program unions", "marks := [Hit(1.5)].push(Miss)"],
    ["push, of a union sharing a primitive's name", 'blocks := [Text("hi")].push(Image("a.png"))'],
    ["push, where no union declares both tags", "cells := [Empty].push(Hit(1.5))"],
  ])("takes a sibling tag: %s", (_what, body) => {
    expect(summariesOf(withReducer(RECEIVERS, body))).toEqual([]);
  });

  it.each([
    ["[Empty, Empty].push(Full(1))", "List(Cell)"],
    ["[Full(1)].push(Empty)", "List(Cell)"],
    ["Some(Empty).get-or(Full(1))", "Cell"],
    ['{"a": Empty}.insert("b", Full(1))', "Map(Text, Cell)"],
    ["[Empty].concat([Full(1)])", "List(Cell)"],
    ["[Hit(1.5)].push(Miss)", "List(Mark)"],
    ["[Empty].push(Empty)", "List(Empty)"],
    ["[Empty].push(Hit(1.5))", "List(?)"],
  ])("reads it as the first union that declares the argument's tag too: %s", (expr, type) => {
    expect(operandErrors(expr, RECEIVERS)).toEqual(notANumber(type));
  });

  it.each([
    ["a payload of another type", 'Full("a")', "E0201 Expected Int but got Text"],
    [
      "a payload count it does not give",
      "Full(1, 2)",
      'E0213 Variant "Full" carries 1 payload(s) but got 2',
    ],
  ])("checks the argument against that union: %s", (_what, arg, message) => {
    expect(summariesOf(withReducer(RECEIVERS, `cells := [Empty].push(${arg})`))).toEqual([message]);
  });
});

// A reading that leaves a parameter open beside one that decides it is the decided one, whichever
// is written first.
describe("the type of values that are one of several readings does not depend on their order", () => {
  const defs = `${UNIONS}
fn none-first(c: Bool) = if c then None else Some(1.5)
fn some-first(c: Bool) = if c then Some(1.5) else None`;

  it.each([
    ["a payload left open before one that decides it", "Two(Nil, Cons(1.5, Nil))", "Two(L(Float))"],
    ["a payload that decides it before one left open", "Two(Cons(1.5, Nil), Nil)", "Two(L(Float))"],
    [
      "two payloads that do not join before one that joins the first",
      'Three(1, "a", 1.5)',
      "Three(?)",
    ],
    ["a payload that does not join after two that do", 'Three(1.5, 1, "a")', "Three(?)"],
    ["an if whose else decides it", "(if b then Untagged else Tag(1.5))", "Tagged(Float)"],
    ["an if whose then decides it", "(if b then Tag(1.5) else Untagged)", "Tagged(Float)"],
    ["a List whose last item decides it", "[Untagged, Tag(1.5)]", "List(Tagged(Float))"],
    ["a List whose first item decides it", "[Tag(1.5), Untagged]", "List(Tagged(Float))"],
    ["an if of None, then Some", "(if b then None else Some(1.5))", "Option(Float)"],
    ["an if of Some, then None", "(if b then Some(1.5) else None)", "Option(Float)"],
    [
      "an if of None on both sides, which neither decides",
      "(if b then None else None)",
      "Option(?)",
    ],
    [
      "a match of None, then Some",
      "(match step with | Hold -> None | _ -> Some(1.5))",
      "Option(Float)",
    ],
    [
      "a match of Some, then None",
      "(match step with | Hold -> Some(1.5) | _ -> None)",
      "Option(Float)",
    ],
    ["a List of None, then Some", "[None, Some(1.5)]", "List(Option(Float))"],
    ["a List of Some, then None", "[Some(1.5), None]", "List(Option(Float))"],
    ["a Map of None, then Some", '{"a": None, "b": Some(1.5)}', "Map(Text, Option(Float))"],
    ["a Map of Some, then None", '{"a": Some(1.5), "b": None}', "Map(Text, Option(Float))"],
    ["a Map keyed by None, then Some", "{(None): 1, (Some(1.5)): 2}", "Map(Option(Float), Int)"],
    ["a Map keyed by Some, then None", "{(Some(1.5)): 1, (None): 2}", "Map(Option(Float), Int)"],
    ["a fn with no -> answering None, then Some", "none-first(b)", "Option(Float)"],
    ["a fn with no -> answering Some, then None", "some-first(b)", "Option(Float)"],
    [
      "an if of records, the else's field deciding it",
      "(if b then {v: None} else {v: Some(1.5)})",
      "{v: Option(Float)}",
    ],
    [
      "an if of records, the then's field deciding it",
      "(if b then {v: Some(1.5)} else {v: None})",
      "{v: Option(Float)}",
    ],
  ])("%s", (_what, expr, type) => {
    expect(operandErrors(expr, defs)).toEqual(notANumber(type));
  });
});

describe("a `let` of None and Some of another payload is refused where it is written", () => {
  const defs = `slot b : Bool = true
slot o : Option(Int) = None
slot os : List(Option(Int)) = []
fn none-first(c: Bool) = if c then None else Some("x")
fn some-first(c: Bool) = if c then Some("x") else None`;
  const option = ["E0201 Expected Option(Int) but got Option(Text)"];
  const list = ["E0201 Expected List(Option(Int)) but got List(Option(Text))"];

  it.each([
    ["an if of None, then Some", 'if b then None else Some("x")', "o", option],
    ["an if of Some, then None", 'if b then Some("x") else None', "o", option],
    ["a List of None, then Some", '[None, Some("x")]', "os", list],
    ["a List of Some, then None", '[Some("x"), None]', "os", list],
    ["a fn with no -> answering None, then Some", "none-first(b)", "o", option],
    ["a fn with no -> answering Some, then None", "some-first(b)", "o", option],
  ])("%s", (_what, value, target, messages) => {
    expect(sharedErrors(value, `${target} := v`, defs)).toEqual(messages);
  });

  it.each(["Int", "Text"])("but not one of None alone, into an Option(%s)", (payload) => {
    const slots = `slot b : Bool = true\nslot o : Option(${payload}) = None`;
    expect(sharedErrors("if b then None else None", "o := v", slots)).toEqual([]);
  });
});

const BODY_POST = `type Note = {id: Text, title: Text, at: Int}
type Cell = Empty | Full(Int)
slot status : Text = "idle"
slot cell : Cell = Empty
effect http-post cap=http.post
                 in={url: Url, headers: Map(Text, Text), query: Map(Text, Text),
                     body: HttpBody(Note), decode: Decoder}
                 out=Result(Text, HttpError)
fn no-body() = Empty
reducer ping
    on=ui.click(PingBtn)
    do= let b = Empty
        emit http-post({url: "https://api.example.com/ping", headers: {}, query: {},
                        body: b, decode: Decoder.Text})
reducer ping2
    on=ui.click(PingBtn2)
    do= emit http-post({url: "https://api.example.com/ping", headers: {}, query: {},
                        body: no-body(), decode: Decoder.Text})
reducer sent on=http-post.ok($r, _) do= status := "sent " + $r
tile PingBtn = button(text="Ping") {id: "ping"}
tile PingBtn2 = button(text="Ping2") {id: "ping2"}
tile App = column(PingBtn, PingBtn2, text(status))`;

const FORM_VALUE = `type Input = TextV(Text) | Blank
slot fd : FormData = {}
slot inp : Input = Blank
reducer put
    on=ui.click(Btn)
    do= let v = TextV("x")
        fd := fd.insert("a", v)
tile Btn = button(text="Go") {id: "go"}
tile App = column(Btn)`;

describe("a program's union that reuses a standard-library union's tag", () => {
  it.each([
    ["an HttpBody's Empty, sent as a body", BODY_POST, "http.post"],
    ["a FormValue's TextV, put in a FormData", FORM_VALUE, ""],
  ])("leaves %s to the type it is written into", (_what, defs, caps) => {
    expect(codesOf(withApp(defs, { caps }))).toEqual([]);
  });
});

const EXAMPLE = readFileSync(regression("let-bound-shared-tag"), "utf8");

describe("the let-bound shared tag example", () => {
  it("checks", () => {
    expect(summariesOf(EXAMPLE)).toEqual([]);
  });

  it.each([
    [
      "score := match hit with | Hit(x) -> x | Miss -> 0.0",
      "score := hit",
      ["E0201 Expected Float but got Hit(Float)"],
    ],
    [
      "mark := hit",
      "mark := hit.value",
      [
        'E0108 Type "Hit(Float)" has no member ".value" — a union has no fields; read a variant\'s payload with a match',
      ],
    ],
    [
      "| Hit(x) -> x | Miss -> 0.0",
      "| Miss -> 0.0",
      [`E0227 ${nonExhaustiveMessage("Mark", "Hit(_)")}`],
    ],
    [
      "do= let hit = Hit(2.5)",
      "do= let hit = Hit(1.5, 2.5)",
      ['E0213 Variant "Hit" carries 1 payload(s) but got 2'],
    ],
  ])("respelled from `%s` to `%s`", (written, wrong, messages) => {
    expect(summariesOf(respelled(EXAMPLE, written, wrong))).toEqual(messages);
  });
});
