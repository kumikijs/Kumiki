import { compile } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { checkSource, codesOf } from "./helpers/diagnostics.ts";
import { withButtonApp } from "./helpers/programs.ts";

const DECLS = `slot xs   : List(Int)         = []
slot ts   : List(Text)        = []
slot st   : Set(Int)          = []
slot m    : Map(Text, Int)    = {}
slot opt  : Option(Int)       = None
slot res  : Result(Int, Text) = Err("e")
slot txt  : Text              = ""
slot inst : Time              = Time.now
slot dur  : Duration          = Duration.s(1)`;

const DEFAULTS: Record<string, string> = {
  Text: '""',
  Int: "0",
  Float: "0.0",
  Bool: "false",
  "List(Int)": "[]",
  "List(Text)": "[]",
  "List(List(Int))": "[]",
  "List(Tuple(Text, Int))": "[]",
  "List(Tuple(Int, Int))": "[]",
  "Set(Int)": "[]",
  "Map(Text, Int)": "{}",
  "Option(Int)": "None",
  "Option(Float)": "None",
  "Result(Int, Text)": 'Err("e")',
  Time: "now",
  Duration: "Duration.s(1)",
};

const program = (body: string): string =>
  `${DECLS}
${body}
tile Btn = button(text="go")
tile App = column(Btn)
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []`;

/** `sink` is declared `<sinkType>`, and the expression is assigned into it. */
const withSink = (sinkType: string, expr: string): string =>
  program(`slot sink : ${sinkType} = ${DEFAULTS[sinkType]}
reducer act on=ui.click(Btn)
    do= sink := ${expr}`);

/** The member resolved to something, and that something is not `sinkType`. */
const rejects = (sinkType: string, expr: string): boolean =>
  codesOf(withSink(sinkType, expr)).includes("E0201");

/** The member resolved to exactly `sinkType` — nothing at all is reported. */
const accepts = (sinkType: string, expr: string): string[] => codesOf(withSink(sinkType, expr));

describe("a member whose result the receiver decides resolves to that result", () => {
  it.each([
    "xs.is-empty",
    "txt.is-empty",
    "opt.is-some",
    "opt.is-none",
    "res.is-ok",
    "res.is-err",
    'm.has("k")',
    "st.has(1)",
    "xs.contains(1)",
    'txt.contains("a")',
    'txt.starts-with("a")',
    'txt.ends-with("a")',
  ])("%s is a Bool", (expr) => {
    expect(rejects("Text", expr)).toBe(true);
  });

  it.each(["xs.length", "txt.length", "m.size", "st.size"])("%s is an Int", (expr) => {
    expect(rejects("Text", expr)).toBe(true);
  });

  it.each([
    "xs.get(0)",
    "xs.head",
    "xs.last",
    "xs.find($1 > 1)",
  ])("%s is an Option(Int), not an Int", (expr) => {
    expect(rejects("Int", expr)).toBe(true);
  });

  it.each(["txt.parse-int", "txt.parse-float"])("%s is an Option, not a bare number", (expr) => {
    expect(rejects("Int", expr)).toBe(true);
  });

  it.each([
    "xs.tail",
    "xs.reverse",
    "xs.sort",
    "xs.unique",
    "xs.push(1)",
    "xs.prepend(1)",
    "xs.concat(xs)",
    "xs.slice(0, 1)",
    "xs.filter($1 > 1)",
    "xs.sort-by($1)",
  ])("%s is a List(Int)", (expr) => {
    expect(rejects("Text", expr)).toBe(true);
  });

  it.each([
    'm.insert("k", 1)',
    'm.remove("k")',
    'm.update("k", $1 + 1)',
    "m.merge(m)",
    "m.filter($2 > 1)",
  ])("%s is a Map", (expr) => {
    expect(rejects("Text", expr)).toBe(true);
  });

  it.each([
    "st.add(1)",
    "st.remove(1)",
    "st.toggle(1)",
    "st.union(st)",
    "st.intersect(st)",
    "st.diff(st)",
  ])("%s is a Set", (expr) => {
    expect(rejects("Text", expr)).toBe(true);
  });

  it.each(["opt.or(opt)", "opt.filter($1 > 1)"])("%s is an Option(Int), not an Int", (expr) => {
    expect(rejects("Int", expr)).toBe(true);
  });

  it.each([
    "txt.upper",
    "txt.lower",
    "txt.trim",
    'txt.replace("a", "b")',
    "txt.slice(0, 1)",
    "txt.url-encode",
  ])("%s is a Text", (expr) => {
    expect(rejects("Int", expr)).toBe(true);
  });

  it.each([
    "m.keys",
    "m.values",
    "m.entries",
    "st.to-list",
    "opt.to-list",
    'txt.split(",")',
    "xs.chunk(2)",
  ])("%s is a List", (expr) => {
    expect(rejects("Text", expr)).toBe(true);
  });

  it.each(['ts.join(",")'])("%s is a Text", (expr) => {
    expect(rejects("Int", expr)).toBe(true);
  });

  it.each([
    "inst.plus(dur)",
    "inst.minus(dur)",
    "inst.diff(inst)",
    "inst.to-ms",
    "dur.to-ms",
  ])("%s is not a Text", (expr) => {
    expect(rejects("Text", expr)).toBe(true);
  });

  it('inst.format("yyyy") is a Text', () => {
    expect(rejects("Int", 'inst.format("yyyy")')).toBe(true);
  });

  it.each(["res.to-option", "res.or(res)"])("%s is not the ok type", (expr) => {
    expect(rejects("Int", expr)).toBe(true);
  });

  it("res.get-err is the error type, not the ok type", () => {
    expect(rejects("Int", "res.get-err")).toBe(true);
  });
});

