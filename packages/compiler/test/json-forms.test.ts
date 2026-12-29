import { describe, expect, it } from "vitest";
import {
  type DecodeCheck,
  type DecodeFailure,
  decodeHandedBy,
  requestHandedBy,
} from "./helpers/module.ts";

const TYPES = `
type Role      = Admin | Member
type Level     = nominal Int
type Shape tag="type" = Circle({r: Float}) | Sealed(Box) | Origin
type Box       = {side: Float, note: Option(Text), of: Role}
type Event(T) tag="kind" = Added({item: T}) | Cleared
type Mixed     = Pair(Role, Int) | Lone
type Maybe     = Some(Role) | None
type Health    = Some(Int) | Other
type Sent      = Json(Role) | Later | Empty
type Fan(A)    = {v: A, kids: List(Fan(List(A))), more: List(Fan(Set(A))), role: Role}
type Twice(A)  = {v: Option(A), next: Option(Twice(Tuple(A, A)))}
type Person    = {id: Int, nick: Option(Text), role: Role}
type Node      = {v: Int, next: Option(Node), role: Role}
type Nest(A)   = {v: A, next: Option(Nest(List(A)))}
`;

const app = (effects: string, caps: string): string => `
${TYPES}
${effects}

tile App = text("x")

app D
    caps   = [${caps}]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const reading = (t: string): string =>
  app(
    `effect load cap=storage.read in=Unit out=Result(Option(${t}), Text)
  map-request={key: "k", decode: Decoder.Json(${t})}`,
    "storage.read",
  );

async function read(t: string, value: unknown): Promise<ReturnType<DecodeCheck>> {
  return ((await decodeHandedBy(reading(t))) as DecodeCheck)(value);
}

type Body = { _tag: string; _0?: unknown };

/** The body a `post` declared with `clauses` hands its provider for the input `value`. */
async function sent(clauses: string, value: unknown): Promise<unknown> {
  const src = app(`effect post cap=http.post ${clauses} out=Result(Unit, HttpError)`, "http.post");
  return (await requestHandedBy<{ body: unknown }>(src, "post", value)).body;
}

/** What `Json` of the `t` `value` is sent as. */
async function written(t: string, value: unknown): Promise<unknown> {
  const body = (await sent(`in=${t} map-request={url: "/", body: Json($1)}`, value)) as Body;
  expect(body._tag).toBe("Json");
  return body._0;
}

const some = (value: unknown) => ({ _tag: "Some", _0: value });
const none = { _tag: "None" };
const admin = { _tag: "Admin" };
const ok = (value: unknown) => ({ kind: "ok", value });
const refused = (kind: string, path: unknown[] = []): { kind: "err"; value: DecodeFailure } => ({
  kind: "err",
  value: { kind, args: [], path },
});

describe("a value and the JSON it is sent as", () => {
  const FORMS: { t: string; json: unknown; value: unknown }[] = [
    { t: "Option(Text)", json: null, value: none },
    { t: "Option(Text)", json: "x", value: some("x") },
    { t: "Option(Person)", json: null, value: none },
    { t: "Role", json: "Admin", value: admin },
    { t: "Option(Role)", json: "Admin", value: some(admin) },
    { t: "List(Option(Int))", json: [1, null], value: [some(1), none] },
    { t: "Tuple(Role, Option(Int))", json: ["Member", 2], value: [{ _tag: "Member" }, some(2)] },
    {
      t: "Person",
      json: { id: 1, nick: null, role: "Admin" },
      value: { id: 1, nick: none, role: admin },
    },
    { t: "Map(Text, Role)", json: { a: "Admin" }, value: { a: admin } },
    { t: "Map(Role, Int)", json: { Admin: 3 }, value: { '{"_tag":"Admin"}': 3 } },
    { t: "Set(Role)", json: { Admin: true }, value: { '{"_tag":"Admin"}': true } },
    { t: "Map(Role, Option(Int))", json: { Admin: null }, value: { '{"_tag":"Admin"}': none } },
    { t: "Shape", json: { type: "Circle", r: 1.5 }, value: { _tag: "Circle", _0: { r: 1.5 } } },
    {
      t: "Shape",
      json: { type: "Sealed", side: 1, note: null, of: "Admin" },
      value: { _tag: "Sealed", _0: { side: 1, note: none, of: admin } },
    },
    { t: "Shape", json: { type: "Origin" }, value: { _tag: "Origin" } },
    {
      t: "Event(Role)",
      json: { kind: "Added", item: "Admin" },
      value: { _tag: "Added", _0: { item: admin } },
    },
    { t: "Event(Int)", json: { kind: "Cleared" }, value: { _tag: "Cleared" } },
    // A variant that carries a payload keeps its tag where its union names no key for it.
    {
      t: "Mixed",
      json: { _tag: "Pair", _0: "Admin", _1: 2 },
      value: { _tag: "Pair", _0: admin, _1: 2 },
    },
    { t: "Mixed", json: "Lone", value: { _tag: "Lone" } },
    {
      t: "Result(Role, Text)",
      json: { _tag: "Ok", _0: "Admin" },
      value: { _tag: "Ok", _0: admin },
    },
    { t: "Result(Role, Text)", json: { _tag: "Err", _0: "x" }, value: { _tag: "Err", _0: "x" } },
    // A program's own union is written as the `Option` it reads as.
    { t: "Maybe", json: null, value: none },
    { t: "Maybe", json: "Admin", value: some(admin) },
    // Only the tag tells a `Some` of nothing from a `None`, and one `Some` from another.
    { t: "Option(Option(Int))", json: { _tag: "Some", _0: null }, value: some(none) },
    { t: "Option(Option(Int))", json: 1, value: some(some(1)) },
    { t: "Option(Unit)", json: { _tag: "Some", _0: null }, value: some(null) },
    {
      t: "Option(Health)",
      json: { _tag: "Some", _0: { _tag: "Some", _0: 1 } },
      value: some(some(1)),
    },
    {
      t: "Node",
      json: { v: 1, next: { v: 2, next: null, role: "Admin" }, role: "Member" },
      value: { v: 1, next: some({ v: 2, next: none, role: admin }), role: { _tag: "Member" } },
    },
    { t: "Level", json: 3, value: 3 },
    { t: "Map(Text, Int)", json: { a: 1 }, value: { a: 1 } },
    { t: "List(Unit)", json: [null], value: [null] },
    // A structured key is one text on both sides.
    {
      t: "Map({n: Option(Int)}, Int)",
      json: { '{"n":{"_tag":"None"}}': 1 },
      value: { '{"n":{"_tag":"None"}}': 1 },
    },
  ];

  it.each(FORMS)("reads $json as $t", async ({ t, json, value }) => {
    expect(await read(t, json)).toStrictEqual(ok(value));
  });

  it.each(FORMS)("writes $value as $t", async ({ t, json, value }) => {
    const before = structuredClone(value);
    expect(await written(t, value)).toStrictEqual(json);
    expect(value).toStrictEqual(before);
  });

  // `storage.write` and `indexed.write` keep a value as the program holds it.
  it.each(FORMS)("reads $value back as $t", async ({ t, value }) => {
    expect(await read(t, value)).toStrictEqual(ok(value));
  });
});

describe("Decoder.Json(T) reads what JSON leaves out or writes another way", () => {
  it.each([
    {
      t: "Person",
      json: { id: 1, role: "Admin" },
      value: { id: 1, nick: none, role: admin },
    },
    { t: "{m: Maybe}", json: {}, value: { m: none } },
    { t: "Shape", json: "Origin", value: { _tag: "Origin" } },
    { t: "Shape", json: { type: "Circle", r: 1, x: 2 }, value: { _tag: "Circle", _0: { r: 1 } } },
  ])("reads $json as $t", async ({ t, json, value }) => {
    expect(await read(t, json)).toStrictEqual(ok(value));
  });

  it.each([
    { t: "Option(Int)", json: "x", answer: refused("expected Option(Int)") },
    { t: "Option(Person)", json: { id: "1" }, answer: refused("expected Int", ["id"]) },
    { t: "Role", json: "admin", answer: refused("expected Role") },
    { t: "Role", json: null, answer: refused("expected Role") },
    { t: "Mixed", json: "Pair", answer: refused("expected Mixed") },
    { t: "Shape", json: "Circle", answer: refused("expected Shape") },
    { t: "Shape", json: 1, answer: refused("expected Shape") },
    { t: "Shape", json: { r: 1 }, answer: refused("missing", ["type"]) },
    { t: "Shape", json: { type: "Cube", r: 1 }, answer: refused("expected Shape", ["type"]) },
    { t: "Shape", json: { type: "Circle", r: "1" }, answer: refused("expected Float", ["r"]) },
    { t: "List(Shape)", json: [{ type: "Circle" }], answer: refused("missing", [0, "r"]) },
    // Only a field that is an `Option` may be left out.
    { t: "Person", json: { id: 1 }, answer: refused("missing", ["role"]) },
    // A key is read as it is stored once it is no variant's name.
    {
      t: "Map(Role, Int)",
      json: { admin: 1 },
      answer: refused("expected Role", [{ key: "admin" }]),
    },
  ])("refuses $json as $t", async ({ t, json, answer }) => {
    expect(await read(t, json)).toStrictEqual(answer);
  });
});

const ANN = { id: 1, nick: none, role: admin };
const ANN_JSON = { id: 1, nick: null, role: "Admin" };

describe("the body an HTTP effect sends", () => {
  it.each([
    {
      name: "a literal request's, by the type each branch has",
      clauses: `in={a: Option(Role), b: Shape} map-request={
        url: "/",
        body: if $1.a == None then Json($1.b) else Json($1.a)
      }`,
      value: { a: none, b: { _tag: "Origin" } },
      body: { _tag: "Json", _0: { type: "Origin" } },
    },
    {
      name: "the body of an input that is the request",
      clauses: "in={url: Text, body: HttpBody(Person)}",
      value: { url: "/", body: { _tag: "Json", _0: ANN } },
      body: { _tag: "Json", _0: ANN_JSON },
    },
    {
      name: "the body of a request another expression answers",
      clauses: "in={req: {url: Text, body: HttpBody(Person)}} map-request=$1.req",
      value: { req: { url: "/", body: { _tag: "Json", _0: ANN } } },
      body: { _tag: "Json", _0: ANN_JSON },
    },
    {
      name: "a body that is no HttpBody, which is sent as JSON",
      clauses: 'in=Person map-request={url: "/", body: $1}',
      value: ANN,
      body: ANN_JSON,
    },
    {
      name: "a union that shares a tag with HttpBody, by that tag",
      clauses: 'in=Sent map-request={url: "/", body: $1}',
      value: { _tag: "Json", _0: admin },
      body: { _tag: "Json", _0: "Admin" },
    },
    {
      name: "that union's variant of its own, as JSON",
      clauses: 'in=Sent map-request={url: "/", body: $1}',
      value: { _tag: "Later" },
      body: "Later",
    },
    {
      name: "that union's Empty, which sends no body",
      clauses: 'in=Sent map-request={url: "/", body: $1}',
      value: { _tag: "Empty" },
      body: { _tag: "Empty" },
    },
    {
      name: "a Form as it is",
      clauses: 'in=Map(Text, Text) map-request={url: "/", body: Form($1)}',
      value: { a: "1" },
      body: { _tag: "Form", _0: { a: "1" } },
    },
  ])("is $name", async ({ clauses, value, body }) => {
    expect(await sent(`${clauses}`, value)).toStrictEqual(body);
  });

  it("is a body of a type the checker does not know, by what it holds", async () => {
    const held = [
      ANN,
      { _tag: "Pair", _0: admin, _1: some(new Uint8Array([1])) },
      some(none),
      null,
    ];
    const body = await sent("in=Map(Text, Text) map-request=let r = $1 in r", { body: held });
    expect(body).toStrictEqual([
      ANN_JSON,
      { _tag: "Pair", _0: "Admin", _1: new Uint8Array([1]) },
      { _tag: "Some", _0: null },
      null,
    ]);
  });

  // `JSON.stringify` writes each as `null`, which is how a `None` is sent.
  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ])("keeps the tag of a Some that holds %d", async (n) => {
    const kept = { _tag: "Some", _0: n };
    expect(await written("Option(Float)", some(n))).toStrictEqual(kept);
    expect(await sent("in=Map(Text, Text) map-request=$1", { body: some(n) })).toStrictEqual(kept);
  });

  it("names a variant by its tag alone, whatever else its record holds", async () => {
    const circle = { _tag: "Circle", _0: { r: 1, type: "round" } };
    const json = await written("Shape", circle);
    expect(json).toStrictEqual({ type: "Circle", r: 1 });
    expect(Object.keys(json as object)).toEqual(["type", "r"]);
  });

  it("is the Json of what a Some holds, whose tag a body may have too", async () => {
    const clauses = 'in=Option(Sent) map-request={url: "/", body: $1}';
    expect(await sent(clauses, some({ _tag: "Json", _0: admin }))).toStrictEqual({
      _tag: "Json",
      _0: { _tag: "Json", _0: "Admin" },
    });
    expect(await sent(clauses, some({ _tag: "Later" }))).toBe("Later");
    expect(await sent(clauses, none)).toBeNull();
  });

  it("is left out where the request has none", async () => {
    expect(await sent('in=Unit map-request={url: "/"}', null)).toBeUndefined();
    expect(await sent("in={url: Text}", { url: "/" })).toBeUndefined();
    expect(await sent("in=Map(Text, Text)", { url: "/" })).toBeUndefined();
  });
});

describe("a generic that applies itself to a growing argument", () => {
  it("is written and read along two branches, the nearest levels of each", async () => {
    const leaf = { v: [], kids: [], more: [], role: admin };
    const value = { v: 1, kids: [leaf], more: [{ ...leaf, v: {}, kids: [leaf] }], role: admin };
    const json = await written("Fan(Int)", value);
    const sentLeaf = { ...leaf, role: "Admin" };
    expect(json).toStrictEqual({
      v: 1,
      kids: [sentLeaf],
      more: [{ ...sentLeaf, v: {}, kids: [sentLeaf] }],
      role: "Admin",
    });
    expect(await read("Fan(Int)", json)).toStrictEqual(ok(value));
  });

  it("is written and read where its argument doubles at each level", async () => {
    const value = { v: some(1), next: some({ v: some([1, 2]), next: none }) };
    const json = { v: 1, next: { v: [1, 2], next: null } };
    expect(await written("Twice(Int)", value)).toStrictEqual(json);
    expect(await read("Twice(Int)", json)).toStrictEqual(ok(value));
  });
});

// Past the levels a check walks, a position is written and read as the program holds it.
it("writes a generic that grows without end as far down as Decoder.Json reads it", async () => {
  const nested = (depth: number): unknown => {
    let node: unknown = { v: [], next: none };
    for (let i = 0; i < depth; i++) node = { v: [], next: some(node) };
    return { ...(node as object), v: 1 };
  };
  const value = nested(40);
  const json = await written("Nest(Int)", value);
  expect(json).not.toStrictEqual(value);
  expect(await read("Nest(Int)", json)).toStrictEqual(ok(value));
});
