import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { requestHandedBy } from "./helpers/module.ts";

const TYPES = `
type Block tag="type"    = Text({v: Text}) | Image({src: Text}) | Rule
type Figure tag="type"   = Image({src: Text}) | Plot({points: List(Float)})
type Contact tag="type"  = Email({address: Text}) | Nowhere
type Invite              = Email({address: Text}) | Nowhere
type Priority            = Unset | Low | High
type Level               = None | Rough | Exact
type Maybe               = Some(Text) | None
type Health              = Some(Int) | Unwell
type Role                = Admin | Member
fn block(v: Text) = Text({v: v})
fn contact(a: Text) -> Contact = Email({address: a})
fn level() -> Level = None
`;

const program = (clauses: string, types = TYPES): string => `
${types}
effect post cap=http.post ${clauses} out=Result(Unit, HttpError)
tile App = text("x")
app D
    caps   = [http.post]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const posting = (input: string, json: string, types?: string): string =>
  program(`in=${input} map-request={url: "/", body: Json(${json})}`, types);

const jsonOf = async (src: string, value: unknown): Promise<unknown> => {
  expect(pointedDiagnosticsOf(src)).toEqual([]);
  const { body } = await requestHandedBy<{ body: { _tag: string; _0: unknown } }>(
    src,
    "post",
    value,
  );
  expect(body._tag).toBe("Json");
  return body._0;
};

const email = (address: string) => ({ _tag: "Email", _0: { address } });
const some = (value: unknown) => ({ _tag: "Some", _0: value });
const none = { _tag: "None" };

describe("a variant written in a body", () => {
  it.each([
    ["in a list", "[Text({v: $1})]", [{ type: "Text", v: "a" }]],
    ["beside another", "[Text({v: $1}), Rule]", [{ type: "Text", v: "a" }, { type: "Rule" }]],
    [
      "beside another a second union declares",
      "[Text({v: $1}), Image({src: $1})]",
      [
        { type: "Text", v: "a" },
        { type: "Image", src: "a" },
      ],
    ],
    ["under a name", "let b = Text({v: $1}) in {b: b}", { b: { type: "Text", v: "a" } }],
    ["by a map", '$1.split(",").map(Text({v: $1}))', [{ type: "Text", v: "a" }]],
    ["by a fn that names no result", "block($1)", { type: "Text", v: "a" }],
    ["by a fn that names its result", "contact($1)", { type: "Email", address: "a" }],
    ["in a branch", 'if $1 == "a" then Text({v: $1}) else Rule', { type: "Text", v: "a" }],
    ["in a tuple", "(Text({v: $1}), 1)", [{ type: "Text", v: "a" }, 1]],
    ["carrying nothing", "{m: Low, n: $1}", { m: "Low", n: "a" }],
  ])("is written under the key its union names: %s", async (_, json, sent) => {
    expect(await jsonOf(posting("Text", json), "a")).toStrictEqual(sent);
  });

  it("is sent by its tag where it is the body, whatever union shares the tag", async () => {
    const src = program('in=Text map-request={url: "/", body: let t = Text($1) in t}');
    const { body } = await requestHandedBy<{ body: unknown }>(src, "post", "a");
    expect(body).toStrictEqual({ _tag: "Text", _0: "a" });
  });

  it("is written under that key inside a body a name holds", async () => {
    const src = program('in=Text map-request={url: "/", body: let t = Json([Text({v: $1})]) in t}');
    const { body } = await requestHandedBy<{ body: unknown }>(src, "post", "a");
    expect(body).toStrictEqual({ _tag: "Json", _0: [{ type: "Text", v: "a" }] });
  });

  it("is written by what it holds under a union spelled as an Option", async () => {
    const maybe = `type Maybe = Some(Text) | None`;
    expect(await jsonOf(posting("Text", "[Some($1), None]", maybe), "a")).toStrictEqual([
      "a",
      null,
    ]);
  });
});

describe("two unions alike but for their tag=", () => {
  const PAIR = "{one: Contact, two: Invite, which: Bool, who: Role}";
  const pair = (which: boolean) => ({
    one: email("a"),
    two: email("b"),
    which,
    who: { _tag: which ? "Admin" : "Member" },
  });

  it.each([
    ["an if", "if $1.which then $1.one else $1.two"],
    ["a match", "match $1.who with | Admin -> $1.one | Member -> $1.two"],
  ])("are each written as their own in %s", async (_, json) => {
    const src = posting(PAIR, json);
    expect(await jsonOf(src, pair(true))).toStrictEqual({ type: "Email", address: "a" });
    expect(await jsonOf(src, pair(false))).toStrictEqual(email("b"));
  });

  it("are each written as their own in a list and a record", async () => {
    const src = posting(PAIR, "{all: [$1.one, $1.two], some: ($1.two, $1.one)}");
    const [one, two] = [{ type: "Email", address: "a" }, email("b")];
    expect(await jsonOf(src, pair(true))).toStrictEqual({ all: [one, two], some: [two, one] });
  });

  it.each([
    ["under a name", "let one = (if $1.which then $1.one else $1.two) in {it: one}", "one}"],
    ["in a list under a name", "let both = [$1.one, $1.two] in both", "both"],
    [
      "in a list of lists",
      "let both = [[$1.one], [$1.two]] in {n: 1, all: both.map($1)}",
      "both.map($1)}",
    ],
  ])("are refused where a value may be of either: %s", (_, json, at) => {
    const found = pointedDiagnosticsOf(posting(PAIR, json));
    expect(found.map((d) => d.code)).toEqual(["E0250"]);
    expect(found[0]?.message).toContain("JSON writes this value one way for ");
    expect(found[0]?.text.startsWith(at)).toBe(true);
  });
});

describe("a variant that two unions declare and JSON writes in two forms", () => {
  const message = (value: string, a: string, b: string): string =>
    `JSON writes ${value} one way for ${a} and another for ${b}, and nothing here says which it is: build it in a fn whose result type is the one meant (see docs/spec/http.md)`;

  it.each([
    ["{level: None}", '"None"', "Option", "Level", "None}"],
    ["[Some(1)]", '"Some"', "Option", "Health", "Some(1)]"],
    ["Email({address: $1})", '"Email"', "Contact", "Invite", "Email({address: $1})"],
    ["let e = Email({address: $1}) in e", '"Email"', "Contact", "Invite", "e"],
  ])("is refused in %s", (json, value, a, b, at) => {
    const found = pointedDiagnosticsOf(posting("Text", json));
    expect(found.map((d) => [d.code, d.message])).toEqual([["E0250", message(value, a, b)]]);
    expect(found[0]?.text.startsWith(at)).toBe(true);
  });

  it("is written by the type a fn's result gives it", async () => {
    expect(await jsonOf(posting("Text", "{level: level()}"), "a")).toStrictEqual({ level: "None" });
  });

  it("is written by the type of the value it stands beside", async () => {
    const src = posting("{level: Level}", "{level: if $1.level == Rough then $1.level else None}");
    expect(pointedDiagnosticsOf(src).map((d) => d.code)).toEqual(["E0250"]);
    const named = posting(
      "{level: Level}",
      "let l = (if $1.level == Rough then $1.level else None) in {level: l}",
    );
    expect(await jsonOf(named, { level: { _tag: "Exact" } })).toStrictEqual({ level: "None" });
  });
});

describe("a value of a type the checker does not know", () => {
  const send = async (value: unknown): Promise<unknown> => {
    const src = program("in=Map(Text, Text) map-request=$1");
    return (await requestHandedBy<{ body: unknown }>(src, "post", { body: value })).body;
  };

  it("has a variant's name under the key every union that declares it names", async () => {
    expect(await send([{ _tag: "Plot", _0: { points: [1] } }, { _tag: "Rule" }])).toStrictEqual([
      { type: "Plot", points: [1] },
      { type: "Rule" },
    ]);
    expect(await send([{ _tag: "Image", _0: { src: "a" } }])).toStrictEqual([
      { type: "Image", src: "a" },
    ]);
  });

  it("keeps a variant the unions write in two forms as the program holds it", async () => {
    expect(await send([email("a"), { _tag: "Nowhere" }])).toStrictEqual([email("a"), "Nowhere"]);
  });

  it("names a key that is a variant carrying nothing", async () => {
    const src = posting("List(Role)", "$1.fold({}, $1.insert($2, 1))");
    expect(await jsonOf(src, [{ _tag: "Admin" }])).toStrictEqual({ Admin: 1 });
    expect(await send([{ '{"_tag":"None"}': some(none), '{"_tag":"Pair","_0":1}': 2 }])).toEqual([
      { '{"_tag":"None"}': { _tag: "Some", _0: null }, '{"_tag":"Pair","_0":1}': 2 },
    ]);
  });
});