describe("every entry answers its member's exact type", () => {
  it.each([
    // Text
    ["Int", "txt.length"],
    ["Bool", "txt.is-empty"],
    ["Bool", 'txt.starts-with("a")'],
    ["Bool", 'txt.ends-with("a")'],
    ["Bool", 'txt.contains("a")'],
    ["Text", "txt.upper"],
    ["Text", "txt.lower"],
    ["Text", "txt.trim"],
    ["Text", 'txt.replace("a", "b")'],
    ["Text", "txt.slice(0, 1)"],
    ["List(Text)", 'txt.split(",")'],
    ["Option(Int)", "txt.parse-int"],
    ["Option(Float)", "txt.parse-float"],
    // Time
    ["Time", "inst.plus(dur)"],
    ["Time", "inst.minus(dur)"],
    ["Duration", "inst.diff(inst)"],
    ["Text", 'inst.format("yyyy")'],
    ["Int", "inst.to-ms"],
    // Duration
    ["Int", "dur.to-ms"],
    // Map
    ["Int", "m.size"],
    ["Bool", "m.is-empty"],
    ["Bool", 'm.has("k")'],
    ["List(Text)", "m.keys"],
    ["List(Int)", "m.values"],
    ["List(Tuple(Text, Int))", "m.entries"],
    ["Option(Int)", 'm.get("k")'],
    ["Map(Text, Int)", 'm.insert("k", 1)'],
    ["Map(Text, Int)", 'm.remove("k")'],
    ["Map(Text, Int)", 'm.update("k", $1 + 1)'],
    ["Map(Text, Int)", "m.merge(m)"],
    ["Map(Text, Int)", "m.filter($2 > 1)"],
    // Set
    ["Int", "st.size"],
    ["Bool", "st.has(1)"],
    ["Set(Int)", "st.add(1)"],
    ["Set(Int)", "st.remove(1)"],
    ["Set(Int)", "st.toggle(1)"],
    ["Set(Int)", "st.union(st)"],
    ["Set(Int)", "st.intersect(st)"],
    ["Set(Int)", "st.diff(st)"],
    ["List(Int)", "st.to-list"],
    // List
    ["Int", "xs.length"],
    ["Bool", "xs.is-empty"],
    ["Bool", "xs.contains(1)"],
    ["Option(Int)", "xs.get(0)"],
    ["Option(Int)", "xs.head"],
    ["Option(Int)", "xs.last"],
    ["Option(Int)", "xs.find($1 > 1)"],
    ["List(Int)", "xs.tail"],
    ["List(Int)", "xs.push(1)"],
    ["List(Int)", "xs.prepend(1)"],
    ["List(Int)", "xs.concat(xs)"],
    ["List(Int)", "xs.slice(0, 1)"],
    ["List(Int)", "xs.reverse"],
    ["List(Int)", "xs.sort"],
    ["List(Int)", "xs.sort-by($1)"],
    ["List(Int)", "xs.unique"],
    ["List(Int)", "xs.filter($1 > 1)"],
    ["Text", 'ts.join(",")'],
    ["List(List(Int))", "xs.chunk(2)"],
    // Option
    ["Bool", "opt.is-some"],
    ["Bool", "opt.is-none"],
    ["Int", "opt.get"],
    ["Option(Int)", "opt.filter($1 > 1)"],
    ["Option(Int)", "opt.or(opt)"],
    ["List(Int)", "opt.to-list"],
    // Result
    ["Bool", "res.is-ok"],
    ["Bool", "res.is-err"],
    ["Int", "res.get"],
    ["Text", "res.get-err"],
    ["Result(Int, Text)", "res.or(res)"],
    ["Option(Int)", "res.to-option"],
  ])("%s := %s is accepted", (sink, expr) => {
    expect(accepts(sink, expr)).toEqual([]);
  });
});

