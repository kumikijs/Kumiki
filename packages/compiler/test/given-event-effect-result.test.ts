import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { testResultsOf } from "./helpers/module.ts";

// An effect's outcome reaches its reducer as `<effect>.ok($value, $key)` / `.err($error, $key)`. A
// test writes those two positions as `given.event` fields named after them.
const PROGRAM = `slot status : Text = ""
slot count  : Int  = 0
effect persist cap=storage.write
               in=Text
               out=Result(Unit, Text)
               map-request={key: "notes", value: $1}
effect load cap=storage.read
            in=Unit
            out=Result(Option(Int), Text)
            map-request={key: "n", decode: Decoder.Json(Int)}
effect fetch cap=http.get
             in=Text
             out=Result(Text, HttpError)
             map-request={url: "/api/" + $1, decode: Decoder.Text}
reducer save    on=ui.click(Save)        do= emit persist("x")
reducer failed  on=persist.err($e, _)    do= status := "failed: " + $e
reducer keyed   on=persist.err(_, $k)    do= status := "key: " + $k
reducer saved   on=persist.ok(_, _)      do= status := "saved"
reducer loaded  on=load.ok($n, _)        do= count := $n.get-or(0)
reducer fetched on=fetch.err($e, _)      do= status := "fetch failed"
reducer oops    on=app.error             do= status := $event.message
tile Save = button(text="Save", onClick=save)
tile App  = column(Save, text(status), text(count.show))
app Results
  caps   = [storage.write, storage.read, http.get]
  routes = {"/" -> App, "/404" -> App}
  init   = []
`;

const reducerTest = (target: string, event: string, expectSlots: string, sections = ""): string =>
  `${PROGRAM}test t =
    reducer-test ${target}
        given  = {event: ${event}${sections}}
        expect = {slots: ${expectSlots}, effects: []}
`;

const propertyTest = (forAll: string, event: string, invariant: string): string =>
  `${PROGRAM}test t =
    property-test
        for-all   = ${forAll}
        given     = {event: ${event}}
        invariant = ${invariant}
`;

const passes = [expect.objectContaining({ name: "t", pass: true })];

describe("a reducer-test hands an effect-outcome reducer the result it binds", () => {
  it.each([
    [
      "the error, as $e",
      "failed",
      `{type: persist.err, error: "disk full"}`,
      `{status: "failed: disk full"}`,
    ],
    [
      "the request's key, as $k",
      "keyed",
      `{type: persist.err, error: "x", key: "draft"}`,
      `{status: "key: draft"}`,
    ],
    ["the value, as $n", "loaded", `{type: load.ok, value: Some(7)}`, `{count: 7}`],
    ["nothing, where every position is _", "saved", `{type: persist.ok}`, `{status: "saved"}`],
  ])("%s", async (_, target, event, slots) => {
    expect(await testResultsOf(reducerTest(target, event, slots))).toEqual(passes);
  });

  it("hands it the same result when the test mocks an effect", async () => {
    const src = reducerTest(
      "failed",
      `{type: persist.err, error: "disk full"}`,
      `{status: "failed: disk full"}`,
      `, mocks: {persist: ok(())}`,
    );
    expect(await testResultsOf(src)).toEqual(passes);
  });

  it("fails a test that expects another result", async () => {
    const src = reducerTest(
      "failed",
      `{type: persist.err, error: "disk full"}`,
      `{status: "failed: "}`,
    );
    expect(await testResultsOf(src)).toEqual([
      expect.objectContaining({ name: "t", pass: false, diffAt: "slots.status" }),
    ]);
  });

  it("hands a property-test's run-reducer the result too", async () => {
    const src = propertyTest(
      "{m: Text}",
      "{error: m}",
      `run-reducer(failed).slots.status == "failed: " + m`,
    );
    expect(await testResultsOf(src)).toEqual(passes);
  });
});

describe("a given.event result is held to what the trigger binds", () => {
  it.each([
    ["a storage error is Text", "failed", `{error: 5}`, "Expected Text but got Int"],
    [
      "a value is the out= type's ok half",
      "loaded",
      `{value: "seven"}`,
      "Expected Option(Int) but got Text",
    ],
  ])("%s", (_, target, event, message) => {
    expect(pointedErrorsOf(reducerTest(target, event, "{}"))).toEqual([
      { code: "E0201", message, text: expect.stringMatching(/^(5|"seven")/) },
    ]);
  });

  it.each([
    ["an http error, which the trigger does not type", "fetched", `{error: 5}`],
    ["a key, which no trigger types", "keyed", `{error: "x", key: 5}`],
    ["a result where the trigger binds _", "saved", `{value: ()}`],
  ])("accepts %s", (_, target, event) => {
    expect(pointedErrorsOf(reducerTest(target, event, "{}"))).toEqual([]);
  });

  const noField = (field: string, written: string) => ({
    code: "E0108",
    message:
      `Reducer "failed" runs on persist.err, which hands it no field "${field}": a test's ` +
      `given.event writes the result as "error" and the request's key as "key"`,
    text: expect.stringMatching(new RegExp(`^${written}`)),
  });
  const missing = {
    code: "E0214",
    message: `given.event is missing field "error", which reducer "failed" binds as $e on persist.err`,
    text: expect.stringMatching(/^\{/),
  };

  it.each([
    ["el, which an outcome does not have", `{type: persist.err, el: "disk full"}`, "el"],
    ["the bind's own name", `{type: persist.err, e: "disk full"}`, "e"],
    ["the other outcome's field", `{type: persist.err, value: "disk full"}`, "value"],
  ])("refuses %s, and the error it leaves out", (_, event, field) => {
    expect(pointedErrorsOf(reducerTest("failed", event, "{}"))).toEqual([
      noField(field, field),
      missing,
    ]);
  });

  it.each([
    ["no given.event", reducerTest("failed", "{}", "{}").replace("{event: {}}", "{}")],
    ["one that writes only the type", reducerTest("failed", "{type: persist.err}", "{}")],
  ])("refuses %s where the trigger binds the error", (_, src) => {
    expect(pointedErrorsOf(src).map((e) => [e.code, e.message])).toEqual([
      [missing.code, missing.message],
    ]);
  });

  it("holds a field to each reducer a property-test runs, and refuses one none of them has", () => {
    const both = `run-reducer(failed).slots.status == run-reducer(oops).slots.status`;
    const fields = [
      ...["message", "location", "episode-id", "cause", "category"],
      ...["error", "key"],
    ].map((f) => `"${f}"`);
    expect(
      pointedErrorsOf(propertyTest("{m: Text}", `{error: m, message: m, nope: 1}`, both)),
    ).toEqual([
      {
        code: "E0108",
        message: `Reducers "oops" and "failed" read given.event, and neither has a field "nope" (${fields.join(" / ")})`,
        text: expect.stringMatching(/^nope/),
      },
    ]);
  });

  it("refuses a property-test's run-reducer a result it leaves out", () => {
    const src = propertyTest(
      "{m: Text}",
      "{type: persist.err}",
      "run-reducer(failed).slots.status == m",
    );
    expect(pointedErrorsOf(src).map((e) => [e.code, e.message])).toEqual([
      [missing.code, missing.message],
    ]);
  });
});
