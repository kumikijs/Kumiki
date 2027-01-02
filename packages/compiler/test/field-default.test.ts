import { describe, expect, it } from "vitest";
import { codesOf, pointedDiagnosticsOf, summariesOf } from "./helpers/diagnostics.ts";
import { type DecodeCheck, decodeHandedBy } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

const HELPERS = `
type Role = Admin | Member
fn first() -> Text = "a" + "b"`;

const declaring = (types: string): string =>
  withApp(`${HELPERS}
${types}
tile App = text("x")`);

const reading = (types: string, t: string): string =>
  withApp(
    `${HELPERS}
${types}
effect load cap=storage.read in=Unit out=Result(Option(${t}), Text)
  map-request={key: "k", decode: Decoder.Json(${t})}
reducer failed on=load.err(_, _) do= seen := true
slot seen : Bool = false
tile App = text(seen.show)`,
    { caps: "storage.read" },
  );

/** What `Decoder.Json(t)` answers for `value`. */
async function read(types: string, t: string, value: unknown): Promise<ReturnType<DecodeCheck>> {
  return ((await decodeHandedBy(reading(types, t))) as DecodeCheck)(value);
}

const ok = (value: unknown) => ({ kind: "ok", value });

describe("a field's default", () => {
  it.each([
    { field: "starred: Bool = false", read: false },
    { field: "n: Int = -1", read: -1 },
    { field: "tags: List(Text) = []", read: [] },
    { field: "by: Map(Text, Int) = {}", read: {} },
    { field: "role: Role = Member", read: { _tag: "Member" } },
    { field: 'nick: Option(Text) = Some("x")', read: { _tag: "Some", _0: "x" } },
    { field: "at: {x: Int, y: Int} = {x: 1, y: 2}", read: { x: 1, y: 2 } },
    { field: "name: Text = first()", read: "ab" },
    { field: 'title: Text where nonempty = "untitled"', read: "untitled" },
  ])("is what a record without it is read with: $field", async ({ field, read: held }) => {
    const [name = ""] = field.split(":");
    const types = `type Row = {id: Int, ${field}}`;
    expect(await read(types, "Row", { id: 1 })).toStrictEqual(ok({ id: 1, [name]: held }));
  });

  it("is read at every depth, and through a generic", async () => {
    const types = `type Row = {id: Int, starred: Bool = false}
type Page(T) = {rows: List(T), sort: {by: Text, down: Bool = true}, first: Option(T) = None}`;
    expect(
      await read(types, "Page(Row)", {
        rows: [{ id: 1 }, { id: 2, starred: true }],
        sort: { by: "id" },
      }),
    ).toStrictEqual(
      ok({
        rows: [
          { id: 1, starred: false },
          { id: 2, starred: true },
        ],
        sort: { by: "id", down: true },
        first: { _tag: "None" },
      }),
    );
  });

  it("is a value of its own in each record", async () => {
    const answer = await read("type Row = {tags: List(Text) = []}", "List(Row)", [{}, {}]);
    const [a, b] = answer.value as { tags: unknown[] }[];
    expect(a?.tags).not.toBe(b?.tags);
  });

  it.each([
    { value: { id: 1, starred: "yes" }, kind: "expected Bool" },
    { value: { id: 1, starred: null }, kind: "expected Bool" },
  ])("stands in for no field that is there: $value", async ({ value, kind }) => {
    const types = "type Row = {id: Int, starred: Bool = false}";
    expect(await read(types, "Row", value)).toStrictEqual({
      kind: "err",
      value: { kind, args: [], path: ["starred"] },
    });
  });

  // A key is the text it is stored under, so one without the field is another key.
  it("does not stand in within a structured key", async () => {
    const types = "type Cell = {x: Int, y: Int = 0}";
    expect(await read(types, "Map(Cell, Int)", { '{"x":1}': 1 })).toMatchObject({ kind: "err" });
  });

  it("leaves a literal of the type to write the field", () => {
    const src = declaring(`type Row = {id: Int, starred: Bool = false}
slot row : Row = {id: 1}`);
    expect(codesOf(src)).toEqual(["E0214"]);
  });

  it.each([
    ['type Row = {n: Int = "x"}', "E0201", '"x"}'],
    ["type Row = {role: Role = Owner}", "E0216", "Owner}"],
    ["type Row = {at: {x: Int} = {y: 1}}", "E0214", "{y: 1}}"],
    // An argument of the parameter can be any type.
    ["type Box(T) = {v: T = 0}", "E0201", "0}"],
    ['type Row = {name: Text = who}\nslot who : Text = ""', "E0304", "who}"],
    ["type Row = {path: Text = route.path}", "E0304", "route.path}"],
    ['type Row = {title: Text where nonempty = ""}', "E0249", '""}'],
    ["type Row = {n: Int where between(1, 9) = 0}", "E0249", "0}"],
    ["type Row = {o: {a: Int, a: Int} = {a: 1, a: 2}}", "E0008", "a: Int} = {a: 1, a: 2}}"],
  ])("is refused in %s", (types, code, text) => {
    expect(pointedDiagnosticsOf(declaring(types))[0]).toMatchObject({ code, text });
  });

  it.each([
    "slot row : {n: Int = 0} = {n: 1}",
    "fn f(r: {n: Int = 0}) -> Int = r.n",
  ])("is written in a type definition alone: %s", (src) => {
    expect(summariesOf(declaring(src))).toEqual([
      expect.stringMatching(/^E0000 .*write this record as a `type` definition/),
    ]);
  });
});

