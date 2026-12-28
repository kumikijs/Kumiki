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
effect save cap=storage.write in=Map(Text, Int) out=Result(Unit, Text) map-request={key: "k", value: $1}
fn total(m: Map(Text, Int)) -> Int = m.size
fn step(acc: Map(Int, Text), x: Item) -> Map(Int, Text) = acc.insert(x.id, x.cat)`;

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
