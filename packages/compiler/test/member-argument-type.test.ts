// The member's answer claims the receiver's type, so an argument not of it would put, say, a
// `Text` into a `List(Int)` slot.

import { describe, expect, it } from "vitest";
import {
  type FixedParam,
  isCheckedElsewhere,
  isFixedParam,
  RECEIVER_PARAMS,
  type ReceiverParam,
} from "../src/stdlib-members.ts";
import { pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";
import { AS_OPTION, program, type Reading, UNIONS } from "./helpers/union-readings.ts";

const app = (defs: string): string =>
  withApp(`${defs}\ntile Btn = button(text="go")\ntile App = column(Btn)`);

const SLOTS = `type TodoId = nominal Text
type PostId = nominal Text
slot xs   : List(Int)         = []
slot ts   : List(Text)        = []
slot m    : Map(Text, Int)    = {}
slot mi   : Map(Int, Text)    = {}
slot byId : Map(TodoId, Int)  = {}
slot post : PostId            = "p"
slot s    : Set(Text)         = []
slot b    : Bool              = false
slot n    : Int               = 0
fn toText(x: Int) -> Text = x.show
fn shown(x: Int) = x.show`;

/** The errors of a reducer that runs `stmt`, each with the source text it is reported at. */
const write = (stmt: string) =>
  pointedErrorsOf(app(`${SLOTS}\nreducer go on=ui.click(Btn) do= ${stmt}`));

describe("a member argument the receiver types", () => {
  it("reports each write of the wrong element, key or value at its argument", () => {
    expect(
      pointedErrorsOf(
        app(`slot xs : List(Int)      = [1, 2]
slot ys : List(Int)      = [9]
slot m  : Map(Text, Int) = {}
slot s  : Set(Text)      = []
reducer go on=ui.click(Btn) do=
    xs := xs.push("3")
    ys := ys.prepend("z").concat(["w"])
    m := m.insert("k", "not an int")
    s := s.add(42)`),
      ),
    ).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: '"3")' },
      { code: "E0201", message: "Expected Int but got Text", text: '"z").concat(["w"])' },
      { code: "E0201", message: "Expected Int but got Text", text: '"w"])' },
      { code: "E0201", message: "Expected Int but got Text", text: '"not an int")' },
      { code: "E0201", message: "Expected Text but got Int", text: "42)" },
    ]);
  });

  // `at` is the source text from the reported position to the end of the line.
  it.each([
    ["List.push", "xs := xs.push(n.show)", "n.show)", "Expected Int but got Text"],
    ["List.prepend", `xs := xs.prepend("a")`, '"a")', "Expected Int but got Text"],
    ["List.concat, a list", "xs := xs.concat(ts)", "ts)", "Expected List(Int) but got List(Text)"],
    ["List.concat, a literal", `xs := xs.concat(["a"])`, '"a"])', "Expected Int but got Text"],
    ["List.contains", `b := xs.contains("a")`, '"a")', "Expected Int but got Text"],
    ["List.zip, no List", "n := xs.zip(5).length", "5).length", "Expected List(?) but got Int"],
    ["List.zip, a Set", "n := xs.zip(s).length", "s).length", "Expected List(?) but got Set(Text)"],
    ["Map.has", "b := m.has(1)", "1)", "Expected Text but got Int"],
    ["Map.get", "n := m.get(1).get-or(0)", "1).get-or(0)", "Expected Text but got Int"],
    ["Map.get-or's key", "n := m.get-or(1, 0)", "1, 0)", "Expected Text but got Int"],
    ["Map.insert's key", "m := m.insert(1, 2)", "1, 2)", "Expected Text but got Int"],
    ["Map.insert's value", `m := m.insert("k", "v")`, '"v")', "Expected Int but got Text"],
    ["Map.remove", "m := m.remove(1)", "1)", "Expected Text but got Int"],
    ["Map.update's key", "m := m.update(1, $1 + 1)", "1, $1 + 1)", "Expected Text but got Int"],
    ["Map.update's value", `m := m.update("k", $1.show)`, "$1.show)", "Expected Int but got Text"],
    [
      "Map.update's value, a fn named",
      `m := m.update("k", toText)`,
      "toText)",
      "Expected Int but got Text",
    ],
    [
      "Map.update's value, a fn with no -> named",
      `m := m.update("k", shown)`,
      "shown)",
      "Expected Int but got Text",
    ],
    ["Map.merge", "m := m.merge(mi)", "mi)", "Expected Map(Text, Int) but got Map(Int, Text)"],
    ["a nominal key", "byId := byId.insert(post, 1)", "post, 1)", "Expected TodoId but got PostId"],
    ["Set.has", "b := s.has(1)", "1)", "Expected Text but got Int"],
    ["Set.add", "s := s.add(1)", "1)", "Expected Text but got Int"],
    ["Set.remove", "s := s.remove(1)", "1)", "Expected Text but got Int"],
    ["Set.toggle", "s := s.toggle(1)", "1)", "Expected Text but got Int"],
    ["Set.union", "s := s.union([1])", "1])", "Expected Text but got Int"],
  ])("%s is one E0201, at the argument", (_member, stmt, at, message) => {
    expect(write(stmt)).toEqual([{ code: "E0201", message, text: at }]);
  });

  it("reports nothing for arguments of the receiver's types, however they are written", () => {
    expect(
      summariesOf(
        app(`type Color  = Red | Green | Blue
type Todo   = {id: Int, title: Text, note: Option(Text)}
type TodoId = nominal Text
type Small  = Int where between(0, 10)
type Stack(T) = {items: List(T)}
type Ids    = nominal List(Int)
type Point  = {x: Int, y: Int}
slot fs       : List(Float)          = [1.5]
slot fset     : Set(Float)           = []
slot fmap     : Map(Text, Float)     = {}
slot os       : List(Option(Int))    = []
slot cs       : Set(Color)           = []
slot todos    : List(Todo)           = []
slot byId     : Map(TodoId, Todo)    = {}
slot tid      : TodoId               = "t1"
slot byNum    : Map(Int, Text)       = {}
slot byColor  : Map(Color, Int)      = {}
slot byPoint  : Map(Point, Int)      = {}
slot byOpt    : Map(Option(Int), Int) = {}
slot smalls   : List(Small)          = []
slot sets     : List(Set(Int))       = []
slot setOfSets : Set(Set(Int))       = []
slot nested   : List(List(Int))      = []
slot pairs    : List(Tuple(Int, Text)) = []
slot st       : Stack(Int)           = {items: []}
slot ids      : Ids                  = []
slot nums     : List(Int)            = [1, 2]
slot b        : Bool                 = false
slot n        : Int                  = 0
slot txt      : Text                 = ""
fn pushed(s: Stack(Int), x: Int) -> Stack(Int) = s.copy(items = s.items.push(x))
fn exclaimed(t: Text) -> Text = t + "!"
reducer go on=ui.click(Btn) do=
    fs := fs.push(1).prepend(2).concat([3, 4.5]).concat(nums)
    fset := fset.add(1).remove(2).toggle(3).union([4])
    fmap := fmap.insert("a", 1).update("a", $1 + 1)
    os := os.push(None).push(Some(1)).concat([]).prepend(Some(2))
    cs := cs.add(Red).toggle(Green).remove(Blue).union([Red]).union({}).diff(cs)
    todos := todos.push({id: 1, title: "a", note: None}).concat([{id: 2, title: "b", note: Some("x")}])
    byId := byId.insert("t1", {id: 1, title: "a", note: Some("n")}).insert(tid, {id: 2, title: "b", note: None}).remove(tid)
    b := byId.has(tid) && byId.has("raw") && cs.has(Red) && nums.contains(1) && fs.contains(1)
    byNum := byNum.insert(1, "one").remove(2).update(3, $1 + "!").update(4, exclaimed).merge({4: "four"})
    byColor := byColor.insert(Red, 1).update(Green, $1 + 1)
    byPoint := byPoint.insert({x: 1, y: 2}, 3).remove({x: 1, y: 2})
    byOpt := byOpt.insert(None, 1).insert(Some(2), 3)
    smalls := smalls.push(3)
    sets := sets.push([1]).push({}).prepend([2, 3])
    setOfSets := setOfSets.add([1]).remove([1]).toggle({})
    nested := nested.map($1.push(1)).push([]).concat([[1]])
    pairs := pairs.push((1, "a")).concat(nums.zip(["a"]))
    st := pushed(st, 1)
    ids := ids.push(1).concat([2]).concat(ids)
    n := byNum.get(1).map($1.length).get-or(0) + byColor.get-or(Red, 0)
    txt := byNum.get-or(1, "none")`),
      ),
    ).toEqual([]);
  });

  it.each([
    ["a List of another element", "xs.zip(ts)"],
    ["an empty literal", "xs.zip([])"],
    ["a nominal List", "xs.zip(tags)"],
    ["a value whose type is undecided", "xs.zip([xs, 0].head.get)"],
  ])("takes %s as the other of a zip, whose element is its own", (_, call) => {
    const defs = `${SLOTS}\ntype Tags = nominal List(Text)\nslot tags : Tags = ["a"]`;
    expect(
      pointedErrorsOf(app(`${defs}\nreducer go on=ui.click(Btn) do= n := ${call}.length`)),
    ).toEqual([]);
  });

  it("reads no argument against a parameter the receiver does not type", () => {
    // Each argument below is of another type than the receiver's element, key and value.
    expect(
      summariesOf(
        app(`slot nums   : List(Int)              = [1, 2]
slot ts     : List(Text)             = ["a"]
slot s      : Set(Text)              = []
slot byNum  : Map(Int, Text)         = {}
slot flags  : Map(Int, Bool)         = {}
slot shown  : List(Text)             = []
slot pairs  : List(Tuple(Int, Text)) = []
slot first  : Text                   = ""
slot folded : Text                   = ""
slot found  : Int                    = 0
reducer go on=ui.click(Btn) do=
    first := ts.get(0).get-or("")
    ts := ts.sort-by($1.length)
    byNum := byNum.filter($2 != "")
    flags := byNum.map($2 == "")
    s := s.filter($1 != "")
    nums := nums.filter($1 > 0)
    found := nums.find($1 > 0).get-or(0)
    folded := nums.fold("", $1 + $2.show)
    shown := nums.map($1.show)
    pairs := nums.zip(ts)`),
      ),
    ).toEqual([]);
  });

  it("checks inside a fragment against the element its $1 is bound to", () => {
    expect(
      pointedErrorsOf(
        app(`slot sets : List(Set(Int)) = []
reducer go on=ui.click(Btn) do= sets := sets.map($1.add("x"))`),
      ),
    ).toEqual([{ code: "E0201", message: "Expected Int but got Text", text: '"x"))' }]);
  });

  it("reads no argument against a receiver whose element type is undecided", () => {
    // From `[]`, `fold`'s accumulator `$1` is a List whose element type is not decided, so `push`
    // reads its argument against nothing.
    expect(
      summariesOf(
        app(`slot nums  : List(Int)  = [1]
slot texts : List(Text) = []
reducer go on=ui.click(Btn) do=
    texts := nums.fold([], $1.push($2.show))`),
      ),
    ).toEqual([]);
  });

  it("reads an argument against the result of a fn with no `->`, which is its body's type", () => {
    // `mk` has no `->`, so it returns its body's type, a `List(Int)`.
    expect(
      pointedErrorsOf(
        app(`slot texts : List(Text) = []
fn mk() = [1]
reducer go on=ui.click(Btn) do=
    texts := mk().push("z").map($1.show)`),
      ),
    ).toEqual([{ code: "E0201", message: "Expected Int but got Text", text: '"z").map($1.show)' }]);
  });

  it("leaves a call whose count selects no reading on its receiver to the arity report", () => {
    // `m.get-or(d)` is the Option reading; on a Map its one argument is no key.
    expect(write("n := m.get-or(1)")).toEqual([
      {
        code: "E0213",
        message:
          'Method ".get-or" on "Map" expects 2 argument(s) (key, default) but got 1 — ".get-or(default)" is the "Option" / "Result" reading',
        text: "m.get-or(1)",
      },
    ]);
  });
});