describe("the element type comes from the receiver, not from the member", () => {
  it("m.keys is a List(Text) on a Map(Text, Int)", () => {
    expect(codesOf(withSink("List(Int)", "m.keys"))).toContain("E0201");
  });

  it("m.entries pairs the key type with the value type, in that order", () => {
    expect(codesOf(withSink("List(Tuple(Int, Int))", "m.entries"))).toContain("E0201");
  });

  it("ts.head is an Option(Text), so it does not fit an Option(Int) slot", () => {
    expect(codesOf(withSink("Option(Int)", "ts.head"))).toContain("E0201");
  });
});

describe("both spellings of an argument-less member answer the same type", () => {
  it.each([
    ["Int", "xs.head"],
    ["Text", "xs.reverse"],
    ["Text", "m.keys"],
    ["Text", "opt.is-some"],
    ["Text", "xs.length"],
    ["Int", "txt.upper"],
  ])("%s := %s resolves the same with and without parentheses", (sink, expr) => {
    expect(rejects(sink, expr)).toBe(true);
    expect(rejects(sink, `${expr}()`)).toBe(true);
  });
});

describe("a decided result reaches a loop variable too", () => {
  const inLoop = (body: string): string[] =>
    codesOf(
      program(`slot sink : Int = 0
reducer act on=ui.click(Btn)
    do= ${body}`),
    );

  it("binds the element of a filtered List", () => {
    expect(inLoop("for x in xs.filter($1 > 1) { sink := x }")).toEqual([]);
    expect(inLoop("for x in xs.filter($1 > 1) { sink := x.nope }")).toContain("E0108");
  });

  it("binds a Map's key type over .keys", () => {
    expect(inLoop("for k in m.keys { sink := k.length }")).toEqual([]);
    expect(inLoop("for k in m.keys { sink := k }")).toContain("E0201");
  });

  it("binds a Tuple of the key and value types over .entries", () => {
    expect(inLoop("for e in m.entries { sink := e }")).toContain("E0201");
  });

  it("binds a List over .chunk and a Text over .split", () => {
    expect(inLoop("for g in xs.chunk(2) { sink := g.length }")).toEqual([]);
    expect(inLoop('for p in txt.split(",") { sink := p.length }')).toEqual([]);
  });
});

