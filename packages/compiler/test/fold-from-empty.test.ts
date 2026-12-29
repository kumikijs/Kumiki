import { describe, expect, it } from "vitest";
import { pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { withReducer, withRoot } from "./helpers/programs.ts";

const DEFS = `type Item  = {id: Int, cat: Text}
type Index = {byId: Map(Int, Item), cats: Set(Text), n: Int}
type Found = Hit(Map(Text, Int)) | Miss
slot xs    : List(Item)     = []
slot byCat : Map(Text, Int) = {}
slot index : Index          = {byId: {}, cats: {}, n: 0}
slot found : Found          = Miss
slot pair  : Tuple(Int, Map(Text, Int)) = (0, {})
slot maybe : Option(Map(Text, Int)) = None
slot nested : Map(Text, Map(Text, Int)) = {}
slot many  : List(Map(Text, Int)) = []
slot n     : Int            = 0
slot t     : Text           = ""
slot yes   : Bool           = false
slot ps    : List({cat: Text, price: Float}) = []
effect save cap=storage.write in=Map(Text, Int) out=Result(Unit, Text) map-request={key: "k", value: $1}
fn total(m: Map(Text, Int)) -> Int = m.size
fn step(acc: Map(Int, Text), x: Item) -> Map(Int, Text) = acc.insert(x.id, x.cat)
fn bump(acc: Map(Text, Int), k: Text) -> Map(Text, Int) = acc.insert(k, acc.get-or(k, 0) + 1)
fn tagged(k: Text) -> Map(Text, Bool) = {"a": k == "a"}`;

const inReducer = (body: string) => withReducer(DEFS, body, { caps: "storage.write" });
const errors = (src: string) =>
  pointedErrorsOf(src).map(({ code, message, text }) => ({
    code,
    message,
    at: text.split(/[,)}]/)[0],
  }));