// A call of each member on the probe's parameter for its receiver, one row per member that takes
// arguments, so a member the table gains is a row here too.
const rowsOf = (
  receiver: string,
  recv: string,
  row: Readonly<Record<string, readonly ReceiverParam[]>>,
) =>
  Object.entries(row)
    .filter(([, params]) => params.length > 0)
    .map(([member, params]) => ({
      name: `${receiver}.${member}`,
      receiver,
      member,
      params,
      n: params.length,
      callWith: (args: readonly string[]) => `${recv}.${member}(${args.join(", ")})`,
      call: (count: number, arg = "1") =>
        `${recv}.${member}(${Array.from({ length: count }, () => arg).join(", ")})`,
    }));
const rows = [
  ...rowsOf("Map", "m", RECEIVER_PARAMS.Map),
  ...rowsOf("Set", "s", RECEIVER_PARAMS.Set),
  ...rowsOf("List", "xs", RECEIVER_PARAMS.List),
  ...rowsOf("Option", "opt", RECEIVER_PARAMS.Option),
  ...rowsOf("Result", "res", RECEIVER_PARAMS.Result),
  ...rowsOf("Text", "txt", RECEIVER_PARAMS.Text),
  ...rowsOf("Time", "at", RECEIVER_PARAMS.Time),
  ...rowsOf("Int", "int", RECEIVER_PARAMS.Int),
  ...rowsOf("Float", "float", RECEIVER_PARAMS.Float),
  ...rowsOf("Duration", "span", RECEIVER_PARAMS.Duration),
];