describe("the receiver decides how many arguments .get takes", () => {
  const messages = (expr: string): string[] =>
    checkSource(withSink("Text", expr)).map((e) => e.message);

  it("reports an argument passed to the unwrapping reading", () => {
    expect(codesOf(withSink("Text", "opt.get(1)"))).toEqual(["E0213"]);
    expect(messages("opt.get(1)")[0]).toContain('".get(key)" is the "Map" reading');
  });

  it("reports the unwrapping spelling on a keyed receiver", () => {
    expect(codesOf(withSink("Text", "m.get()"))).toEqual(["E0213"]);
    expect(codesOf(withSink("Text", "xs.get()"))).toEqual(["E0213"]);
    expect(messages("xs.get()")[0]).toContain("expects 1 argument (index)");
  });

  it("says nothing about the reading on an undecidable receiver, and still counts", () => {
    expect(codesOf(withSink("Text", "$event.get(1)"))).toEqual([]);
    expect(codesOf(withSink("Text", "$event.get(1, 2)"))).toEqual(["E0213"]);
  });

  it("accepts each reading written for its own receiver", () => {
    expect(accepts("Option(Int)", 'm.get("k")')).toEqual([]);
    expect(accepts("Option(Int)", "xs.get(0)")).toEqual([]);
    expect(accepts("Int", "opt.get")).toEqual([]);
    expect(accepts("Int", "res.get")).toEqual([]);
  });
});

describe("what stays undecidable", () => {
  // Nothing about the receiver is known, so nothing about the result is.
  it("says nothing about a member on an untyped receiver", () => {
    expect(codesOf(withSink("Text", "$event.head"))).toEqual([]);
  });

  it("says nothing about a fold from `{}`, the empty Map and the empty Set alike", () => {
    expect(codesOf(withSink("Text", "xs.fold({}, $2)"))).toEqual([]);
  });

  // A record meant in place of a name nothing has may have a field of a member's name.
  it.each([
    ["ordr.floor", "E0103"],
    ["ordr.floor()", "E0103"],
    ["bare.nope.floor", "E0108"],
    ["Bare.floor", "E0116"],
    ["let q = ordr in q.floor", "E0103"],
    ["let q = ordr in let r = q in r.floor", "E0103"],
  ])("leaves %s to the one report of its receiver, %s", (expr, code) => {
    const src = withSink("Text", expr);
    expect(codesOf(`type Bare = {a: Int}\n${src}\nslot bare : Bare = {a: 1}`)).toEqual([code]);
  });

  it("leaves a name bound to such a receiver to it as well", () => {
    const src = (body: string) =>
      codesOf(withButtonApp(`slot t : Text = ""\nreducer r on=ui.click(B) do= ${body}`));
    expect(src("let q = ordr\n        t := q.floor")).toEqual(["E0103"]);
    expect(src("for q in ordrs { t := q.floor }")).toEqual(["E0103"]);
    expect(src("let q = ordr\n        let q = [1].fold({}, $1)\n        t := q.floor")).toEqual([
      "E0103",
      "E0201",
    ]);
  });

  // What has these members gives them one type, whichever it is.
  it.each([
    ["Int", "xs.fold({}, $1).show"],
    ["Int", "xs.fold({}, $1).show()"],
    ["Text", "xs.fold({}, $1).floor"],
    ["Text", "xs.fold({}, $1).to-ms"],
    ["Text", "xs.fold({}, $1).pow(2)"],
    ["Text", "{total: xs.fold({}, $1)}.total.pow(2)"],
    ["Text", "[].head.get.pow(2)"],
  ])("types a member of an undecided receiver that is of one type: a %s refuses %s", (sink, expr) => {
    expect(codesOf(withSink(sink, expr))).toEqual(["E0201"]);
  });
});

/** Three results, each written into a slot of another type. */
const WRONG_SLOT_WRITES = withButtonApp(`slot xs  : List(Int)   = []
slot opt : Option(Int) = None
slot n   : Int         = 0
slot t   : Text        = ""
reducer a on=ui.click(B) do= n := xs.head
reducer b on=ui.click(B) do= t := opt.is-some
reducer c on=ui.click(B) do= n := xs.get(0)`);

describe("a receiver-decided result lands in a slot of its own type", () => {
  it("check reports all three writes", () => {
    const codes = codesOf(WRONG_SLOT_WRITES);
    expect(codes.filter((c) => c === "E0201")).toHaveLength(3);
  });

  it("build refuses to emit it", () => {
    const r = compile(WRONG_SLOT_WRITES, { runtimeSpecifier: "./runtime.js" });
    expect(r.kind).toBe("fail");
    if (r.kind !== "fail") return;
    expect(r.errors.map((e) => e.code)).toContain("E0201");
  });
});