describe("a read by a type whose failure no reducer takes", () => {
  const WARNING = {
    code: "W0229",
    message:
      'Effect "load" reads what storage.read holds by a type, and no reducer takes its .err: a value the type refuses, such as one an earlier release stored, looks to the program like none, and the next write replaces it. Add a reducer on=load.err($why, _) that keeps the program from writing',
  };

  const program = (effect: string, rest = "", caps = "storage.read"): string =>
    withApp(
      `slot seen : Text = ""
${effect}
reducer loaded on=load.ok($v, _) do= seen := "x"
${rest}
tile App = text(seen)`,
      { caps },
    );

  const READ = `effect load cap=storage.read in=Unit out=Result(Option(Int), Text)
  map-request={key: "k", decode: Decoder.Json(Int)}`;

  it("is warned about at the effect", () => {
    expect(pointedDiagnosticsOf(program(READ))).toMatchObject([
      { ...WARNING, text: "effect load cap=storage.read in=Unit out=Result(Option(Int), Text)" },
    ]);
  });

  it.each([
    ["session.read", READ.replace("storage.read", "session.read"), ""],
    [
      "indexed.read",
      `effect load cap=indexed.read in=Unit out=Result(Option(Int), Text)
  map-request={store: "s", key: "k", decode: Decoder.Json(Int)}`,
      "",
    ],
    [
      "storage.read",
      `effect load cap=storage.read in={key: Text, decode: Decoder} out=Result(Option(Int), Text)`,
      `reducer boot on=app.start do= emit load({key: "k", decode: Decoder.Json(Int)})`,
    ],
  ])("is warned about on %s, wherever the decoder is written", (cap, effect, rest) => {
    expect(codesOf(program(effect, rest, cap)).filter((c) => c === "W0229")).toEqual(["W0229"]);
  });

  it("is not warned about for one whose answer none takes either", () => {
    const unread = program(READ).replace(/reducer loaded.*/, "");
    expect(codesOf(unread)).toEqual([]);
  });

  it.each([
    ["one a reducer takes", READ, "reducer failed on=load.err($e, _) do= seen := $e"],
    [
      "a read as text, which refuses nothing",
      `effect load cap=storage.read in=Unit out=Result(Option(Text), Text)
  map-request={key: "k", decode: Decoder.Text}`,
      "",
    ],
    [
      "a read with no decode, which checks nothing",
      `effect load cap=storage.read in=Unit out=Result(Option(Int), Text)
  map-request={key: "k"}`,
      "",
    ],
  ])("is not warned about for %s", (_, effect, rest) => {
    expect(codesOf(program(effect, rest))).toEqual([]);
  });
});
