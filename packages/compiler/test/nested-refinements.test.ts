import { compile } from "@kumikijs/compiler";
import {
  type AppShape,
  type BindSegment,
  type PathSegment,
  type SlotMeta,
  slotAccepts,
} from "@kumikijs/runtime";
import { beforeAll, describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { compileOrFail, importModule, LOADABLE } from "./helpers/module.ts";

const SRC = `
type Contact = {email: Text where email, age: Int where between(0, 120)}
type Lookup  = Pending | Found(Text where nonempty) | Pair(Int, Int where positive)
type Short   = Text where len-lt(4)
type Sheet   = {rows: List(Contact)}
type Tree    = {label: Text where nonempty, kids: List(Tree)}
type Box(T)  = {v: T}
type Handle  = nominal Text where len-gt(1)

slot form   : Contact                         = {email: "ada@example.com", age: 36}
slot look   : Lookup                          = Pending
slot tags   : List(Short)                     = []
slot uniq   : Set(Text where nonempty)        = {}
slot opt    : Option(Int where positive)      = None
slot res    : Result(Short, Text where email) = Ok("a")
slot pair   : Tuple(Text, Int where negative) = ("a", -1)
slot byId   : Map(Int where positive, Short)  = {}
slot sheet  : Sheet                           = {rows: []}
slot tree   : Tree                            = {label: "root", kids: []}
slot box    : Box(Text where nonempty)        = {v: "x"}
slot named  : {h: Handle}                     = {h: "ab"}
slot nums   : Set(Int where positive)         = {}
slot people : Set({n: Text where nonempty})   = {}
slot byName : Map({n: Text where nonempty}, Int) = {}
slot cellAt : Map({x: Int, y: Int}, Short)       = {}
slot plain  : {n: Int, kids: List(Text)}      = {n: 1, kids: []}
slot handle : Handle                          = "ab"

tile App = text("x")

app Nested
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** Compile `src`, import the module, and hand back its slot table. */
async function load(src: string): Promise<Record<string, SlotMeta>> {
  const mod = await importModule<{ default: AppShape }>(compileOrFail(src, LOADABLE), "nested");
  return mod.default.slots;
}

/** A program around `defs`, with nothing else in it. */
const program = (defs: string): string => `
${defs}

tile App = text("x")

app Nested
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

let slots: Record<string, SlotMeta>;

beforeAll(async () => {
  slots = await load(SRC);
}, 30_000);

const meta = (name: string): SlotMeta => defined(slots[name], `slot "${name}"`);
/** The gate every check reads (`slotAccepts`), on a slot that has to have one. */
const refineOf = (name: string): ((v: unknown) => boolean) => {
  defined(meta(name).refineFailure, `slot "${name}"'s failure reader`);
  return (v) => slotAccepts(meta(name), v);
};
const failureOf = (name: string, v: unknown) =>
  defined(meta(name).refineFailure, `slot "${name}"'s failure reader`)(v);

describe("a refinement on a record field", () => {
  it("gates the slot on every field", () => {
    const refine = refineOf("form");
    expect(refine({ email: "ada@example.com", age: 36 })).toBe(true);
    expect(refine({ email: "nope", age: 36 })).toBe(false);
    expect(refine({ email: "ada@example.com", age: 999 })).toBe(false);
  });

  it("names the predicate and the field it failed at, in field order", () => {
    expect(failureOf("form", { email: "nope", age: 999 })).toEqual({
      kind: "email",
      args: [],
      path: ["email"],
    });
    expect(failureOf("form", { email: "ada@example.com", age: 999 })).toEqual({
      kind: "between",
      args: [0, 120],
      path: ["age"],
    });
    expect(failureOf("form", { email: "ada@example.com", age: 36 })).toBeUndefined();
  });

  it("reads a field's type through a name", () => {
    expect(failureOf("named", { h: "a" })).toEqual({ kind: "len-gt", args: [1], path: ["h"] });
  });
});

describe("a refinement on a union payload", () => {
  it("is checked for the variant that carries it, and only that one", () => {
    const refine = refineOf("look");
    expect(refine({ _tag: "Pending" })).toBe(true);
    expect(refine({ _tag: "Found", _0: "ada" })).toBe(true);
    expect(refine({ _tag: "Found", _0: "" })).toBe(false);
    expect(failureOf("look", { _tag: "Found", _0: "" })).toEqual({
      kind: "nonempty",
      args: [],
      path: [{ variant: "Found" }],
    });
  });

  it("names the payload by position when the variant carries several", () => {
    expect(refineOf("look")({ _tag: "Pair", _0: -5, _1: 1 })).toBe(true);
    expect(failureOf("look", { _tag: "Pair", _0: 1, _1: 0 })).toEqual({
      kind: "positive",
      args: [],
      path: [{ variant: "Pair", payload: 1 }],
    });
  });
});

describe("a refinement on a container element", () => {
  it("checks every element of a List, and names the index", () => {
    expect(refineOf("tags")(["abc", "de"])).toBe(true);
    expect(failureOf("tags", ["abc", "abcd"])).toEqual({ kind: "len-lt", args: [4], path: [1] });
  });

  it("checks a Set's text members, which are an object's keys at runtime", () => {
    expect(refineOf("uniq")({ a: true })).toBe(true);
    expect(failureOf("uniq", { a: true, "": true })).toEqual({
      kind: "nonempty",
      args: [],
      path: [{ member: "" }],
    });
  });

  it("checks Option's Some, and not None", () => {
    expect(refineOf("opt")({ _tag: "None" })).toBe(true);
    expect(refineOf("opt")({ _tag: "Some", _0: 3 })).toBe(true);
    expect(failureOf("opt", { _tag: "Some", _0: 0 })).toEqual({
      kind: "positive",
      args: [],
      path: [{ variant: "Some" }],
    });
  });

  it("checks Result's Ok and Err against their own types", () => {
    expect(refineOf("res")({ _tag: "Ok", _0: "abc" })).toBe(true);
    expect(failureOf("res", { _tag: "Ok", _0: "abcd" })).toEqual({
      kind: "len-lt",
      args: [4],
      path: [{ variant: "Ok" }],
    });
    expect(failureOf("res", { _tag: "Err", _0: "nope" })).toEqual({
      kind: "email",
      args: [],
      path: [{ variant: "Err" }],
    });
  });

  it("checks a Tuple's members by position", () => {
    expect(refineOf("pair")(["", -1])).toBe(true);
    expect(failureOf("pair", ["a", 1])).toEqual({ kind: "negative", args: [], path: [1] });
  });

  it("checks a Map's values, and its keys as the type they were declared", () => {
    expect(refineOf("byId")({ 1: "abc", 2: "de" })).toBe(true);
    expect(failureOf("byId", { 1: "abcd" })).toEqual({
      kind: "len-lt",
      args: [4],
      path: [{ entry: 1 }],
    });
    expect(failureOf("byId", { 0: "a" })).toEqual({
      kind: "positive",
      args: [],
      path: [{ key: 0 }],
    });
  });
});

describe("a Map's structured keys, read back from the JSON they are keyed by", () => {
  it("checks a refined record key as the record it encodes", () => {
    expect(refineOf("byName")({ '{"n":"ada"}': 1 })).toBe(true);
    expect(failureOf("byName", { '{"n":"ada"}': 1, '{"n":""}': 2 })).toEqual({
      kind: "nonempty",
      args: [],
      path: [{ key: { n: "" } }, "n"],
    });
  });

  it("names the record key an entry that fails its value's refinement is under", () => {
    expect(refineOf("cellAt")({ '{"x":0,"y":1}': "abc" })).toBe(true);
    expect(failureOf("cellAt", { '{"x":0,"y":1}': "abcd" })).toEqual({
      kind: "len-lt",
      args: [4],
      path: [{ entry: { x: 0, y: 1 } }],
    });
  });
});

describe("positions nest, and a type may be recursive", () => {
  it("joins the path outward-in", () => {
    const ok = { email: "ada@example.com", age: 36 };
    expect(refineOf("sheet")({ rows: [ok, ok] })).toBe(true);
    expect(failureOf("sheet", { rows: [ok, ok, { ...ok, email: "nope" }] })).toEqual({
      kind: "email",
      args: [],
      path: ["rows", 2, "email"],
    });
  });

  it("checks a recursive type at every depth the value has", () => {
    const leaf = (label: string) => ({ label, kids: [] });
    expect(refineOf("tree")({ label: "a", kids: [leaf("b"), leaf("c")] })).toBe(true);
    expect(
      failureOf("tree", { label: "a", kids: [leaf("b"), { label: "c", kids: [leaf("")] }] }),
    ).toEqual({ kind: "nonempty", args: [], path: ["kids", 1, "kids", 0, "label"] });
  });

  it("follows a generic applied to a refined argument", () => {
    expect(refineOf("box")({ v: "x" })).toBe(true);
    expect(failureOf("box", { v: "" })).toEqual({ kind: "nonempty", args: [], path: ["v"] });
  });
});

describe("a Set's members, in either runtime form", () => {
  it("reads a numeric member back as a number from a key", () => {
    expect(refineOf("nums")({ 1: true, 2: true })).toBe(true);
    expect(failureOf("nums", { 1: true, 0: true })).toEqual({
      kind: "positive",
      args: [],
      path: [{ member: 0 }],
    });
  });

  it("reads an array's members as themselves", () => {
    expect(refineOf("nums")([1, 2])).toBe(true);
    expect(failureOf("nums", [1, -2])?.path).toEqual([{ member: -2 }]);
  });

  it("does not mistake an array entry's index for a member", () => {
    // `s.add(2)` on the literal `[1]` spreads it: `{"0": 1, "2": true}`.
    expect(refineOf("nums")({ 0: 1, 2: true })).toBe(true);
  });

  it("reads a record member back from the JSON it is keyed by", () => {
    expect(refineOf("people")({ '{"n":"ada"}': true })).toBe(true);
    expect(refineOf("people")([{ n: "ada" }])).toBe(true);
    expect(failureOf("people", { '{"n":"ada"}': true, '{"n":""}': true })).toEqual({
      kind: "nonempty",
      args: [],
      path: [{ member: { n: "" } }, "n"],
    });
  });
});

describe("a slot the walk does not gate", () => {
  it("carries no gate at all when no predicate is written anywhere in its type", () => {
    expect(meta("plain").refine).toBeUndefined();
    expect(meta("plain").refineFailure).toBeUndefined();
  });

  it("keeps the chain's own gate when every predicate sits on the type itself", () => {
    expect(meta("handle").refineFailure).toBeUndefined();
    expect(defined(meta("handle").refine, "handle's refinement")("a")).toBe(false);
  });

  it("is gated by the walk alone when it does carry one inside", () => {
    // Nothing else for a reader to consult and disagree with.
    expect(meta("form").refine).toBeUndefined();
    expect(meta("form").refineAll).toBeUndefined();
  });
});

describe("a value of the wrong shape", () => {
  it("is refused at the position whose shape it lacks, not passed or thrown", () => {
    expect(failureOf("tags", {})).toEqual({ kind: "len-lt", args: [4], path: [] });
    expect(failureOf("tags", "abcdefg")).toEqual({ kind: "len-lt", args: [4], path: [] });
    expect(failureOf("byId", 5)).toEqual({ kind: "positive", args: [], path: [] });
    expect(failureOf("opt", 3)).toEqual({ kind: "positive", args: [], path: [] });
    expect(failureOf("look", { tag: "Found" })).toEqual({ kind: "nonempty", args: [], path: [] });
    expect(failureOf("form", null)).toEqual({ kind: "email", args: [], path: [] });
    expect(failureOf("sheet", { rows: [null] })).toEqual({
      kind: "email",
      args: [],
      path: ["rows", 0],
    });
  });
});

describe("the helpers a walk is made of", () => {
  it("stop at a directly recursive record's missing field instead of recursing", async () => {
    const loop = await load(
      program(`type Loop = {next: Loop, name: Text where nonempty}
slot l : Option(Loop) = None`),
    );
    const failure = defined(loop.l?.refineFailure, "l's failure reader");
    const some = (v: unknown) => ({ _tag: "Some", _0: v });
    expect(failure(some({ next: { name: "a" }, name: "root" }))).toEqual({
      kind: "nonempty",
      args: [],
      path: [{ variant: "Some" }, "next", "next"],
    });
  });

  it("are declared so that a name aliasing one still being lowered loads", async () => {
    const aliased = await load(
      program(`type B = {x: Option(A), n: Text where nonempty}
type A = B
slot b : B = {x: None, n: "a"}`),
    );
    const failure = defined(aliased.b?.refineFailure, "b's failure reader");
    expect(failure({ x: { _tag: "Some", _0: { x: { _tag: "None" }, n: "" } }, n: "a" })).toEqual({
      kind: "nonempty",
      args: [],
      path: ["x", { variant: "Some" }, "n"],
    });
  });

  it("follow distinct named types however deep they nest", async () => {
    const depth = 33;
    const defs = Array.from({ length: depth }, (_, i) =>
      i + 1 < depth ? `type A${i + 1} = {x: A${i + 2}}` : `type A${i + 1} = {x: Text where email}`,
    );
    const deep = await load(
      program(
        `${defs.join("\n")}\nslot a : A1 = ${"{x: ".repeat(depth)}"ada@example.com"${"}".repeat(depth)}`,
      ),
    );
    const failure = defined(deep.a?.refineFailure, "a's failure reader");
    let value: unknown = "nope";
    for (let i = 0; i < depth; i++) value = { x: value };
    expect(failure(value)).toEqual({ kind: "email", args: [], path: Array(depth).fill("x") });
  });
});

describe("a generic that applies itself to a growing argument", () => {
  const growing = (arg: string) =>
    program(`type T(A) = {v: A, next: Option(T(List(A)))}
slot t : T(${arg}) = {v: ${arg === "Int" ? "1" : '"a"'}, next: None}`);

  it("is E0803 at build time when a refinement lies along it", () => {
    const result = compile(growing("Text where nonempty"), {
      runtimeSpecifier: "@kumikijs/runtime",
    });
    expect(result.kind).toBe("fail");
    const codes = result.kind === "fail" ? result.errors.map((e) => e.code) : [];
    expect(codes).toContain("E0803");
  });

  it("is not reported when nothing along it carries a refinement", () => {
    const result = compile(growing("Int"), { runtimeSpecifier: "@kumikijs/runtime" });
    const codes = result.kind === "fail" ? result.errors.map((e) => e.code) : [];
    expect(codes).not.toContain("E0803");
  });
});

describe("a gate asked about one bind path", () => {
  const FOCUS = program(`type Short   = Text where len-lt(12)
type City    = nominal Short where nonempty
type Place   = nominal {city: City, zip: Text where len-gt(3)}
type Addr    = Place
type Person  = {email: Text where email, addr: Addr}
type Account = {owner: Person, note: Text where nonempty}
type Post    = {title: Text where nonempty, body: Text where len-lt(10)}
type Entry   = Post

slot person : Person        = {email: "", addr: {city: "", zip: ""}}
slot acct   : Account       = {owner: {email: "", addr: {city: "", zip: ""}}, note: ""}
slot draft  : Option(Entry) = None`);

  let focused: Record<string, SlotMeta>;
  beforeAll(async () => {
    focused = await load(FOCUS);
  }, 30_000);

  const at = (slot: string, v: unknown, focus?: BindSegment[]) =>
    defined(focused[slot]?.refineFailure, `slot "${slot}"'s failure reader`)(v, focus);
  const GET = { get: true } as const;

  const person = (city: string) => ({ email: "nope", addr: { city, zip: "1" } });

  it("reaches a field through an alias and a nominal record, passing over its siblings", () => {
    // Whole value: the email is the first failure.
    expect(at("person", person("Paris"))?.path).toEqual(["email"]);
    // At the city: the failing email and the failing zip beside it are not on the path.
    expect(at("person", person("Paris"), ["addr", "city"])).toBeUndefined();
    // The zip is judged at its own path.
    expect(at("person", person("Paris"), ["addr", "zip"])).toEqual({
      kind: "len-gt",
      args: [3],
      path: ["addr", "zip"],
    });
  });

  it("still refuses the field's own failure, from every predicate its type chain carries", () => {
    // `City`'s own predicate, written on the nominal.
    expect(at("person", person(""), ["addr", "city"])).toEqual({
      kind: "nonempty",
      args: [],
      path: ["addr", "city"],
    });
    // `Short`'s, the named type the nominal wraps.
    expect(at("person", person("Ciudad de Mexico"), ["addr", "city"])).toEqual({
      kind: "len-lt",
      args: [12],
      path: ["addr", "city"],
    });
  });

  it("checks the shape of every type along the path", () => {
    const f = at("person", { email: "nope", addr: "not a record" }, ["addr", "city"]);
    expect(f?.path).toEqual(["addr"]);
  });

  it("follows a focus three fields deep", () => {
    const acct = (city: string) => ({ owner: person(city), note: "" });
    expect(at("acct", acct("Paris"))?.path).toEqual(["owner", "email"]);
    expect(at("acct", acct("Paris"), ["owner", "addr", "city"])).toBeUndefined();
    expect(at("acct", acct(""), ["owner", "addr", "city"])).toEqual({
      kind: "nonempty",
      args: [],
      path: ["owner", "addr", "city"],
    });
  });

  it("reaches a record field inside an Option's payload through .get", () => {
    const draft = (title: string) => ({ _tag: "Some", _0: { title, body: "far too long a body" } });
    expect(at("draft", draft("Hi"))?.path).toEqual([{ variant: "Some" }, "body"]);
    expect(at("draft", draft("Hi"), [GET, "title"])).toBeUndefined();
    expect(at("draft", draft(""), [GET, "title"])).toEqual({
      kind: "nonempty",
      args: [],
      path: [{ variant: "Some" }, "title"],
    });
  });

  it("answers an empty focus as it answers none", () => {
    for (const v of [
      person("Paris"),
      person(""),
      { email: "a@b.co", addr: { city: "P", zip: "1234" } },
    ]) {
      expect(at("person", v, [])).toEqual(at("person", v));
    }
  });

  it("enters Result's Ok through .get and passes over Err, which is beside that path", () => {
    // `res : Result(Short, Text where email)` in the fixture above.
    const res = (v: unknown, focus?: BindSegment[]) =>
      defined(meta("res").refineFailure, "res's failure reader")(v, focus);
    expect(res({ _tag: "Ok", _0: "abcdef" }, [GET])).toEqual({
      kind: "len-lt",
      args: [4],
      path: [{ variant: "Ok" }],
    });
    expect(res({ _tag: "Err", _0: "nope" }, [GET])).toBeUndefined();
    expect(res({ _tag: "Err", _0: "nope" })?.path).toEqual([{ variant: "Err" }]);
  });

  const unnamed: [string, string, unknown, BindSegment[], unknown[]][] = [
    [
      "a List element",
      "sheet",
      { rows: [{ email: "nope", age: 36 }] },
      ["rows", "size"],
      ["rows", 0, "email"],
    ],
    ["a Set member", "nums", [-1], ["x"], [{ member: -1 }]],
    ["a Map key", "byId", { "-1": "a" }, ["x"], [{ key: -1 }]],
    ["a Tuple member", "pair", ["a", 1], ["x"], [1]],
  ];
  for (const [position, slot, v, focus, path] of unnamed) {
    it(`checks ${position} whole, whatever steps the focus has left`, () => {
      const f = defined(meta(slot).refineFailure, `slot "${slot}"'s failure reader`)(v, focus);
      expect(f?.path).toEqual(path);
    });
  }
});

describe("a gate asked about one entry", () => {
  const ask = (slot: string, v: unknown, focus: PathSegment[]) =>
    defined(meta(slot).refineFailure, `slot "${slot}"'s failure reader`)(v, focus)?.path;

  it.each<[string, string, unknown, PathSegment, unknown[]]>([
    ["a List", "tags", ["too long", "too long"], { at: 1 }, [1]],
    ["a Map", "byId", { "1": "too long", "2": "too long" }, { at: 2 }, [{ entry: 2 }]],
    [
      "a Map a reducer adds a key to",
      "byId",
      { "-1": "a", "-2": "b" },
      { at: -2, put: true },
      [{ key: -2 }],
    ],
    ["a Set", "nums", { "-1": true, "-2": true }, { at: -2, put: true }, [{ member: -2 }]],
  ])("names that entry's failure alone in %s", (_in, slot, v, step, path) => {
    expect(ask(slot, v, [step])).toEqual(path);
  });

  it.each<[string, string, unknown, PathSegment]>([
    ["a List whose other element fails", "tags", ["too long", "ok"], { at: 1 }],
    ["a Map whose other entry fails", "byId", { "1": "too long", "2": "b" }, { at: 2, put: true }],
    ["a Map that no longer has it", "byId", { "-1": "too long" }, { at: 2, put: true }],
    ["a Set that no longer has it", "nums", { "-1": true }, { at: 2, put: true }],
    // What a control is bound to: its key was there before, and the control cannot change it.
    ["an entry of a Map under a key that fails", "byId", { "-1": "a" }, { at: -1 }],
  ])("takes %s", (_what, slot, v, step) => {
    expect(ask(slot, v, [step])).toBeUndefined();
  });
});

describe("a gate asked about a path into a program's own union", () => {
  const UNIONS = program(`type Post     = {title: Text where nonempty, body: Text where nonempty}
type Draft    = Some(Post) | None
type Maybe(a) = Some(a) | None
type Job      = Ok(Text where email) | Err(Text where nonempty)
type Tags     = Some(List(Text where email)) | None

slot draft : Draft       = None
slot mb    : Maybe(Post) = None
slot job   : Job         = Err("")
slot tags  : Tags        = None`);

  let unions: Record<string, SlotMeta>;
  beforeAll(async () => {
    unions = await load(UNIONS);
  }, 30_000);

  const at = (slot: string, v: unknown, focus?: PathSegment[]) =>
    defined(unions[slot]?.refineFailure, `slot "${slot}"'s failure reader`)(v, focus);
  const GET = { get: true } as const;
  const some = (v: unknown) => ({ _tag: "Some", _0: v });

  it.each([
    "draft",
    "mb",
  ])("enters %s's Some through .get as an Option's, passing over the payload's other fields", (slot) => {
    const post = some({ title: "a", body: "" });
    expect(at(slot, post)?.path).toEqual([{ variant: "Some" }, "body"]);
    expect(at(slot, post, [GET, "title"])).toBeUndefined();
    expect(at(slot, some({ title: "", body: "" }), [GET, "title"])).toEqual({
      kind: "nonempty",
      args: [],
      path: [{ variant: "Some" }, "title"],
    });
  });

  it("enters Ok through .get as a Result's, and passes over Err, which is beside that path", () => {
    expect(at("job", { _tag: "Err", _0: "" })?.path).toEqual([{ variant: "Err" }]);
    expect(at("job", { _tag: "Err", _0: "" }, [GET])).toBeUndefined();
    expect(at("job", { _tag: "Ok", _0: "nope" }, [GET])).toEqual({
      kind: "email",
      args: [],
      path: [{ variant: "Ok" }],
    });
  });

  it("enters only the List element an index after .get names", () => {
    const tags = some(["ada@example.com", "bob"]);
    expect(at("tags", tags)?.path).toEqual([{ variant: "Some" }, 1]);
    expect(at("tags", tags, [GET, { at: 0 }])).toBeUndefined();
    expect(at("tags", tags, [GET, { at: 1 }])?.path).toEqual([{ variant: "Some" }, 1]);
  });

  it("passes over the payloads of a union that reads as neither, which no step enters", () => {
    // `look : Lookup` in the first fixture.
    const found = { _tag: "Found", _0: "" };
    expect(failureOf("look", found)?.path).toEqual([{ variant: "Found" }]);
    expect(
      defined(meta("look").refineFailure, "look's failure reader")(found, [GET]),
    ).toBeUndefined();
  });
});

describe("a gate asked about a path with an index step", () => {
  const at = (slot: string, v: unknown, focus?: PathSegment[]) =>
    defined(meta(slot).refineFailure, `slot "${slot}"'s failure reader`)(v, focus);
  const contact = (email: string, age: number) => ({ email, age });

  it("enters the List element the index names, and that one only", () => {
    const sheet = { rows: [contact("nope", 36), contact("ada@example.com", 999)] };
    expect(at("sheet", sheet)?.path).toEqual(["rows", 0, "email"]);
    expect(at("sheet", sheet, ["rows", { at: 1 }])).toEqual({
      kind: "between",
      args: [0, 120],
      path: ["rows", 1, "age"],
    });
    expect(at("sheet", sheet, ["rows", { at: 1 }, "email"])).toBeUndefined();
    expect(at("sheet", sheet, ["rows", { at: 5 }])).toBeUndefined();
  });

  it("enters the Map entry the key names, passing over the keys", () => {
    // `byId : Map(Int where positive, Short)` in the fixture above.
    const byId = { "-1": "abcdef", "2": "ghijkl", "3": "ok" };
    expect(at("byId", byId)?.path).toEqual([{ key: -1 }]);
    expect(at("byId", byId, [{ at: 2 }])).toEqual({
      kind: "len-lt",
      args: [4],
      path: [{ entry: 2 }],
    });
    expect(at("byId", byId, [{ at: 3 }])).toBeUndefined();
    expect(at("byId", byId, [{ at: 7 }])).toBeUndefined();
  });

  it("enters the Map entry a record key names, matching the key by value", () => {
    // `cellAt : Map({x: Int, y: Int}, Short)` in the fixture above.
    const cellAt = { '{"x":0,"y":1}': "abcd", '{"x":1,"y":0}': "ok" };
    expect(at("cellAt", cellAt, [{ at: { y: 1, x: 0 } }])).toEqual({
      kind: "len-lt",
      args: [4],
      path: [{ entry: { x: 0, y: 1 } }],
    });
    expect(at("cellAt", cellAt, [{ at: { x: 1, y: 0 } }])).toBeUndefined();
  });

  it("checks a Set member whole whatever the index, as no index names one", () => {
    expect(at("nums", [-1], [{ at: 0 }])?.path).toEqual([{ member: -1 }]);
  });
});

describe("a gate that lets the declared default back in", () => {
  const DEFAULTS = program(`type Contact = {email: Text where email, age: Int where between(1, 120)}
type Lookup  = Pending | Found(Text where nonempty) | Pair(Int, Int where positive)
type Box(T)  = {v: T}
type Blank   = Text where nonempty
type Handle  = nominal Blank where len-gt(2)

slot form   : Contact                         = {email: "", age: 0}
slot look   : Lookup                          = Found("")
slot two    : Lookup                          = Pair(0, 0)
slot tags   : List(Text where nonempty)       = ["", "a"]
slot uniq   : Set(Text where nonempty)        = [""]
slot opt    : Option(Contact)                 = Some({email: "", age: 0})
slot res    : Result(Text where nonempty, Text where email) = Err("")
slot pair   : Tuple(Text, Int where negative) = ("a", 0)
slot byId   : Map(Int where positive, Text where nonempty) = {0: "", 1: "", 2: "b"}
slot box    : Box(Contact)                    = {v: {email: "", age: 0}}
slot handle : {h: Handle}                     = {h: ""}`);

  let loaded: Record<string, SlotMeta>;
  beforeAll(async () => {
    loaded = await load(DEFAULTS);
  }, 30_000);

  const failure = (slot: string, v: unknown, at?: PathSegment[]) => {
    const { refineFailure, value } = defined(loaded[slot], `slot "${slot}"`);
    return defined(refineFailure, `slot "${slot}"'s failure reader`)(v, at, value)?.path;
  };

  const ERR = (x: unknown) => ({ _tag: "Err", _0: x });
  const SOME = (x: unknown) => ({ _tag: "Some", _0: x });
  const ada = { email: "ada@example.com", age: 36 };

  it.each<[string, string, unknown]>([
    ["a record's fields", "form", { email: "", age: 0 }],
    ["one field of a record, beside another filled in", "form", { ...ada, age: 0 }],
    ["a variant's payload", "look", { _tag: "Found", _0: "" }],
    ["a payload by its position", "two", { _tag: "Pair", _0: 5, _1: 0 }],
    ["an element at the same index", "tags", ["", "b", "c"]],
    ["a member", "uniq", { "": true, a: true }],
    ["a record in an Option", "opt", SOME({ ...ada, email: "" })],
    ["a Result's Err", "res", ERR("")],
    ["a tuple's item", "pair", ["b", 0]],
    ["a key, and the value under it", "byId", { 0: "", 5: "x" }],
    ["a field under a generic", "box", { v: { ...ada, email: "" } }],
    ["a value every predicate of its chain refuses", "handle", { h: "" }],
  ])("passes %s", (_, slot, v) => {
    expect(failure(slot, v)).toBeUndefined();
  });

  it.each<[string, string, unknown, unknown[]]>([
    ["what the default holds in another field", "form", { ...ada, age: 0.5 }, ["age"]],
    ["the first field that is not the default's", "form", { email: "", age: 200 }, ["age"]],
    [
      "a payload of another variant",
      "look",
      { _tag: "Pair", _0: 0, _1: 0 },
      [{ variant: "Pair", payload: 1 }],
    ],
    ["an element at another index", "tags", ["a", ""], [1]],
    ["a value under another key", "byId", { 2: "" }, [{ entry: 2 }]],
    ["a key the default lacks", "byId", { [-1]: "x" }, [{ key: -1 }]],
    [
      "a Result's Ok, where the default is an Err",
      "res",
      { _tag: "Ok", _0: "" },
      [{ variant: "Ok" }],
    ],
    ["a field that is missing", "form", { age: 0 }, ["email"]],
  ])("still refuses %s", (_, slot, v, path) => {
    expect(failure(slot, v)).toEqual(path);
  });

  it("judges one bind path the same way", () => {
    expect(failure("form", { email: "", age: 200 }, ["email"])).toBeUndefined();
    expect(failure("form", { email: "nope", age: 0 }, ["email"])).toEqual(["email"]);
    expect(failure("opt", SOME({ email: "", age: 0 }), [{ get: true }, "email"])).toBeUndefined();
    expect(failure("byId", { 1: "", 2: "" }, [{ at: 1 }])).toBeUndefined();
    expect(failure("byId", { 1: "", 2: "" }, [{ at: 2 }])).toEqual([{ entry: 2 }]);
  });
});