/** A program whose one fn's body is `call`, with a parameter of each receiver to call it on. */
const probe = (call: string): string =>
  withApp(`fn probe(m: Map(Int, Int), mf: Map(Int, Float), fm: Map(Float, Int), s: Set(Int), xs: List(Int), opt: Option(Int), res: Result(Int, Int), txt: Text, at: Time, int: Int, float: Float, span: Duration, words: List(Text)) = ${call}
tile App = column(text("x"))`);

describe("every parameter of the standard library's members", () => {
  // What a program may write any value for: a new value, a new error, the key of an entry and the
  // first accumulator.
  const FREE = new Set([
    "Map.map",
    "List.map",
    "List.to-map",
    "List.group-by",
    "Option.map",
    "Result.map",
    "Result.map-err",
  ]);
  const isFree = (name: string, at: number): boolean =>
    FREE.has(name) || (name === "List.fold" && at === 0);
  const IN_PLACE: Readonly<Record<string, string>> = {
    "List.filter": "true",
    "Set.filter": "true",
    "List.fold": "$1",
  };
  // `join` is a member of a list of texts, and the probe's `xs` holds `Int`s.
  const onItsReceiver = (name: string, call: string): string =>
    name === "List.join" ? call.replace("xs", "words") : call;
  const WRONG = "{wrong: true}";
  const fits = (receiver: string, param: ReceiverParam): string => {
    if (param === "self" || param === "self-any-T")
      return { Map: "{1: 1}", Option: "Some(1)", Result: "Ok(1)" }[receiver] ?? "[1]";
    return { Text: '"x"', Time: "now", Duration: "span" }[param as string] ?? "1";
  };
  const positions = rows.flatMap(({ name, receiver, params, callWith }) =>
    params.map((_, at) => ({
      name,
      at,
      call: onItsReceiver(
        name,
        callWith(params.map((p, i) => (i === at ? WRONG : (IN_PLACE[name] ?? fits(receiver, p))))),
      ),
    })),
  );
  const held = positions.filter(({ name, at }) => !isFree(name, at));

  it.each(held)("$call is E0201 at the argument that is of no type it takes", ({ call }) => {
    expect(pointedErrorsOf(probe(call))).toEqual([
      expect.objectContaining({ code: "E0201", text: expect.stringMatching(/^\{wrong: true\}/) }),
    ]);
  });

  it.each(
    positions.filter(({ name, at }) => isFree(name, at)),
  )("$call takes a value of any type there", ({ call }) => {
    expect(pointedErrorsOf(probe(call))).toEqual([]);
  });
});