describe("a fold from {} has the type of the place it lands in", () => {
  const FOLD = 'xs.fold({}, $1.insert($2.cat, "oops"))';
  const oops = { code: "E0201", message: "Expected Int but got Text", at: '"oops"' };

  it.each([
    ["a slot", `byCat := ${FOLD}`],
    ["a branch of an if", `byCat := if yes then ${FOLD} else {}`],
    ["the body of a let", `byCat := let k = 1 in ${FOLD}`],
    ["a match arm", `byCat := match maybe with | Some(m) -> m | None -> ${FOLD}`],
    ["a receiver whose member answers its type", `byCat := ${FOLD}.remove("a")`],
    ["a record field", `index := {byId: {}, cats: {}, n: total(${FOLD})}`],
    ["a tuple's item", `pair := (1, ${FOLD})`],
    ["a list's item", `many := [${FOLD}]`],
    ["a map's value", `nested := {"k": ${FOLD}}`],
    ["an Option's payload", `maybe := Some(${FOLD})`],
    ["a union's payload", `found := Hit(${FOLD})`],
    ["a fn's argument", `n := total(${FOLD})`],
    ["a member's argument", `many := many.push(${FOLD})`],
    ["an emit's argument", `emit save(${FOLD})`],
    ["another fold's fragment", `byCat := [1].fold(byCat, ${FOLD})`],
    ["another fold's init", `byCat := [1].fold(${FOLD}, $1.remove("a"))`],
    ["what an update's fragment answers", `nested := nested.update("k", ${FOLD})`],
    ["what a map's fragment answers", `many := xs.map(xs.fold({}, $1.insert($2.cat, "oops")))`],
    ["what a flat-map's fragment answers", `maybe := maybe.flat-map(Some(${FOLD}))`],
    ["the default of an Option's get-or", `byCat := maybe.get-or(${FOLD})`],
    ["the default of a Map's get-or", `byCat := nested.get-or("k", ${FOLD})`],
  ])("in %s", (_, body) => {
    expect(errors(inReducer(body))).toEqual([oops]);
  });

  it.each([
    ["a fn's result", `fn f(xs: List(Item)) -> Map(Text, Int) = ${FOLD}`],
    [
      "a slot's initial value",
      `slot s : Map(Text, Int) = [{id: 1, cat: "a"}].fold({}, $1.insert($2.cat, "oops"))`,
    ],
  ])("in %s", (_, def) => {
    expect(errors(withReducer(`${DEFS}\n${def}`, "n := 1", { caps: "storage.write" }))).toEqual([
      oops,
    ]);
  });

  it("in a tile's input", () => {
    const src = withRoot(
      `Count(xs.fold({}, $1.insert($2.cat, "oops")))`,
      `type Item = {id: Int, cat: Text}
slot xs : List(Item) = []
tile Count in=Map(Text, Int) = text($1.size.show)`,
    );
    expect(errors(src)).toEqual([oops]);
  });

  const words = "xs.fold({}, if $2.id > 1 then $1.remove($2.cat) else $1)";

  it.each([
    ["a link's params=", withRoot(`link("a", to="/", params=${words})`, DEFS)],
    [
      "a request's headers",
      withReducer(
        `${DEFS}
effect ask cap=http.get in=List(Item) out=Result(Text, HttpError)
  map-request={url: "/a", headers: $1.fold({}, if $2.id > 1 then $1.remove($2.cat) else $1)}`,
        "n := 1",
        { caps: "storage.write, http.get" },
      ),
    ],
  ])("in %s", (_, src) => {
    expect(errors(src)).toEqual([]);
  });

  it("in each field of a record it starts from", () => {
    const wrong =
      "index := xs.fold({byId: {}, cats: {}, n: 0}, $1.copy({byId: $1.byId.insert($2.cat, $2), cats: $1.cats.add($2.id)}))";
    expect(errors(inReducer(wrong))).toEqual([
      { code: "E0201", message: "Expected Int but got Text", at: "$2.cat" },
      { code: "E0201", message: "Expected Text but got Int", at: "$2.id" },
    ]);
  });

  it.each([
    [
      "a group",
      "nested := xs.fold({}, $1.insert($2.cat, $1.get($2.cat).get-or({}).insert($2.cat, 1)))",
    ],
    ["a set", "index := index.copy({cats: xs.fold({}, $1.add($2.cat))})"],
    [
      "a record",
      "index := xs.fold({byId: {}, cats: {}, n: 0}, $1.copy({byId: $1.byId.insert($2.id, $2)}))",
    ],
  ])("and takes %s of that type", (_, body) => {
    expect(errors(inReducer(body))).toEqual([]);
  });
});

