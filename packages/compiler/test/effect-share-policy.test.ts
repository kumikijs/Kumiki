import { describe, expect, it } from "vitest";
import { codesOf, messagesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { loadApp, testResultsOf } from "./helpers/module.ts";

type Parts = { policy?: string; input?: string; reducer?: string; more?: string };

const program = ({
  policy = "share",
  input = "Int",
  reducer = "emit load-user(1)",
  more = "",
}: Parts): string => `
type User = {id: Int, name: Text}
slot users : Map(Int, User) = {}
effect load-user cap=http.get in=${input} out=Result(User, HttpError) policy=${policy}
                 map-request={url: "/api/users", decode: Decoder.Json(User)}
effect ping cap=http.get in=Unit out=Result(Unit, HttpError)
            map-request={url: "/api/ping", decode: Decoder.None}
reducer go on=ui.click(Go) do= ${reducer}
reducer loaded on=load-user.ok($u, _) do= users[$u.id] := $u
reducer failed on=load-user.err(_, _) do= ()
tile Go = button(text="go")
app A caps=[http.get] routes={"/" -> Go} init=[]
${more}
`;

type Shared = { kind: string; keyOf: (input: unknown) => string; freshMs: number };
type Loaded = {
  effects: Record<string, { policy?: Shared }>;
  reducers: { name: string; apply: (live: object, payload: object) => { emits: unknown[] } }[];
};

describe("policy=share", () => {
  it.each([
    ["share", 0, "1"],
    ["share(fresh=30s)", 30_000, "1"],
    ["share($1 + 1)", 0, "2"],
    ["share($1 + 1, fresh=5m)", 300_000, "2"],
  ])("is lowered with its key and its time: %s", async (policy, freshMs, key) => {
    const { effects } = await loadApp<Loaded>(program({ policy }), "share");
    const lowered = effects["load-user"]?.policy;
    expect(lowered).toMatchObject({ kind: "share", freshMs });
    expect(lowered?.keyOf(1)).toBe(key);
  });

  it("needs no key for an effect with no input", () => {
    const source = program({ input: "Unit", reducer: "emit load-user()" });
    expect(messagesOf(source)).toEqual([]);
  });

  it.each([
    ["share()", "E0000"],
    ["share(1s)", "E0000"],
    ["share($1, 30s)", "E0000"],
    ["share($1, stale=30s)", "E0000"],
    ["share(fresh=30)", "E0000"],
    ["share(fresh=30s, $1)", "E0000"],
    ["share($2)", "E0103"],
  ])("is refused in another form: %s", (policy, code) => {
    expect(codesOf(program({ policy }))).toEqual([code]);
  });

  it.each([
    ["share($1)", "share($1)"],
    ["share", "share"],
  ])("refuses a key that is not told apart by its value: %s", (policy, at) => {
    const source = program({ policy, input: "{price: Float}", reducer: "()" });
    expect(pointedDiagnosticsOf(source)).toEqual([
      expect.objectContaining({
        code: "E0233",
        message: expect.stringMatching(/^A share key of type \{price: Float\} .* holds a Float/),
      }),
    ]);
    expect(source).toContain(at);
  });
});

describe("emit <effect>.refetch(…)", () => {
  it.each([
    ["a statement", "emit load-user.refetch(1)"],
    ["a value", "let id = emit load-user.refetch(1)"],
  ])("is told to the dispatcher, as %s", async (_form, reducer) => {
    const { reducers } = await loadApp<Loaded>(program({ reducer }), "share");
    const { emits } = reducers.find((r) => r.name === "go")?.apply({ users: {} }, {}) ?? {};
    expect(emits).toEqual([
      expect.objectContaining({ effect: "load-user", args: [1], refetch: true }),
    ]);
  });

  it.each([
    [
      "an effect without policy=share",
      "emit ping.refetch()",
      [["E0104", '"ping.refetch" exists only where effect "ping" has policy=share: write "ping"']],
    ],
    [
      "an effect that does not exist",
      "emit load-usr.refetch(1)",
      [["E0104", 'Reference to undefined effect "load-usr"']],
    ],
    ["another member", "emit load-user.again(1)", [["E0000", expect.stringContaining("refetch")]]],
    [
      "no call",
      "emit load-user.refetch",
      [["E0000", expect.stringContaining("emit load-user.refetch()")]],
    ],
    ["an argument of another type", 'emit load-user.refetch("1")', [["E0202", expect.any(String)]]],
  ])("is refused for %s", (_what, reducer, expected) => {
    const found = pointedDiagnosticsOf(program({ reducer })).map((d) => [d.code, d.message]);
    expect(found).toEqual(expected);
  });

  it("is told apart from a plain emit in a test", async () => {
    const test = (name: string, effects: string) => `
test ${name} =
  reducer-test go
    given  = {event: {type: ui.click, target: Go}}
    expect = {effects: [${effects}]}`;
    const more = [
      test("a-refetch", "load-user.refetch(1)"),
      test("any-refetch", "load-user.refetch"),
      test("a-plain-emit", "load-user(1)"),
      test("another-input", "load-user.refetch(2)"),
    ].join("\n");
    const source = program({ reducer: "emit load-user.refetch(1)", more });
    expect(
      (await testResultsOf(source, "share")).map(({ name, pass }) => `${name}: ${pass}`),
    ).toEqual([
      "a-refetch: true",
      "any-refetch: true",
      "a-plain-emit: false",
      "another-input: false",
    ]);
  });

  it("is no request that a test has running", () => {
    const more = `
test runs =
  reducer-test go
    given  = {event: {type: ui.click, target: Go}, running: [load-user.refetch(1)]}
    expect = {effects: [load-user]}`;
    expect(codesOf(program({ more }))).toEqual(["E0713"]);
  });
});