describe("the other of or, on an Option, a Result and a union read as one", () => {
  const TAGGED = `type Pick    = Some(Int) | None
type Load(T) = Ok(T) | Err(Text)
type Color   = Red | Green | Blue
slot o  : Option(Int)       = None
slot r  : Result(Int, Text) = Err("no")
slot p  : Pick              = None
slot l  : Load(Int)         = Ok(1)
slot c  : Option(Color)     = None
slot of : Option(Float)     = None
slot os : List(Option(Int)) = []
fn alt(n: Int) -> Option(Int) = if n > 0 then Some(n) else None`;
  const errors = (stmt: string) =>
    pointedErrorsOf(app(`${TAGGED}\nreducer go on=ui.click(Btn) do= ${stmt}`));

  it.each([
    ["Option", 'o := o.or(Some("a"))', '"a"))', "Expected Int but got Text"],
    ["Option, a bare value", "o := o.or(1)", "1)", "Expected Option(Int) but got Int"],
    ["Option, a Result", "o := o.or(r)", "r)", "Expected Option(Int) but got Result(Int, Text)"],
    ["Result's Ok", 'r := r.or(Ok("a"))', '"a"))', "Expected Int but got Text"],
    ["Result's Err", "r := r.or(Err(1))", "1))", "Expected Text but got Int"],
    ["a union read as an Option", 'p := p.or(Some("a"))', '"a"))', "Expected Int but got Text"],
    ["a generic one read as a Result", "l := l.or(Err(2))", "2))", "Expected Text but got Int"],
    ["a union, an Option", "p := p.or(o)", "o)", "Expected Pick but got Option(Int)"],
    ["a call's answer", 'o := alt(1).or(Some("a"))', '"a"))', "Expected Int but got Text"],
    ["Option, a Float", "o := o.or(Some(1.5))", "1.5))", "Expected Int but got Float"],
    [
      "Option, an Option of Float",
      "o := o.or(of)",
      "of)",
      "Expected Option(Int) but got Option(Float)",
    ],
    ["Option, a union", "o := o.or(p)", "p)", "Expected Option(Int) but got Pick"],
    [
      "a fragment's positional",
      'os := os.map($1.or(Some("a")))',
      '"a")))',
      "Expected Int but got Text",
    ],
  ])("%s: another type is one E0201, at the value", (_receiver, stmt, text, message) => {
    expect(errors(stmt)).toEqual([{ code: "E0201", message, text }]);
  });

  it("reports a tag the element's union does not have", () => {
    expect(errors("c := c.or(Some(Purple))")).toEqual([
      {
        code: "E0216",
        message: 'Variant "Purple" is not a member of type "Color"',
        text: "Purple))",
      },
    ]);
  });

  it.each([
    "o := o.or(Some(1)).or(None).or(alt(3)).or(o)",
    'r := r.or(Ok(1)).or(Err("x")).or(r)',
    "p := p.or(None).or(Some(3)).or(p)",
    'l := l.or(Ok(3)).or(Err("x"))',
    "c := c.or(Some(Red)).or(Some(Blue))",
    "c := Some(Red).or(Some(Blue))",
    "of := of.or(Some(1)).or(o)",
    'r := Ok(1).or(Err("x"))',
  ])("accepts `%s`", (stmt) => {
    expect(errors(stmt)).toEqual([]);
  });

  const filled = (as: Reading, payload: string) =>
    `v.or(${as === AS_OPTION ? "Some" : "Ok"}(${payload})).get-or(0)`;

  it.each(UNIONS)("checks the payload on $type", ({ decl, type, held, as }) => {
    expect(pointedErrorsOf(program(decl, type, held, filled(as, '"a"')))).toEqual([
      { code: "E0201", message: "Expected Int but got Text", text: '"a")).get-or(0)' },
    ]);
    expect(pointedErrorsOf(program(decl, type, held, filled(as, "2")))).toEqual([]);
  });
});

