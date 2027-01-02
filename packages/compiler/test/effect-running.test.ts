import { type Def, lex, parse, referencesIn } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { codesOf, messagesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { loadApp, loadTests } from "./helpers/module.ts";

type Parts = { defs?: string; shown?: string; reducer?: string; init?: string };

/** A program with effects that take a record, an `Int` and nothing. */
const program = ({
  defs = "",
  shown = "save-note.running",
  reducer = "()",
  init = "",
}: Parts): string => `
type Note = {title: Text}
slot count : Int = 0
effect save-note cap=http.post in=Note out=Result(Unit, HttpError)
                 map-request={url: "/notes", body: Json($1), decode: Decoder.None}
effect load-user cap=http.get in=Int out=Result(Text, HttpError) policy=latest-per-key($1)
                 map-request={url: "/users/" + $1.show, decode: Decoder.Text}
effect refresh cap=http.get in=Unit out=Result(Text, HttpError)
               map-request={url: "/stats", decode: Decoder.Text}
effect SaveAll cap=http.post in=Int out=Result(Unit, HttpError)
               map-request={url: "/all", body: Json($1), decode: Decoder.None}
${defs}
reducer go on=ui.click(Go) do= ${reducer}
tile Go = button(text="go", disabled=${shown})
app A caps=[http.get, http.post] routes={"/" -> Go} init=[${init}]
`;

describe("<effect>.running", () => {
  it.each([
    "save-note.running",
    'save-note.running({title: "a"})',
    "load-user.running(count)",
    "refresh.running",
    "SaveAll.running",
    "SaveAll.running(count)",
    "confirm.running",
    "!save-note.running & count > 0",
    "[1, 2].filter(load-user.running($1)).is-empty",
  ])("is a Bool: %s", (shown) => {
    expect(messagesOf(program({ shown }))).toEqual([]);
  });

  it("is a Bool where another type is asked for", () => {
    const source = program({ reducer: "count := save-note.running" });
    expect(messagesOf(source)).toEqual([expect.stringMatching(/Int.*Bool/)]);
  });

  it("may be read in a request, which is made when the effect runs", () => {
    const defs = `effect ping cap=http.get in=Unit out=Result(Unit, HttpError)
      map-request={url: if save-note.running then "/busy" else "/free", decode: Decoder.None}`;
    expect(messagesOf(program({ defs }))).toEqual([]);
  });

  it("may be read in a reducer, and in the argument of an emit", () => {
    const reducer = "if save-note.running then () else emit load-user(count)";
    expect(messagesOf(program({ reducer }))).toEqual([]);
  });

  it.each([
    [
      "one letter off",
      "save-not.running",
      'Reference to undefined name "save-not" — did you mean "save-note"?',
    ],
    [
      "one letter off, asked about an input",
      "lod-user.running(count)",
      'Reference to undefined name "lod-user" — did you mean "load-user"?',
    ],
    [
      "in another case",
      "saveNote.running",
      'Reference to undefined name "saveNote" — did you mean "save-note"?',
    ],
    [
      "capitalised",
      "SaveAl.running",
      'Reference to undefined name "SaveAl" — did you mean "SaveAll"?',
    ],
  ])("says which effect was meant by a name %s", (_what, shown, message) => {
    const [name = ""] = shown.split(".");
    expect(pointedDiagnosticsOf(program({ shown }))).toEqual([
      { code: "E0103", message, text: expect.stringContaining(name) },
    ]);
  });

  it.each([
    "save-note",
    "save-note.busy",
  ])("is all that an expression asks of an effect: %s", (shown) => {
    expect(messagesOf(program({ shown: `${shown} == count` }))).toEqual([
      'Reference to undefined name "save-note" — it is an effect, of which an expression reads only "save-note.running"',
    ]);
  });

  it("takes an input of the effect's type", () => {
    expect(pointedDiagnosticsOf(program({ shown: 'load-user.running("a")' }))).toEqual([
      expect.objectContaining({ code: "E0201", text: expect.stringContaining('"a"') }),
    ]);
  });

  it("takes one input at most, and none of an effect that is emitted with none", () => {
    expect(messagesOf(program({ shown: "load-user.running(1, 2)" }))).toEqual([
      '"load-user.running" takes the one input it asks about, or none, but got 2 arguments',
    ]);
    expect(messagesOf(program({ shown: "refresh.running(1)" }))).toEqual([
      '"refresh.running" takes no argument, as effect "refresh" declares in=Unit, but got 1',
    ]);
  });

  it("is for no fn, which reads nothing but its arguments", () => {
    const defs = "fn busy(n: Int) -> Bool = save-note.running";
    expect(pointedDiagnosticsOf(program({ defs, shown: "busy(1)" }))).toEqual([
      {
        code: "E0305",
        message: 'fn "busy" must not ask whether effect "save-note" is running',
        text: expect.stringContaining("save-note"),
      },
    ]);
  });

  it("is for no initial value, which is computed before anything runs", () => {
    const defs = "slot busy : Bool = save-note.running";
    expect(pointedDiagnosticsOf(program({ defs, shown: "busy" }))).toEqual([
      {
        code: "E0304",
        message:
          'An initial value is computed once, before any effect runs, so it cannot ask whether effect "save-note" is running; read "save-note.running" where the answer is used',
        text: expect.stringContaining("save-note"),
      },
    ]);
  });
});

describe("a name that is an effect and a value", () => {
  it("is the value, whose own field .running may be", () => {
    const defs = "type Job = {running: Int}\nslot refresh-job : Job = {running: 1}";
    const slot = defs.replace("refresh-job", "refresh");
    expect(messagesOf(program({ defs: slot, shown: "refresh.running == 1" }))).toEqual([]);
  });

  it.each([
    ["a slot", { defs: 'slot refresh : Text = ""', shown: "refresh.running" }],
    ["a name bound there", { shown: '(let refresh = "" in refresh.running)' }],
  ])("is said to hide the effect, where it is %s with no such member", (_what, parts) => {
    expect(messagesOf(program(parts))).toEqual([
      expect.stringMatching(
        /\.?running.*the name "refresh" is a value here, which hides the effect$/,
      ),
    ]);
  });
});

describe("what reads <effect>.running", () => {
  it("refers to the effect, so a rename reaches it", () => {
    const ast = parse(lex(program({ shown: "save-note.running | SaveAll.running(1)" })));
    const effects = new Set(["save-note", "SaveAll"]);
    const none = new Set<string>();
    const index = {
      type: none,
      slot: none,
      effect: effects,
      reducer: none,
      tile: none,
      fn: none,
      theme: none,
      motion: none,
    };
    const go = ast.defs.find((d: Def) => d.kind === "TileDef") as Def;
    expect(referencesIn(go, index).map(({ layer, name }) => `${layer}.${name}`)).toEqual([
      "effect.save-note",
      "effect.SaveAll",
    ]);
  });

  it("is answered false in app.init, before the app there is to ask is made", async () => {
    const source = program({ init: "load-user(if save-note.running then 1 else 2)" });
    expect(codesOf(source)).toEqual([]);
    const { init } = await loadApp<{ init: { args: unknown[] }[] }>(source);
    expect(init.map(({ args }) => args)).toEqual([[2]]);
  });
});

describe("the effects a test starts with running", () => {
  const save = 'if save-note.running then count := count + 1 else emit save-note({title: "a"})';
  const tested = (test: string, parts: Parts = {}): string =>
    `${program({ reducer: save, ...parts })}\n${test}`;
  const outcomes = async (source: string): Promise<unknown[]> =>
    (await loadTests(source)).map(({ run }) => run().pass);

  it("are what a reducer-test, a tile-test and a property-test run with", async () => {
    const tests = `
test busy =
  reducer-test go
    given  = {slots: {count: 1}, running: [save-note]}
    expect = {slots: {count: 2}, effects: []}
test free =
  reducer-test go
    given  = {slots: {count: 1}}
    expect = {slots: {count: 1}, effects: [save-note({title: "a"})]}
test is-off =
  tile-test Go
    given  = {running: [save-note({title: "a"})]}
    expect = button(text="go", disabled=true)
test is-on =
  tile-test Go
    given  = {running: [load-user(1)]}
    expect = button(text="go", disabled=false)
test counts-while-busy =
  property-test
    for-all   = {n: Int where between(0, 9)}
    given     = {slots: {count: n}, running: [save-note]}
    invariant = run-reducer(go).slots.count == n + 1`;
    const source = tested(tests);
    expect(messagesOf(source)).toEqual([]);
    expect(await outcomes(source)).toEqual([true, true, true, true, true]);
  });

  it("run for the input they are given, or for one of their own", async () => {
    const shown = "load-user.running(count)";
    const disabled = (given: string, answer: boolean, i: number): string => `
test given-${i} =
  tile-test Go
    given  = {slots: {count: 1}, running: [${given}]}
    expect = button(text="go", disabled=${answer})`;
    const tests = [
      disabled("load-user(1)", true, 1),
      disabled("load-user(2)", false, 2),
      disabled("load-user", false, 3),
    ];
    expect(await outcomes(tested(tests.join("\n"), { shown }))).toEqual([true, true, true]);
  });

  it("are joined by what the reducers emit, until its mock answers", async () => {
    const defs = `reducer again on=load-user.ok(_, _) do= if save-note.running then count := 7 else ()
reducer done on=save-note.ok(_, _) do= if save-note.running then count := 8 else ()`;
    const reducer = `emit load-user(1)
                                 emit save-note({title: "a"})`;
    const test = `
test chain =
  reducer-test go
    given  = {slots: {count: 0}, mocks: {load-user: ok("u"), save-note: ok(())}}
    expect = {slots: {count: 7}, effects: []}`;
    const source = tested(test, { defs, reducer });
    expect(messagesOf(source)).toEqual([]);
    expect(await outcomes(source)).toEqual([true]);
  });

  it.each([
    ["save-note", "`given.running` must be a list of effects"],
    ["[1]", "A `given.running` entry must name an effect, `<effect>` or `<effect>(…)`"],
    ["[save-nte]", 'Reference to undefined effect "save-nte"'],
    ['[load-user("a")]', expect.stringContaining("Int")],
  ])("are checked: %s", (running, message) => {
    const test = `
test busy =
  reducer-test go
    given  = {running: ${running}}
    expect = {effects: []}`;
    expect(messagesOf(tested(test))).toEqual([message]);
  });
});
