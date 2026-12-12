import { describe, expect, it } from "vitest";
import { codesOf, errorsOf } from "./helpers/diagnostics.ts";
import { withApp, withReducer } from "./helpers/programs.ts";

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
slot sq : Square = Empty
slot lf : FL = Nil
slot b : Bool = true
slot n : Int = 0`;

/** The messages `n := <expr> + 1` draws: the operand's type is what `+` names when it is no number. */
const operandErrors = (expr: string): string[] =>
  errorsOf(withReducer(UNIONS, `n := ${expr} + 1`)).map((e) => `${e.code} ${e.message}`);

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
  ])("is E0213 where no type is declared: %s", (_what, expr, tag, declared, got) => {
    expect(operandErrors(expr)).toEqual([
      `E0213 Variant "${tag}" carries ${declared} payload(s) but got ${got}`,
    ]);
  });

  // Alone, `Text` names the primitive as much as `HttpBody`'s tag, so its type stays undecided.
  it("is no E0213 for a primitive's name written alone", () => {
    expect(operandErrors("Text")).toEqual([]);
  });

  it.each([
    [
      "a union declaring the tag",
      "sq := Empty(1)",
      'E0213 Variant "Empty" carries 0 payload(s) but got 1',
    ],
    ["a type that is no union", "n := Hit(1, 2)", 'E0201 Expected Int but got variant "Hit"'],
  ])("is reported once where %s is declared", (_what, body, message) => {
    const messages = errorsOf(withReducer(UNIONS, body)).map((e) => `${e.code} ${e.message}`);
    expect(messages).toEqual([message]);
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
slot mark : Mark = Miss
slot shot : Shot = Wide
slot tf : Tagged(Float) = Untagged
slot tt : Tagged(Text) = Untagged
slot label : Label = Plain
slot step : Step = Hold
slot wait : Wait = Stop
slot sq : Square = Empty
slot n : Int = 0
slot f : Float = 0.5
slot t : Text = ""`;

/** The diagnostics a reducer of `SHARED` draws that binds `v` to `value` and then runs `use`. */
const sharedErrors = (value: string, use: string): string[] =>
  errorsOf(withReducer(SHARED, `let v = ${value}\n${use}`)).map((e) => `${e.code} ${e.message}`);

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
    ["Hit(1.5)", "n", ["E0201 Expected Int but got Hit(Float)"]],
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
      "n := v.nope",
      [
        'E0108 Type "Hit(Float)" has no member ".nope" — a union has no fields; read a variant\'s payload with a match',
      ],
    ],
    ["a member every value has", "t := v.show", []],
  ])("has a union's members: %s", (_what, use, messages) => {
    expect(sharedErrors("Hit(1.5)", use)).toEqual(messages);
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
      ["E0227"],
    ],
    [
      "a payload bound as the union the arms name declares it",
      "Hit(1.5)",
      "n := match v with | Hit(x) -> x | Miss -> 0",
      ["E0201"],
    ],
  ])("reads it by %s", (_what, value, use, codes) => {
    expect(sharedErrors(value, use).map((m) => m.split(" ")[0])).toEqual(codes);
  });
});

// A reading that leaves a parameter open beside one that decides it is the decided one, whichever
// is written first.
describe("the type of values that are one of several readings does not depend on their order", () => {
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
    expect(operandErrors(expr)).toEqual(notANumber(type));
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