describe("a member argument of one type whatever the receiver holds", () => {
  const TYPED = `type Slug  = nominal Text
type Cents = nominal Int
slot n    : Int      = 3
slot t    : Text     = "a-b"
slot slug : Slug     = "s"
slot at   : Time     = now
slot day  : Duration = Duration.d(1)
slot cost : Cents    = 5
slot b    : Bool     = false
slot ts   : List(Text) = []`;
  const errors = (stmt: string) =>
    pointedErrorsOf(app(`${TYPED}\nreducer go on=ui.click(Btn) do= ${stmt}`));

  it.each([
    ["Text.starts-with", "b := t.starts-with(n)", "n)", "Expected Text but got Int"],
    ["Text.ends-with", "b := t.ends-with(true)", "true)", "Expected Text but got Bool"],
    ["Text.contains", "b := t.contains(n)", "n)", "Expected Text but got Int"],
    ["Text.contains, on a literal", 'b := "a3b".contains(3)', "3)", "Expected Text but got Int"],
    ["Text.contains, on a nominal", "b := slug.contains(n)", "n)", "Expected Text but got Int"],
    ["Text.split", "ts := t.split(n)", "n)", "Expected Text but got Int"],
    ["Text.replace's from", 't := t.replace(n, "x")', 'n, "x")', "Expected Text but got Int"],
    ["Text.replace's to", 't := t.replace("-", n)', "n)", "Expected Text but got Int"],
    ["Text.slice's start", 't := t.slice("1", 3)', '"1", 3)', "Expected Int but got Text"],
    ["Text.slice's end", 't := t.slice(1, "3")', '"3")', "Expected Int but got Text"],
    ["Text.slice's start alone", 't := t.slice("1")', '"1")', "Expected Int but got Text"],
    ["Time.plus", 'at := at.plus("1")', '"1")', "Expected Duration but got Text"],
    ["Time.minus", "at := at.minus(now)", "now)", "Expected Duration but got Time"],
    ["Time.diff", "day := at.diff(day)", "day)", "Expected Time but got Duration"],
    ["Time.format", "t := at.format(3)", "3)", "Expected Text but got Int"],
    ["Text.split, on a call", "ts := t.trim.split(n)", "n)", "Expected Text but got Int"],
    [
      "Time.plus, on a call",
      'at := at.plus(day).plus("1")',
      '"1")',
      "Expected Duration but got Text",
    ],
    [
      "Time.plus, on another nominal Int",
      "at := at.plus(cost)",
      "cost)",
      "Expected Duration but got Cents",
    ],
  ])("%s is one E0201, at the argument", (_member, stmt, text, message) => {
    expect(errors(stmt)).toEqual([{ code: "E0201", message, text }]);
  });

  it.each([
    'b := t.starts-with(slug) && t.ends-with("b") && slug.contains(t)',
    't := t.replace("-", slug).slice(0, n).slice(1)',
    "ts := t.split(t)",
    "at := at.plus(day).minus(Duration.h(1)).plus(Duration.d(n))",
    // A `Duration` is a `nominal Int`, so an `Int` that carries no name of its own is one.
    "at := at.plus(n).minus(1000)",
    "day := at.diff(now).to-ms",
    't := at.format("yyyy") + now.format(t)',
  ])("accepts `%s`", (stmt) => {
    expect(errors(stmt)).toEqual([]);
  });

  it("reports each wrong argument of the calls a tile's text renders", () => {
    const calls = [
      't.replace("-", n) + t.replace(n, "x")',
      "t.starts-with(n).show",
      "t.ends-with(true).show",
      '"a3b".contains(n).show',
      '"a3b".split(n).length.show',
      '"hello".slice("1", "3")',
      'at.plus("1").to-ms.show',
      "at.minus(now).to-ms.show",
      "at.diff(Duration.d(1)).to-ms.show",
      "at.format(3)",
    ];
    const source = withApp(
      `${TYPED}\ntile App = column(\n  ${calls.map((c) => `text(${c})`).join(",\n  ")})`,
    );
    expect(pointedErrorsOf(source).map(({ code, message, text }) => [code, message, text])).toEqual(
      [
        ["E0201", "Expected Text but got Int", 'n) + t.replace(n, "x")),'],
        ["E0201", "Expected Text but got Int", 'n, "x")),'],
        ["E0201", "Expected Text but got Int", "n).show),"],
        ["E0201", "Expected Text but got Bool", "true).show),"],
        ["E0201", "Expected Text but got Int", "n).show),"],
        ["E0201", "Expected Text but got Int", "n).length.show),"],
        ["E0201", "Expected Int but got Text", '"1", "3")),'],
        ["E0201", "Expected Int but got Text", '"3")),'],
        ["E0201", "Expected Duration but got Text", '"1").to-ms.show),'],
        ["E0201", "Expected Duration but got Time", "now).to-ms.show),"],
        ["E0201", "Expected Time but got Duration", "Duration.d(1)).to-ms.show),"],
        ["E0201", "Expected Text but got Int", "3)))"],
      ],
    );
  });
});