describe("what must keep compiling", () => {
  it.each([
    [
      "head into an Option",
      `slot xs : List(Int) = []\nslot o : Option(Int) = None`,
      "o := xs.head",
    ],
    [
      "get into an Option",
      `slot xs : List(Int) = []\nslot o : Option(Int) = None`,
      "o := xs.get(0)",
    ],
    [
      "keys into a List of the key type",
      `slot m : Map(Text, Int) = {}\nslot ks : List(Text) = []`,
      "ks := m.keys",
    ],
    [
      "values into a List of the value type",
      `slot m : Map(Text, Int) = {}\nslot vs : List(Int) = []`,
      "vs := m.values",
    ],
    ["sort into the same List", `slot xs : List(Int) = []`, "xs := xs.sort"],
    ["insert into the same Map", `slot m : Map(Text, Int) = {}`, 'm := m.insert("k", 1)'],
    ["to-list into a List", `slot s : Set(Int) = []\nslot xs : List(Int) = []`, "xs := s.to-list"],
    ["is-empty into a Bool", `slot xs : List(Int) = []\nslot b : Bool = false`, "b := xs.is-empty"],
    ["length into an Int", `slot xs : List(Int) = []\nslot n : Int = 0`, "n := xs.length"],
    [
      "the chained unwrap the spec leans on",
      `slot m : Map(Text, Int) = {}\nslot n : Int = 0`,
      'n := m.get("k").get-or(0)',
    ],
    [
      "find into an Option",
      `slot xs : List(Int) = []\nslot o : Option(Int) = None`,
      "o := xs.find($1 > 1)",
    ],
    [
      "the membership test the spec's own example is written as",
      `slot xs : List(Int) = []\nslot b : Bool = false`,
      "b := xs.find($1 > 1).is-some",
    ],
    [
      "the unwrapping .get, written without arguments",
      `slot o : Option(Int) = None\nslot n : Int = 0`,
      "n := o.get",
    ],
  ])("accepts %s", (_label, decls, body) => {
    const src = withButtonApp(`${decls}\nreducer a on=ui.click(B) do= ${body}`);
    expect(checkSource(src)).toEqual([]);
  });

  it("still emits a program built from these shapes", () => {
    const src =
      withButtonApp(`slot m : Map(Text, Int) = {}\nslot xs : List(Int) = []\nslot n : Int = 0
reducer a on=ui.click(B) do= n := m.get("k").get-or(xs.length)`);
    const r = compile(src, { runtimeSpecifier: "./runtime.js" });
    expect(r.kind).toBe("ok");
  });
});

describe("show on a record", () => {
  const written = (type: string, slot: string, expr: string) =>
    codesOf(`type Bare = {a: Int, name: Text}
type Own = {show: Int}
${withButtonApp(`slot bare : Bare = {a: 1, name: "x"}
slot own : Own = {show: 3}
slot ${slot} : ${type} = ${type === "Int" ? "0" : '""'}
fn bump(k: Int) -> Int = k + 1
reducer r on=ui.click(B) do= ${slot} := ${expr}`)}`);

  it.each([
    "bare.show",
    "bare.show()",
    "Bare.show(bare)",
    "{a: 1}.show",
  ])("%s is a Text", (expr) => {
    expect(written("Text", "t", expr)).toEqual([]);
    expect(written("Int", "n", expr)).toEqual(["E0201"]);
    expect(written("Int", "n", `bump(${expr})`)).toEqual(["E0201"]);
    expect(written("Int", "n", `${expr}.length`)).toEqual([]);
  });

  it("is the field a record declares by that name", () => {
    expect(written("Int", "n", "own.show")).toEqual([]);
    expect(written("Text", "t", "own.show")).toEqual(["E0201"]);
  });

  it.each([
    ["bare.nope", "E0108"],
    ["bare.floor", "E0108"],
    ["bare.floor()", "E0108"],
    ["bare.nope()", "E0801"],
  ])("%s, no field and no member, is one %s", (expr, code) => {
    expect(written("Text", "t", expr)).toEqual([code]);
  });
});