describe("a fold from {} that lands in no declared type is what its fragment uses it as", () => {
  const typeOf = (expr: string) => summariesOf(inReducer(`t := ${expr}`));

  it.each([
    ["a Map it inserts into", "xs.fold({}, $1.insert($2.id, true))", "Map(Int, Bool)"],
    [
      "a Map of the lists it groups",
      "xs.fold({}, $1.insert($2.cat, $1.get($2.cat).get-or([]).push($2.id)))",
      "Map(Text, List(Int))",
    ],
    ["a Set it adds to", "xs.fold({}, $1.add($2.id))", "Set(Int)"],
    ["a Set it unites with a literal", "xs.fold({}, $1.union([$2.id]))", "Set(Int)"],
    [
      "a record of both",
      "xs.fold({ids: {}, by: {}}, {ids: $1.ids.add($2.id), by: $1.by.insert($2.cat, 1)})",
      "{ids: Set(Int), by: Map(Text, Int)}",
    ],
    ["what a fn it calls answers", "xs.fold({}, step)", "Map(Int, Text)"],
    [
      "what a fn it calls in one branch takes",
      "xs.fold({}, if yes then bump($1, $2.cat) else $1)",
      "Map(Text, Int)",
    ],
    [
      "what a fn it calls in one arm answers",
      "xs.fold({}, match maybe with | Some(m) -> tagged($2.cat) | None -> $1)",
      "Map(Text, Bool)",
    ],
    [
      "what a fn it hands a field to takes",
      "xs.fold({m: {}, n: 0}, $1.copy({m: bump($1.m, $2.cat)})).m",
      "Map(Text, Int)",
    ],
    [
      "a Map in a field it copies",
      "xs.fold({ids: {}, n: 0}, $1.copy({ids: $1.ids.insert($2.id, true)})).ids",
      "Map(Int, Bool)",
    ],
    [
      "a Map its branches put an Int and a Float in",
      "xs.fold({}, if yes then $1.insert($2.id, 1) else $1.insert($2.id, 0.5))",
      "Map(Int, Float)",
    ],
    [
      "a Set it unites with one of two lists",
      "xs.fold({}, $1.union(if yes then [$2.id] else []))",
      "Set(Int)",
    ],
    ["a Set of every item of a list", "xs.fold({}, $1.union([0.5, 1]))", "Set(Float)"],
    [
      "a Set of tags, whichever comes first",
      "xs.fold({}, $1.union([Some($2.id), None]))",
      "Set(Option(Int))",
    ],
    [
      "a Map it reaches through a name",
      "xs.fold({}, let m = $1 in m.insert($2.cat, $2.id))",
      "Map(Text, Int)",
    ],
    [
      "a tuple's item it takes apart",
      "xs.fold(({}, 0), match $1 with | (m, k) -> (m.insert($2.cat, $2.id), k + 1))",
      "Tuple(Map(Text, Int), Int)",
    ],
    [
      "a Map its update puts wider values in",
      "ps.fold({}, if $1.has($2.cat) then $1.update($2.cat, $1 + $2.price) else $1.insert($2.cat, 0))",
      "Map(Text, Float)",
    ],
    [
      "a Map it takes an entry out of first",
      "xs.fold({}, $1.remove($2.cat).insert($2.cat, $2.id))",
      "Map(Text, Int)",
    ],
    ["a Set it filters first", "xs.fold({}, $1.filter($1 > 1).add($2.id))", "Set(Int)"],
    [
      "a Map that is one of two values of it",
      "xs.fold({}, (if yes then $1 else $1.remove($2.cat)).insert($2.cat, 1))",
      "Map(Text, Int)",
    ],
    [
      "what a fold inside its own starts from it",
      "[xs].fold({}, $2.fold($1, $1.insert($2.id, $2.cat)))",
      "Map(Int, Text)",
    ],
  ])("%s", (_, fold, type) => {
    expect(typeOf(fold)).toEqual([`E0201 Expected Text but got ${type}`]);
  });

  it("so a member read off it has that type's result", () => {
    expect(typeOf("xs.fold({}, $1.insert($2.id, true)).keys")).toEqual([
      "E0201 Expected Text but got List(Int)",
    ]);
  });

  it("and not what a fragment inside its own uses its own $1 as", () => {
    expect(
      typeOf("xs.fold({}, $1.insert($2.id, [1].fold(byCat, $1.insert($2.show, $2)).size))"),
    ).toEqual(["E0201 Expected Text but got Map(Int, Int)"]);
  });
});

describe("the rest of what a fold with a {} starts from", () => {
  it.each([
    [
      "a tag no union declares",
      "index := xs.fold({byId: {}, cats: {}, n: Nope}, $1.copy({cats: $1.cats.add($2.cat)})).copy({n: 1})",
      "E0116",
    ],
    [
      "a tag without its payload",
      "found := xs.fold({m: {}, f: Hit}, $1.copy({m: $1.m.insert($2.cat, 1)})).f",
      "E0213",
    ],
    [
      "a Decoder as a key",
      "n := xs.fold({m: {}, l: {Decoder.Text: 1}}, $1.copy({m: $1.m.insert($2.cat, 1)})).m.size",
      "E0204",
    ],
    [
      "an Int that is no safe integer",
      "n := xs.fold({m: {}, k: 9007199254740993}, {m: $1.m.insert($2.cat, 1), k: $1.k + 0.5}).m.size",
      "E0217",
    ],
  ])("is refused for %s", (_, body, code) => {
    expect(errors(inReducer(body)).map((e) => e.code)).toEqual([code]);
  });
});