// A member argument the receiver types as an `Int` is an `Int` position, so a literal there past
// the safe range is one E0217 at its sign, as it is as a slot's value or a Map literal's key.
describe("an Int literal past the safe range as a member argument the receiver types", () => {
  const BIG = "-9007199254740993";
  const reported = (call: string) =>
    pointedErrorsOf(probe(call)).map(({ code, text }) => ({ code, text }));

  // A `self` or `self-any-T` parameter takes the literal inside a literal of the receiver's own
  // type. A `Duration` is a `nominal Int`, so it takes the literal itself; a `Text` or a `Time`
  // takes no number, and a `Float` holds an approximation by nature.
  const pastBound = (receiver: string, param: string): readonly string[] => {
    if (param === "Text" || param === "Time" || param === "Float") return [];
    if (param === "comparable") return receiver === "Float" ? [] : [BIG];
    if (!param.startsWith("self")) return [BIG];
    return ownLiterals(receiver, BIG);
  };
  const ownLiterals = (receiver: string, n: string): readonly string[] => {
    switch (receiver) {
      case "Map":
        return [`{${n}: 1}`, `{1: ${n}}`];
      case "Option":
        return [`Some(${n})`];
      case "Result":
        return [`Ok(${n})`, `Err(${n})`];
      default:
        return [`[${n}]`];
    }
  };
  const IN_BOUND: Readonly<Record<FixedParam, string>> = {
    Int: "1",
    Float: "1.5",
    Text: '"x"',
    Time: "now",
    Duration: "Duration.ms(1)",
  };
  const inBound = (receiver: string, param: ReceiverParam): string => {
    if (isFixedParam(param)) return IN_BOUND[param];
    if (!param.startsWith("self")) return "1";
    return ownLiterals(receiver, "1")[0] ?? "";
  };

  // Each typed position of each call the arity allows, `slice(start)` included, with the literal
  // there and an argument in range everywhere else.
  const calls = rows.flatMap(({ receiver, member, params, n, callWith }) =>
    (member === "slice" ? [n, n - 1] : [n]).flatMap((count) =>
      params
        .slice(0, count)
        .flatMap((param, at) =>
          isCheckedElsewhere(param)
            ? []
            : pastBound(receiver, param).map((literal) =>
                callWith(
                  params.slice(0, count).map((p, i) => (i === at ? literal : inBound(receiver, p))),
                ),
              ),
        ),
    ),
  );

  it.each(calls)("%s is one E0217, at the literal's sign", (call) => {
    expect(reported(call)).toEqual([
      { code: "E0217", text: expect.stringMatching(/^-9007199254740993/) },
    ]);
  });

  // `get-or`'s default is no parameter the receiver types: it is read against what the call
  // answers, the Map's value here.
  it("reports Map.get-or's default, which the call's answer types, at its sign", () => {
    expect(reported(`m.get-or(1, ${BIG})`)).toEqual([
      { code: "E0217", text: expect.stringMatching(/^-9007199254740993/) },
    ]);
  });

  // On `m` the key and the value are both `Int`, so only these rows tell one from the other.
  it.each([
    ["Map.insert's value", `mf.insert(1, ${BIG})`],
    ["Map.update's value", `mf.update(2, ${BIG})`],
    ["Map.insert's key", `fm.insert(${BIG}, 1)`],
  ])("%s reports nothing where the parameter is a Float, which holds an approximation by nature", (_member, call) => {
    expect(reported(call)).toEqual([]);
  });
});

