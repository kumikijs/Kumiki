import { describe, expect, it } from "vitest";
import { type DecodeCheck, type DecodeFailure, decodeHandedBy } from "./helpers/module.ts";

const TYPES = `
type User    = {id: Int, name: Text}
type Cents   = nominal Int
type Tag     = nominal Text
type Owner   = {id: Tag}
type Shape   = Circle(Float) | Square(Float, Float) | Dot
type Tree    = {v: Int, kids: List(Tree)}
type Page(T) = {items: List(T), next: Option(Int)}
type Due     = nominal Time
type Stamp   = {at: Time}
type When    = At(Time) | Never
type Memo    = {text: Text where nonempty}
type Nest(A) = {v: A, next: Option(Nest(List(A)))}
type Empty   = {}
type Proto   = {__proto__: Int}
`;

/** A program whose one storage read decodes with `Decoder.Json(t)`. */
const program = (t: string): string => `
${TYPES}

effect load cap=storage.read
            in=Unit
            out=Result(Option(${t}), Text)
            map-request={key: "k", decode: Decoder.Json(${t})}

tile App = text("x")

app D
    caps   = [storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

async function checkOf(t: string): Promise<DecodeCheck> {
  const decode = await decodeHandedBy(program(t));
  if (typeof decode !== "function") expect.fail(`Decoder.Json(${t}) lowered to ${String(decode)}`);
  return decode as DecodeCheck;
}

const failure = (kind: string, path: unknown[] = []): DecodeFailure => ({ kind, args: [], path });
const refusedAs = (kind: string, path: unknown[] = []) => ({
  kind: "err",
  value: failure(kind, path),
});
const readAs = (value: unknown) => ({ kind: "ok", value });

/** What the check answers for `value`, which must be left as it was. */
async function answerOf(t: string, value: unknown): Promise<ReturnType<DecodeCheck>> {
  const before = structuredClone(value);
  const answer = (await checkOf(t))(value);
  expect(value).toStrictEqual(before);
  return answer;
}

// 2026-03-07T10:00:00Z
const AT = 1772877600000;

describe("Decoder.Json(T) refuses a value that is not a T", () => {
  it.each([
    {
      t: "User",
      value: { id: "7", title: "not a user" },
      refused: failure("expected Int", ["id"]),
    },
    { t: "User", value: { id: 7 }, refused: failure("missing", ["name"]) },
    { t: "User", value: [7, "Ann"], refused: failure("expected User") },
    { t: "User", value: null, refused: failure("expected User") },
    { t: "User", value: { id: 7.5, name: "Ann" }, refused: failure("expected Int", ["id"]) },
    { t: "{id: Int, name: Text}", value: "x", refused: failure("expected {id: Int, name: Text}") },
    { t: "List(Int)", value: [1, "2"], refused: failure("expected Int", [1]) },
    { t: "List(Int)", value: { 0: 1 }, refused: failure("expected List(Int)") },
    {
      t: "Option(Text)",
      value: { _tag: "Some", _0: 1 },
      refused: failure("expected Text", [{ variant: "Some" }]),
    },
    { t: "Option(Text)", value: 1, refused: failure("expected Option(Text)") },
    {
      t: "Map(Text, Int)",
      value: { a: 1, b: "2" },
      refused: failure("expected Int", [{ entry: "b" }]),
    },
    { t: "Map(Text, Int)", value: [1], refused: failure("expected Map(Text, Int)") },
    { t: "Map(Int, Text)", value: { x: "y" }, refused: failure("expected Int", [{ key: "x" }]) },
    {
      t: "Map(Int, Text)",
      value: { "07": "y" },
      refused: failure("expected Int", [{ key: "07" }]),
    },
    {
      t: "Map(Shape, Int)",
      value: { Circle: 1 },
      refused: failure("expected Shape", [{ key: "Circle" }]),
    },
    { t: "Shape", value: { _tag: "Hexagon" }, refused: failure("expected Shape") },
    { t: "Shape", value: "Circle", refused: failure("expected Shape") },
    {
      t: "Shape",
      value: { _tag: "Circle", _0: "1" },
      refused: failure("expected Float", [{ variant: "Circle" }]),
    },
    {
      t: "Shape",
      value: { _tag: "Square", _0: 1, _1: null },
      refused: failure("expected Float", [{ variant: "Square", payload: 1 }]),
    },
    { t: "Cents", value: "5", refused: failure("expected Cents") },
    { t: "Owner", value: { id: 7 }, refused: failure("expected Tag", ["id"]) },
    { t: "Set(Text)", value: ["a"], refused: failure("expected Set(Text)") },
    { t: "Set(Text)", value: { a: 1 }, refused: failure("expected Set(Text)") },
    { t: "Map(Bool, Int)", value: { yes: 1 }, refused: failure("expected Bool", [{ key: "yes" }]) },
    {
      t: "Map(Tuple(Int, Int), Text)",
      value: { "[1, 2]": "x" },
      refused: failure("expected Tuple(Int, Int)", [{ key: "[1, 2]" }]),
    },
    {
      t: "Map(Tuple(Int, Int), Text)",
      value: { '[1,"2"]': "x" },
      refused: failure("expected Int", [{ key: '[1,"2"]' }, 1]),
    },
    { t: "Set(Int)", value: { a: true }, refused: failure("expected Int", [{ member: "a" }]) },
    { t: "Tuple(Int, Text)", value: [1], refused: failure("expected Tuple(Int, Text)") },
    { t: "Tuple(Int, Text)", value: [1, 2], refused: failure("expected Text", [1]) },
    {
      t: "Result(Int, Text)",
      value: { _tag: "Ok", _0: "1" },
      refused: failure("expected Int", [{ variant: "Ok" }]),
    },
    { t: "Bool", value: "true", refused: failure("expected Bool") },
    { t: "Unit", value: 0, refused: failure("expected Unit") },
    { t: "Bytes", value: "aGk=", refused: failure("expected Bytes") },
    {
      t: "Tree",
      value: { v: 1, kids: [{ v: 2, kids: [{ v: "3", kids: [] }] }] },
      refused: failure("expected Int", ["kids", 0, "kids", 0, "v"]),
    },
    {
      t: "Page(User)",
      value: { items: [{ id: 1 }], next: { _tag: "None" } },
      refused: failure("missing", ["items", 0, "name"]),
    },
    { t: "Tuple(Int, Text)", value: [1, "a", 3], refused: failure("expected Tuple(Int, Text)") },
    { t: "Memo", value: { text: 5 }, refused: failure("expected Text", ["text"]) },
    {
      t: "Map(Float, Int)",
      value: { "1.50": 1 },
      refused: failure("expected Float", [{ key: "1.50" }]),
    },
    {
      t: "Map(Time, Int)",
      value: { "1.5": 1 },
      refused: failure("expected Time", [{ key: "1.5" }]),
    },
    { t: "Map(Int, Int)", value: { "-0": 1 }, refused: failure("expected Int", [{ key: "-0" }]) },
    {
      t: "File",
      value: { name: "a.txt", size: "3", type: "text/plain" },
      refused: failure("expected Int", ["size"]),
    },
    { t: "File", value: "a.txt", refused: failure("expected File") },
    {
      t: "Nest(Int)",
      value: { v: "1", next: { _tag: "None" } },
      refused: failure("expected Int", ["v"]),
    },
  ])("refuses $value as $t, leaving it as it was", async ({ t, value, refused }) => {
    expect(await answerOf(t, value)).toStrictEqual({ kind: "err", value: refused });
  });

  it.each([
    { t: "User", value: { id: 7, name: "Ann" } },
    { t: "Float", value: 1 },
    { t: "Float", value: Number.POSITIVE_INFINITY },
    { t: "Option(Text)", value: { _tag: "None" } },
    { t: "Map(Int, Text)", value: { 7: "x", "-1": "y" } },
    { t: "Map(Bool, Int)", value: { true: 1 } },
    { t: "Map(Shape, Int)", value: { '{"_tag":"Dot"}': 1 } },
    { t: "Map(Tuple(Int, Int), Text)", value: { "[1,2]": "x" } },
    { t: "Shape", value: { _tag: "Dot" } },
    { t: "Set(Int)", value: { 1: true } },
    { t: "Unit", value: null },
    { t: "Bytes", value: new Uint8Array([104, 105]) },
    { t: "Tree", value: { v: 1, kids: [{ v: 2, kids: [] }] } },
    { t: "Page(User)", value: { items: [{ id: 1, name: "a" }], next: { _tag: "Some", _0: 2 } } },
    { t: "Time", value: AT },
    { t: "Shape", value: { _tag: "Square", _0: 1, _1: 2 } },
    { t: "Map(Float, Int)", value: { "1.5": 1, NaN: 2, "-Infinity": 3 } },
    { t: "Map(Time, Int)", value: { [AT]: 1 } },
    {
      t: "File",
      value: { name: "a.txt", size: 3, type: "text/plain", _file: {} },
    },
    {
      t: "Nest(Int)",
      value: { v: 1, next: { _tag: "Some", _0: { v: [2], next: { _tag: "None" } } } },
    },
  ])("reads $value as $t into a value equal to it, leaving it as it was", async ({ t, value }) => {
    expect(await answerOf(t, value)).toStrictEqual(readAs(structuredClone(value)));
  });
});

// What the program reads holds only what its type declares at each position the check walks, so
// `show` and `==` see a `T`, and a record there never keeps the `_tag` the runtime tells a variant by.
describe("Decoder.Json(T) reads a value without the keys a position's type does not declare", () => {
  const ann = { id: 7, name: "Ann" };
  const annKey = '{"id":7,"name":"Ann"}';
  // A nested route's value, which the runtime gives the sub-route's pattern beside its fields.
  const route = {
    path: "/settings/profile",
    pattern: "/settings",
    params: {},
    query: {},
    "query-all": {},
    hash: { _tag: "None" },
    childPattern: "/settings/profile",
  };
  // A route matched at the top has no sub-route pattern to keep.
  const topRoute = {
    path: "/settings",
    pattern: "/settings",
    params: {},
    query: {},
    "query-all": {},
    hash: { _tag: "None" },
  };

  it.each([
    { t: "User", value: { title: "dropped", ...ann }, read: ann },
    { t: "User", value: { _tag: "a", ...ann }, read: ann },
    { t: "User", value: { _tag: "Some", _0: 1, ...ann }, read: ann },
    { t: "{id: Int, name: Text}", value: { _tag: "a", x: 1, ...ann }, read: ann },
    { t: "List(User)", value: [{ _tag: "a", ...ann }, ann], read: [ann, ann] },
    {
      t: "Option(User)",
      value: { _tag: "Some", _0: { _tag: "a", ...ann }, _1: 2, x: 3 },
      read: { _tag: "Some", _0: ann },
    },
    { t: "Option(Text)", value: { _tag: "None", _0: "x" }, read: { _tag: "None" } },
    {
      t: "Result(Int, Text)",
      value: { _tag: "Err", _0: "x", _1: 2 },
      read: { _tag: "Err", _0: "x" },
    },
    { t: "Shape", value: { _tag: "Circle", _0: 1, _1: 2, x: 3 }, read: { _tag: "Circle", _0: 1 } },
    { t: "Shape", value: { _tag: "Dot", _0: 1 }, read: { _tag: "Dot" } },
    {
      t: "Shape",
      value: { _tag: "Square", _0: 1, _1: 2, _2: 3 },
      read: { _tag: "Square", _0: 1, _1: 2 },
    },
    { t: "Tuple(User, Int)", value: [{ x: 1, ...ann }, 1], read: [ann, 1] },
    {
      t: "Result(User, Text)",
      value: { _tag: "Ok", _0: { _tag: "a", ...ann }, _1: 0 },
      read: { _tag: "Ok", _0: ann },
    },
    {
      t: "When",
      value: { _tag: "At", _0: "2026-03-07T10:00:00Z", x: 1 },
      read: { _tag: "At", _0: AT },
    },
    {
      t: "Map(Text, User)",
      value: { _tag: { _tag: "a", ...ann }, x: { y: 1, ...ann } },
      read: { _tag: ann, x: ann },
    },
    {
      t: "Page(User)",
      value: { _tag: "p", items: [{ x: 1, ...ann }], next: { _tag: "None", _0: 1 } },
      read: { items: [ann], next: { _tag: "None" } },
    },
    {
      t: "Tree",
      value: { v: 1, kids: [{ x: "a", v: 2, kids: [] }] },
      read: { v: 1, kids: [{ v: 2, kids: [] }] },
    },
    { t: "Memo", value: { _tag: "a", text: "x" }, read: { text: "x" } },
    { t: "Empty", value: { _tag: "a", x: 1 }, read: {} },
    { t: "Owner", value: { id: "t", x: 1 }, read: { id: "t" } },
    { t: "Stamp", value: { x: 1, at: "2026-03-07T10:00:00Z" }, read: { at: AT } },
    {
      t: "File",
      value: { _tag: "a", x: 1, name: "a.txt", size: 3, type: "text/plain", _file: {} },
      read: { name: "a.txt", size: 3, type: "text/plain", _file: {} },
    },
    { t: "Route", value: { ...route, x: 1 }, read: route },
    { t: "Route", value: { ...topRoute, x: 1 }, read: topRoute },
    // One stored before a route had `query-all`.
    {
      t: "Route",
      value: {
        path: "/settings",
        pattern: "/settings",
        params: {},
        query: { tag: "a" },
        hash: { _tag: "None" },
      },
      read: { ...topRoute, query: { tag: "a" }, "query-all": { tag: ["a"] } },
    },
    // A Map's value is a position like any other; its key is stored, so the next table refuses it.
    { t: "Map(User, User)", value: { [annKey]: { x: 1, ...ann } }, read: { [annKey]: ann } },
  ])("reads $value as $t into $read, leaving it as it was", async ({ t, value, read }) => {
    expect(await answerOf(t, value)).toStrictEqual(readAs(read));
  });

  it.each([
    { t: "Map(User, Int)", key: '{"_tag":"a","id":7,"name":"Ann"}', refused: "expected User" },
    { t: "Map(User, Int)", key: '{"id":7,"name":"Ann","x":1}', refused: "expected User" },
    { t: "Set(Shape)", key: '{"_0":1,"_tag":"Dot"}', refused: "expected Shape" },
    {
      t: "Set(File)",
      key: '{"_file":{},"name":"a.txt","size":3,"type":"text/plain","x":1}',
      refused: "expected File",
    },
    { t: "Map(User, User)", key: '{"id":7,"name":"Ann","x":1}', refused: "expected User" },
  ])("refuses the key $key of a $t, which a pruned copy would make another key", async ({
    t,
    key,
    refused,
  }) => {
    const step = t.startsWith("Set") ? { member: key } : { key };
    const value = { [key]: t.startsWith("Set") ? true : 1 };
    expect(await answerOf(t, value)).toStrictEqual(refusedAs(refused, [step]));
  });

  it("leaves a value it refuses as it was, at the positions it took before the refused one", async () => {
    const value = { u: { x: 1, ...ann }, m: { "-0": 5 }, y: 2 };
    expect(await answerOf("{u: User, m: Map(Int, Int)}", value)).toStrictEqual(
      refusedAs("expected Int", ["m", { key: "-0" }]),
    );
  });

  // The route a program stores in a Set is read back as the key it was stored under.
  it("keeps a Route's childPattern, so a Set(Route) the program stored reads back", async () => {
    const member =
      '{"childPattern":"/settings/profile","hash":{"_tag":"None"},"params":{},"path":"/settings/profile","pattern":"/settings","query":{},"query-all":{}}';
    expect(await answerOf("Set(Route)", { [member]: true })).toStrictEqual(
      readAs({ [member]: true }),
    );
  });

  // A structured clone or a host's cache can hold one object at two positions; each is read anew.
  it.each([
    "{a: User, b: {id: Int}}",
    "{b: {id: Int}, a: User}",
  ])("reads one object at two positions of %s as each position's own type", async (t) => {
    const shared = { ...ann };
    const answer = await answerOf(t, { a: shared, b: shared });
    expect(answer).toStrictEqual(readAs({ a: ann, b: { id: 7 } }));
    const { a, b } = answer.value as { a: object; b: object };
    expect(a).not.toBe(shared);
    expect(b).not.toBe(shared);
  });

  it.each([
    { t: "User", value: Object.freeze({ _tag: "a", ...ann }), read: ann },
    {
      t: "{u: User}",
      value: Object.freeze({ u: Object.freeze({ x: 1, ...ann }) }),
      read: { u: ann },
    },
    { t: "Option(Int)", value: Object.freeze({ _tag: "None", _0: 1 }), read: { _tag: "None" } },
    { t: "User", value: Object.freeze({ ...ann }), read: ann },
    { t: "Stamp", value: Object.freeze({ at: "2026-03-07T10:00:00Z" }), read: { at: AT } },
  ])("reads a frozen $value as $t into $read", async ({ t, value, read }) => {
    expect(await answerOf(t, value)).toStrictEqual(readAs(read));
  });

  it.each([
    {
      t: "{a: User, b: List(User)}",
      value: { a: { ...ann }, b: [{ ...ann }] },
      at: [["a"], ["b"], ["b", 0]],
    },
    { t: "Option(User)", value: { _tag: "Some", _0: { ...ann } }, at: [[], ["_0"]] },
    { t: "Tuple(User, Int)", value: [{ ...ann }, 1], at: [[], [0]] },
    { t: "Map(Text, User)", value: { k: { ...ann } }, at: [[], ["k"]] },
    { t: "Set(Int)", value: { 1: true }, at: [[]] },
  ])("builds a new object at each position of $t it reads", async ({ t, value, at }) => {
    const answer = await answerOf(t, value);
    const step = (o: unknown, k: string | number) => (o as Record<string | number, unknown>)[k];
    for (const path of at) {
      expect(path.reduce(step, answer.value)).not.toBe(path.reduce(step, value));
    }
  });

  it("hands on a Bytes as it came", async () => {
    const bytes = new Uint8Array([104, 105]);
    const answer = (await checkOf("{b: Bytes}"))({ b: bytes });
    expect((answer.value as { b: unknown }).b).toBe(bytes);
  });

  // A key is data, so one named `__proto__` is a key of the value read, not its prototype.
  it.each([
    { t: "Map(Text, Int)", entry: 1 },
    { t: "Map(Text, User)", entry: ann },
    { t: "Set(Text)", entry: true },
  ])("reads a `__proto__` key of a $t as a key", async ({ t, entry }) => {
    const value = JSON.parse(
      `{"__proto__": ${JSON.stringify(entry)}, "a": ${JSON.stringify(entry)}}`,
    );
    const got = (await answerOf(t, value)).value as object;
    expect(Object.getPrototypeOf(got)).toBe(Object.prototype);
    expect(Object.keys(got)).toEqual(["__proto__", "a"]);
    expect(Object.getOwnPropertyDescriptor(got, "__proto__")?.value).toStrictEqual(entry);
  });

  it("reads a field named `__proto__` as a field", async () => {
    const value = JSON.parse('{"__proto__": 1, "x": 2}');
    const got = (await answerOf("Proto", value)).value as object;
    expect(Object.getPrototypeOf(got)).toBe(Object.prototype);
    expect(Object.keys(got)).toEqual(["__proto__"]);
    expect(Object.getOwnPropertyDescriptor(got, "__proto__")?.value).toBe(1);
  });
});

// A storage tag or an IndexedDB clone can hand back an object JSON never makes.
describe("Decoder.Json(T) takes only a plain object as a record, a Map or a Set", () => {
  it.each([
    {
      t: "Map(Int, Int)",
      value: new Uint8Array([0, 1, 2]),
      refused: failure("expected Map(Int, Int)"),
    },
    {
      t: "{m: Map(Int, Int)}",
      value: { m: new Uint8Array([0, 1, 2]) },
      refused: failure("expected Map(Int, Int)", ["m"]),
    },
    { t: "Set(Int)", value: new Uint8Array(0), refused: failure("expected Set(Int)") },
    { t: "Set(Int)", value: new Date(0), refused: failure("expected Set(Int)") },
    {
      t: "Map(Text, Int)",
      value: new Map([["a", 1]]),
      refused: failure("expected Map(Text, Int)"),
    },
    { t: "User", value: new Date(0), refused: failure("expected User") },
  ])("refuses $value as $t", async ({ t, value, refused }) => {
    expect(await answerOf(t, value)).toStrictEqual({ kind: "err", value: refused });
  });

  it("reads an object with no prototype into one with the usual prototype", async () => {
    const value = Object.assign(Object.create(null), { id: 7, name: "Ann" });
    expect((await checkOf("User"))(value)).toStrictEqual(readAs({ id: 7, name: "Ann" }));
  });
});

// `(-1.0).sqrt.floor` is an `Int` that is `NaN`, and storage keeps it.
describe("Decoder.Json(T) refuses a whole number too far from zero to tell from its neighbours", () => {
  const PAST = "1234567890123456800 is past the integers an Int holds";

  it.each([
    { t: "Int", value: Number("1234567890123456789"), refused: failure(PAST) },
    {
      t: "User",
      value: { id: Number("1234567890123456789"), name: "A" },
      refused: failure(PAST, ["id"]),
    },
    {
      t: "Cents",
      value: -(2 ** 53),
      refused: failure(`-${2 ** 53} is past the integers an Int holds`),
    },
    {
      t: "Map(Int, Text)",
      value: { "1234567890123456789": "x" },
      refused: failure("1234567890123456789 is past the integers an Int holds", [
        { key: "1234567890123456789" },
      ]),
    },
    {
      t: "Set(Int)",
      value: { [String(2 ** 53)]: true },
      refused: failure(`${2 ** 53} is past the integers an Int holds`, [
        { member: String(2 ** 53) },
      ]),
    },
    {
      t: "Map(Tuple(Int, Int), Text)",
      value: { "[1234567890123456800,1]": "x" },
      refused: failure(PAST, [{ key: "[1234567890123456800,1]" }, 0]),
    },
  ])("$value as $t", async ({ t, value, refused }) => {
    expect(await answerOf(t, value)).toStrictEqual({ kind: "err", value: refused });
  });

  it.each([
    { t: "Int", value: Number.MAX_SAFE_INTEGER },
    { t: "Float", value: 1e300 },
    { t: "Map(Int, Text)", value: { [String(Number.MIN_SAFE_INTEGER)]: "x" } },
  ])("and takes $value as $t", async ({ t, value }) => {
    expect(await answerOf(t, value)).toStrictEqual(readAs(value));
  });
});

describe("Decoder.Json(T) takes a number that is not finite where the program can hold one", () => {
  it.each([
    { t: "Int", value: Number.NaN },
    { t: "{n: Int}", value: { n: Number.NEGATIVE_INFINITY } },
    { t: "Cents", value: Number.POSITIVE_INFINITY },
    { t: "Stamp", value: { at: Number.NaN } },
    { t: "Map(Int, Text)", value: { NaN: "x", Infinity: "y", "-Infinity": "z" } },
    { t: "Set(Time)", value: { NaN: true } },
    // A structured key holds a number that is not finite as `null`.
    { t: "Map(Tuple(Float, Int), Text)", value: { "[null,null]": "x" } },
    { t: "Set({at: Time})", value: { '{"at":null}': true, [`{"at":${AT}}`]: true } },
  ])("reads $value as $t into a value equal to it", async ({ t, value }) => {
    expect(await answerOf(t, value)).toStrictEqual(readAs(structuredClone(value)));
  });

  it.each([
    { t: "Int", value: null, refused: failure("expected Int") },
    {
      t: "Map(Int, Text)",
      value: { nan: "x" },
      refused: failure("expected Int", [{ key: "nan" }]),
    },
    {
      t: "Set({at: Time})",
      value: { '{"at":"2026-03-07T10:00:00Z"}': true },
      refused: failure("expected Time", [{ member: '{"at":"2026-03-07T10:00:00Z"}' }, "at"]),
    },
  ])("still refuses $value as $t", async ({ t, value, refused }) => {
    expect(await answerOf(t, value)).toStrictEqual({ kind: "err", value: refused });
  });
});

// `Unit`, `Bytes` and `File` have no text of their own, so a key of one is stored as a structured
// key is: `Unit` as `"null"`, the others as their JSON.
describe("Decoder.Json(T) reads a key with no text of its own as it is stored", () => {
  it.each([
    { t: "Set(Unit)", value: { null: true } },
    { t: "Map(Bytes, Int)", value: { '{"0":0,"1":1,"2":2}': 1 } },
    {
      t: "Map(File, Int)",
      value: { '{"_file":{},"name":"a.txt","size":3,"type":"text/plain"}': 1 },
    },
  ])("reads $value as $t into a value equal to it", async ({ t, value }) => {
    expect(await answerOf(t, value)).toStrictEqual(readAs(structuredClone(value)));
  });

  it.each([
    { t: "Set(Unit)", value: { x: true }, refused: failure("expected Unit", [{ member: "x" }]) },
    {
      t: "Map(Bytes, Int)",
      value: { hello: 1 },
      refused: failure("expected Bytes", [{ key: "hello" }]),
    },
    {
      t: "Map(File, Int)",
      value: { hello: 1 },
      refused: failure("expected File", [{ key: "hello" }]),
    },
    {
      t: "Map(File, Int)",
      value: { '{"name":"a.txt"}': 1 },
      refused: failure("missing", [{ key: '{"name":"a.txt"}' }, "size"]),
    },
  ])("refuses $value as $t", async ({ t, value, refused }) => {
    expect(await answerOf(t, value)).toStrictEqual({ kind: "err", value: refused });
  });
});

// `Nest` applies itself to a growing argument, so every level is a type of its own to check.
describe("Decoder.Json(T) checks a growing generic 32 levels down", () => {
  /** A `Nest(Int)` holding `bottom` after `depth` steps of `next._0`, its `v`s empty lists. */
  const nested = (depth: number, bottom: unknown, top = true): unknown =>
    depth === 0
      ? bottom
      : { v: top ? 0 : [], next: { _tag: "Some", _0: nested(depth - 1, bottom, false) } };

  /** What `value` holds after `depth` steps of `next._0`. */
  const bottomOf = (value: unknown, depth: number): unknown =>
    depth === 0 ? value : bottomOf((value as { next: { _0: unknown } }).next._0, depth - 1);

  it("refuses a value 31 levels down", async () => {
    const answer = await answerOf("Nest(Int)", nested(31, "garbage"));
    expect(answer.kind).toBe("err");
    expect((answer.value as DecodeFailure).kind).toMatch(/^expected Nest\(/);
  });

  it("takes any value past 32 levels, unchecked", async () => {
    const bottom = { garbage: true };
    const answer = await answerOf("Nest(Int)", nested(32, bottom));
    expect(answer.kind).toBe("ok");
    expect(bottomOf(answer.value, 32)).toBe(bottom);
  });

  it.each([
    { depth: 31, read: { v: [], next: { _tag: "None" } } },
    { depth: 32, read: { v: [], next: { _tag: "None" }, x: 1 } },
  ])("leaves out a key $depth levels down only while it checks there", async ({ depth, read }) => {
    const answer = await answerOf(
      "Nest(Int)",
      nested(depth, { v: [], next: { _tag: "None" }, x: 1 }),
    );
    expect(bottomOf(answer.value, depth)).toStrictEqual(read);
  });
});

describe("Decoder.Json(T) reads a Time position by Time.parse's grammar", () => {
  it.each([
    { t: "Stamp", value: { at: "2026-03-07T10:00:00Z" }, read: { at: AT } },
    { t: "Stamp", value: { at: "2026-03-07T19:00:00+09:00" }, read: { at: AT } },
    { t: "Stamp", value: { at: AT }, read: { at: AT } },
    { t: "{at: Due}", value: { at: "2026-03-07T10:00:00.250Z" }, read: { at: AT + 250 } },
    {
      t: "List(Time)",
      value: ["2026-03-07T10:00:00Z", AT + 1],
      read: [AT, AT + 1],
    },
    {
      t: "Option(Due)",
      value: { _tag: "Some", _0: "2026-03-07T10:00:00Z" },
      read: { _tag: "Some", _0: AT },
    },
    { t: "When", value: { _tag: "At", _0: "2026-03-07T10:00:00Z" }, read: { _tag: "At", _0: AT } },
    { t: "Map(Text, Time)", value: { a: "2026-03-07T10:00:00Z" }, read: { a: AT } },
    { t: "Tuple(Time, Int)", value: ["2026-03-07T10:00:00Z", 1], read: [AT, 1] },
    { t: "Time", value: "2026-03-07T10:00:00Z", read: AT },
    { t: "Due", value: "2026-03-07T10:00:00.250Z", read: AT + 250 },
    { t: "Time", value: AT, read: AT },
  ])("reads $value as $t into $read, leaving the text as it was", async ({ t, value, read }) => {
    expect(await answerOf(t, value)).toStrictEqual(readAs(read));
  });

  it.each([
    { what: "digits in a string", at: "1772877600000" },
    { what: "an offset without its colon", at: "2026-03-07T10:00:00+0000" },
    { what: "text with blanks around it", at: " 2026-03-07T10:00:00Z" },
    { what: "a fraction of a millisecond", at: 1.5 },
    { what: "a Bool", at: true },
  ])("refuses $what, naming the field", async ({ at }) => {
    expect(await answerOf("Stamp", { at })).toStrictEqual(refusedAs("expected Time", ["at"]));
  });

  it.each([
    { what: "digits in a string", value: "1772877600000" },
    { what: "a fraction of a millisecond", value: 1.5 },
  ])("refuses $what as the whole value", async ({ value }) => {
    expect(await answerOf("Time", value)).toStrictEqual(refusedAs("expected Time"));
  });

  it("names a nominal Time by its own name", async () => {
    expect(await answerOf("{at: Due}", { at: "soon" })).toStrictEqual(
      refusedAs("expected Due", ["at"]),
    );
  });

  it("leaves the text of a value it refuses as it was, at the positions before the refused one", async () => {
    const value = { a: "2026-03-07T10:00:00Z", b: "2026-03-07T10:00:01Z", m: { "-0": 5 } };
    expect(await answerOf("{a: Time, b: Time, m: Map(Int, Int)}", value)).toStrictEqual(
      refusedAs("expected Int", ["m", { key: "-0" }]),
    );
  });
});