describe("a {} that nothing gives a type", () => {
  const untyped = (at: string) => ({
    code: "E0246",
    message:
      "`fold` starts from {}, the empty Map, Set and record alike, and nothing says which this one is — " +
      "start from a value with a type, such as `empty()` with `fn empty() -> Map(Text, Int) = {}`",
    at,
  });

  it.each([
    ["the init", "n := xs.fold({}, $1).size", ["{"]],
    ["a member that a Map and a Set both have", "n := xs.fold({}, $1.remove($2.id)).size", ["{"]],
    ["a record's field", "n := xs.fold({a: {}, n: 0}, $1.copy({n: $1.n + 1})).n", ["{"]],
    ["two items of a tuple", "n := match xs.fold(({}, {}), $1) with | (a, b) -> 1", ["{", "{"]],
  ])("is E0246 at %s", (_, body, places) => {
    expect(errors(inReducer(body))).toEqual(places.map(untyped));
  });

  it.each([
    ["Map's keys", "n := [].fold({}, $1.insert($2, 1)).size", "the keys of this Map"],
    ["Set's members", "n := [].fold({}, $1.add($2)).size", "the members of this Set"],
  ])("is E0246 where nothing types a %s", (_, body, what) => {
    expect(errors(inReducer(body))).toEqual([
      {
        code: "E0246",
        message:
          `\`fold\` starts from {}, and nothing says what ${what} are — ` +
          "start from a value with a type, such as `empty()` with `fn empty() -> Map(Text, Int) = {}`",
        at: "{",
      },
    ]);
  });

  it("is not reported beside an error in the receiver or the fragment", () => {
    expect(errors(inReducer("n := nope.fold({}, $1).size")).map((e) => e.code)).toEqual(["E0103"]);
    expect(errors(inReducer("n := xs.fold({}, nope).size")).map((e) => e.code)).toEqual(["E0103"]);
  });

  it("is typed by a fn that declares what the empty value is", () => {
    const src = withReducer(
      `${DEFS}\nfn empty() -> Map(Text, Int) = {}`,
      "n := xs.fold(empty(), $1).size",
      { caps: "storage.write" },
    );
    expect(errors(src)).toEqual([]);
  });

  it.each([
    ["a place that takes none", "n := xs.fold({}, $2.id)"],
    ["a place that takes none, whatever the fragment says", "n := xs.fold({}, $1)"],
  ])("is E0201 in %s", (_, body) => {
    expect(errors(inReducer(body))).toEqual([
      { code: "E0201", message: "Expected Int but got {}, an empty Map, Set or record", at: "{" },
    ]);
  });
});

describe("{} is no operand", () => {
  it.each([
    ["n := {} * 3", 'Operator "*" expects a number'],
    ["n := 3 - {}", 'Operator "-" expects a number'],
    ["n := {} + 1", 'Operator "+" expects a number'],
    ["n := -{}", 'Operator "-" expects a number'],
    ["yes := {} & yes", 'Operator "&" expects Bool'],
    ["yes := !{}", 'Condition of "!" must be Bool'],
    ["n := if {} then 1 else 2", 'Condition of "if" must be Bool'],
  ])("%s", (body, message) => {
    expect(errors(inReducer(body))).toEqual([
      { code: "E0201", message: `${message} but got {}, an empty Map, Set or record`, at: "{" },
    ]);
  });

  it("has no order", () => {
    expect(errors(inReducer("yes := {} < 3"))).toEqual([
      {
        code: "E0201",
        message: 'Operator "<" has no order for {}, an empty Map, Set or record',
        at: "{",
      },
    ]);
  });

  it("is compared with ==, as the empty value of the other side's type", () => {
    expect(errors(inReducer("yes := byCat == {}"))).toEqual([]);
  });
});