describe("the number a number's member takes", () => {
  const NUMBERS = `type Cents = nominal Int
type Yen   = nominal Int
type Rate  = nominal Float
type Deep  = nominal Cents
type Small = Int where between(0, 10)
slot limit : Option(Int) = Some(3)
slot n     : Int         = 5
slot f     : Float       = 0.5
slot cents : Cents       = 1
slot yen   : Yen         = 50
slot rate  : Rate        = 0.5
slot deep  : Deep        = 2
slot small : Small       = 3
slot t     : Text        = ""
slot b     : Bool        = false
slot hit   : Option(Int) = None`;
  const errors = (stmt: string) =>
    pointedErrorsOf(app(`${NUMBERS}\nreducer go on=ui.click(Btn) do= ${stmt}`));

  it.each([
    ["n := n.min(limit)", "limit)", "Expected Int but got Option(Int)"],
    ["f := f.max(t)", "t)", "Expected Float but got Text"],
    ["f := n.clamp(0.5, t)", "t)", "Expected Int but got Text"],
    ["cents := cents.max(yen)", "yen)", "Expected Cents but got Yen"],
    ["cents := cents.clamp(0, yen)", "yen)", "Expected Cents but got Yen"],
    ["cents := cents.max(if b then yen else 0)", "yen else 0)", "Expected Cents but got Yen"],
    ["cents := cents.max(if b then 0 else yen)", "yen)", "Expected Cents but got Yen"],
    ["cents := cents.max(if b then cents else yen)", "yen)", "Expected Cents but got Yen"],
    ["f := cents.max(if b then 0.5 else yen)", "yen)", "Expected Cents but got Yen"],
    ["cents := cents.max(let y = yen in y)", "y)", "Expected Cents but got Yen"],
    [
      "cents := cents.max(match hit with | Some(_) -> 0 | None -> yen)",
      "yen)",
      "Expected Cents but got Yen",
    ],
    ["f := rate.min(cents)", "cents)", "Expected Rate but got Cents"],
    ["f := n.pow(limit)", "limit)", "Expected Float but got Option(Int)"],
    ["f := 2.pow(true)", "true)", "Expected Float but got Bool"],
  ])("`%s` is E0201 at the argument", (stmt, text, message) => {
    expect(errors(stmt)).toEqual([{ code: "E0201", message, text }]);
  });

  it.each([
    "n := n.min(3).max(cents).clamp(small, 100)",
    "cents := cents.max(0).min(cents)",
    "cents := cents.max(n)",
    "cents := cents.max(deep)",
    "f := cents.max(0.5)",
    "f := n.max(f).min(3)",
    "f := rate.max(1).clamp(0, 1.5)",
    // A branch whose type is undecided says nothing of the other.
    "f := n.max(if b then 0.5 else [1].fold({}, $1))",
    "f := n.clamp(0, match hit with | Some(h) -> h.min(9) | None -> 0.5)",
    // A bound is no value of the refined type: it may lie past the range.
    "n := small.min(20)",
    "f := cents.pow(yen)",
    "f := f.pow(0.5)",
  ])("accepts `%s`", (stmt) => {
    expect(errors(stmt)).toEqual([]);
  });

  it.each([
    ["an Int", "hit := [0, 4].find($1 + 1)", "$1 + 1)", "Expected Bool but got Int"],
    ["a named fn's answer", "hit := [0, 4].find(next)", "next)", "Expected Bool but got Int"],
  ])("find's predicate answers a Bool, and not %s", (_, stmt, text, message) => {
    const src = app(
      `${NUMBERS}\nfn next(x: Int) -> Int = x + 1\nreducer go on=ui.click(Btn) do= ${stmt}`,
    );
    expect(pointedErrorsOf(src)).toEqual([{ code: "E0201", message, text }]);
  });
});
