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
  ])("%s", (_what, expr, type) => {
    expect(operandErrors(expr)).toEqual(notANumber(type));
  });

  it.each([
    ["a tag two unions declare", "Hit(1.5)"],
    ["a tag a standard-library union declares too, with no payload", "Empty"],
    ["a tag a standard-library union declares too, with a payload", 'TextV("x")'],
    ["a tag written with fewer payloads than it declares", "Both(1)"],
    ["a tag written with more payloads than it declares", "Pt(1.5, 2.5)"],
  ])("decides no type for %s", (_what, expr) => {
    expect(operandErrors(expr)).toEqual([]);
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
