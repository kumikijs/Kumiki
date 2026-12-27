import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { loadTests, runTest, testResultsOf } from "./helpers/module.ts";

// A test hands `$event` the `given.event` record's fields other than `type` and `target` (or its
// `el` value), so a reducer whose trigger types `$event` reads them as that type.
const PROGRAM = `slot last : Text = ""
slot at : Text = ""
reducer onPanic   on=app.error do= last := $event.message
reducer onItemErr on=route.error("/items/:id") do= at := $event.pattern
reducer onClick   on=ui.click(Go) do= last := "clicked"
tile Go = button(text="go")
tile App = column(Go, text(last), text(at))
app R
  caps = []
  routes = {"/" -> App, "/items/:id" -> App, "/404" -> App}
  init = []
`;

/** `given` holds `event` and, after it, any `sections` written as `, name: value`. */
const reducerTest = (target: string, event: string, sections = ""): string => `${PROGRAM}test t =
    reducer-test ${target}
        given  = {slots: {last: ""}, event: ${event}${sections}}
        expect = {slots: {last: ""}, effects: []}
`;

const propertyTest = (forAll: string, event: string, invariant: string): string =>
  `${PROGRAM}test t =
    property-test
        for-all   = ${forAll}
        given     = {slots: {last: ""}, event: ${event}}
        invariant = ${invariant}
`;

const PANIC_FIELDS = ["message", "location", "episode-id", "cause", "category"];
const PANIC_FIELD_LIST = PANIC_FIELDS.map((f) => `"${f}"`).join(" / ");

const noField = (reducer: string, type: string, field: string, fields: string) => ({
  code: "E0108",
  message:
    `Reducer "${reducer}" reads $event as a ${type}, which has no field "${field}" ` +
    `(${fields}): a test's given.event names as many of them as the test needs`,
});

describe("a reducer-test's given.event is the $event its target's trigger declares", () => {
  it.each([
    ["message", "5", "Expected Text but got Int"],
    ["location", "true", "Expected Text but got Bool"],
    ["episode-id", "true", "Expected Option(Text) but got Bool"],
    ["cause", "1", "Expected Option(Text) but got Int"],
    ["category", "true", "Expected Text but got Bool"],
  ])("an app.error reducer's %s given %s is %s", (field, value, message) => {
    expect(pointedErrorsOf(reducerTest("onPanic", `{${field}: ${value}}`))).toEqual([
      { code: "E0201", message, text: expect.stringMatching(new RegExp(`^${value}\\b`)) },
    ]);
  });

  it.each([
    ["one field", `{message: "boom"}`],
    [
      "every field",
      `{message: "boom", location: "r", episode-id: None, cause: Some("x"), category: "reducer"}`,
    ],
    [
      "a type and a target, which the payload leaves out",
      `{type: app.error, target: Go, message: "boom"}`,
    ],
    ["no field", "{}"],
    ["an empty el", "{el: {}}"],
    ["an el beside fields it leaves unchecked", `{el: {message: "x"}, mesage: 1}`],
  ])("an app.error reducer takes %s", (_, event) => {
    expect(pointedErrorsOf(reducerTest("onPanic", event))).toEqual([]);
  });

  it.each([
    ["the payload", `{mesage: "boom"}`],
    ["an el record", `{el: {mesage: "boom"}}`],
  ])("reports a field PanicInfo does not have at the field, in %s", (_, event) => {
    expect(pointedErrorsOf(reducerTest("onPanic", event))).toEqual([
      {
        ...noField("onPanic", "PanicInfo", "mesage", PANIC_FIELD_LIST),
        text: expect.stringMatching(/^mesage:/),
      },
    ]);
  });

  it("holds an Option field to its variants", () => {
    expect(pointedErrorsOf(reducerTest("onPanic", `{episode-id: Ok("e1")}`))).toEqual([
      {
        code: "E0216",
        message: 'Variant "Ok" is not a member of type "Option(Text)"',
        text: expect.stringMatching(/^Ok\(/),
      },
    ]);
  });

  it("holds a route.error reducer to RouteErrorInfo, pattern included", () => {
    expect(
      pointedErrorsOf(reducerTest("onItemErr", `{pattern: "/items/:id", message: "x"}`)),
    ).toEqual([]);
    expect(pointedErrorsOf(reducerTest("onItemErr", "{pattern: 5}"))).toEqual([
      { code: "E0201", message: "Expected Text but got Int", text: expect.stringMatching(/^5\b/) },
    ]);
  });

  it("refuses pattern to an app.error reducer, which is never handed one", () => {
    expect(pointedErrorsOf(reducerTest("onPanic", `{pattern: "/items/:id"}`))).toEqual([
      {
        ...noField("onPanic", "PanicInfo", "pattern", PANIC_FIELD_LIST),
        text: expect.stringMatching(/^pattern:/),
      },
    ]);
  });

  it("checks the el value, which the test hands $event in place of the other fields", () => {
    expect(pointedErrorsOf(reducerTest("onPanic", "{el: {message: 5}}"))).toEqual([
      { code: "E0201", message: "Expected Text but got Int", text: expect.stringMatching(/^5\b/) },
    ]);
  });

  it("holds an el written as another expression to the whole type", () => {
    expect(pointedErrorsOf(reducerTest("onPanic", "{el: last}"))).toEqual([
      {
        code: "E0201",
        message: "Expected PanicInfo but got Text",
        text: expect.stringMatching(/^last\b/),
      },
    ]);
  });

  it("checks the event of a reducer-test that mocks effects too", () => {
    const src = reducerTest("onPanic", "{message: 5}", ", mocks: {}");
    expect(pointedErrorsOf(src)).toMatchObject([
      { code: "E0201", text: expect.stringMatching(/^5\b/) },
    ]);
  });

  it("leaves the payload of a trigger that declares no $event type alone", () => {
    expect(
      pointedErrorsOf(reducerTest("onClick", "{type: ui.click, target: Go, anything: 5}")),
    ).toEqual([]);
  });
});

describe("a property-test's given.event is the $event of each reducer the invariant runs", () => {
  it("holds a for-all value to the field it fills", () => {
    const invariant = `run-reducer(onPanic).slots.last == m`;
    expect(pointedErrorsOf(propertyTest("{m: Text}", "{message: m}", invariant))).toEqual([]);
    const reads = `run-reducer(onPanic).slots.last == ""`;
    expect(pointedErrorsOf(propertyTest("{m: Int}", "{message: m}", reads))).toEqual([
      { code: "E0201", message: "Expected Text but got Int", text: expect.stringMatching(/^m\b/) },
    ]);
  });

  it("checks the event of a reducer run through the method spelling", () => {
    const invariant = `run-reducer(onClick).run-reducer(onPanic).slots.last == ""`;
    expect(pointedErrorsOf(propertyTest("{m: Text}", "{mesage: m}", invariant))).toMatchObject([
      { code: "E0108", text: expect.stringMatching(/^mesage:/) },
    ]);
  });

  it("reports a misspelt field once, however many times the reducer runs", () => {
    const invariant = `run-reducer(onPanic).slots.last == run-reducer(onPanic).slots.last`;
    expect(pointedErrorsOf(propertyTest("{m: Text}", "{mesage: m}", invariant))).toMatchObject([
      { code: "E0108", text: expect.stringMatching(/^mesage:/) },
    ]);
  });

  describe("when the invariant runs an app.error and a route.error reducer", () => {
    const both = `run-reducer(onPanic).slots.last == run-reducer(onItemErr).slots.at`;

    it("reports a field both types hold, of the wrong type, once", () => {
      expect(pointedErrorsOf(propertyTest("{m: Int}", "{message: m}", both))).toEqual([
        {
          code: "E0201",
          message: "Expected Text but got Int",
          text: expect.stringMatching(/^m\b/),
        },
      ]);
    });

    it("takes a field only one of the types has", () => {
      const event = `{message: m, pattern: "/items/:id"}`;
      expect(pointedErrorsOf(propertyTest("{m: Text}", event, both))).toEqual([]);
    });

    it.each([
      ["an Int", "{m: Text}", "5", "Int"],
      ["a PanicInfo", "{p: PanicInfo}", "p", "PanicInfo"],
    ])("holds %s el value to RouteErrorInfo, which has every PanicInfo field", (_, forAll, value, got) => {
      expect(pointedErrorsOf(propertyTest(forAll, `{el: ${value}}`, both))).toEqual([
        {
          code: "E0201",
          message: `Expected RouteErrorInfo but got ${got}`,
          text: expect.stringMatching(new RegExp(`^${value}\\b`)),
        },
      ]);
    });

    it("takes a RouteErrorInfo el value, which the app.error reducer reads as a PanicInfo", () => {
      expect(pointedErrorsOf(propertyTest("{p: RouteErrorInfo}", "{el: p}", both))).toEqual([]);
    });

    it("reports a field neither type has once, naming both readers", () => {
      expect(pointedErrorsOf(propertyTest("{m: Text}", "{mesage: m}", both))).toEqual([
        {
          code: "E0108",
          message:
            `Reducers "onPanic" and "onItemErr" read $event as a PanicInfo and a RouteErrorInfo, ` +
            `and neither has a field "mesage" (${PANIC_FIELD_LIST} / "pattern"): ` +
            "a test's given.event names as many of them as the test needs",
          text: expect.stringMatching(/^mesage:/),
        },
      ]);
    });
  });

  it("leaves the event alone where run-reducer is the program's own fn", () => {
    const src = `fn run-reducer(x: Int) -> Int = x + 1
${propertyTest("{onPanic: Int}", "{message: 5}", "run-reducer(onPanic) == onPanic + 1")}`;
    expect(pointedErrorsOf(src)).toEqual([]);
  });

  it("leaves the event alone when the invariant runs no reducer with a typed $event", () => {
    const invariant = `run-reducer(onClick).slots.last == "clicked"`;
    expect(
      pointedErrorsOf(propertyTest("{m: Int}", "{type: ui.click, target: Go, n: m}", invariant)),
    ).toEqual([]);
  });
});

describe("a field the test's given.event leaves out holds a value of its type", () => {
  /** A reducer-test that seeds both slots apart from what any default holds. */
  const seeded = (target: string, given: string, slots: string): string => `${PROGRAM}test t =
    reducer-test ${target}
        given  = {slots: {last: "seed", at: "seed"}${given}}
        expect = {slots: ${slots}, effects: []}
`;

  it.each([
    ["no given.event", ""],
    ["an empty given.event", ", event: {}"],
    ["an empty el", ", event: {el: {}}"],
    ["an empty given.event beside mocks", ", event: {}, mocks: {}"],
  ])("an app.error reducer given %s reads message as an empty Text", async (_, given) => {
    const results = await testResultsOf(seeded("onPanic", given, `{last: "", at: "seed"}`));
    expect(results).toEqual([expect.objectContaining({ name: "t", pass: true })]);
  });

  it.each([
    ["no given.event", ""],
    ["an empty given.event", ", event: {}"],
  ])("a route.error reducer given %s reads its own pattern", async (_, given) => {
    const results = await testResultsOf(
      seeded("onItemErr", given, `{last: "seed", at: "/items/:id"}`),
    );
    expect(results).toEqual([expect.objectContaining({ name: "t", pass: true })]);
  });

  it("hands each reducer an invariant runs the fields it leaves out as its own type's", async () => {
    const both = `run-reducer(onPanic).slots.last == m && run-reducer(onItemErr).slots.at == "/items/:id"`;
    const results = await testResultsOf(propertyTest("{m: Text}", "{message: m}", both));
    expect(results).toEqual([expect.objectContaining({ name: "t", pass: true })]);
  });
});

describe("a panic reducer's $el holds only the fields the test writes", () => {
  /** A reducer-test of a reducer that writes `$el.message` into `last`. */
  const elTest = (
    given: string,
    last: string,
  ): string => `${PROGRAM}reducer onEl on=app.error do= last := $el.message
test t =
    reducer-test onEl
        given  = {slots: {last: "seed"}${given}}
        expect = {slots: {last: ${last}}, effects: []}
`;

  it.each([
    ["no given.event", ""],
    ["an empty given.event beside mocks", ", event: {}, mocks: {}"],
  ])("so with %s, $el.message is not filled in", async (_, given) => {
    expect(await testResultsOf(elTest(given, `""`))).toEqual([
      expect.objectContaining({ name: "t", pass: false, diffAt: "slots.last" }),
    ]);
  });

  it.each([
    ["a message", `, event: {message: "x"}`],
    ["a message beside mocks", `, event: {message: "x"}, mocks: {}`],
  ])("so with %s, $el.message is the message written", async (_, given) => {
    expect(await testResultsOf(elTest(given, `"x"`))).toEqual([
      expect.objectContaining({ name: "t", pass: true }),
    ]);
  });
});

describe("an el value carrying a field its reducer's type does not declare", () => {
  it.each([
    ["inside a Some, for a missing .get", `{el: ["boom"].fold({}, Some({message: $2}))}`, "_tag"],
    ["misspelt", `{el: ["boom"].fold({}, {mesage: $2})}`, "mesage"],
  ])("throws in the test's body when the field is %s", async (_, event, field) => {
    const src = reducerTest("onPanic", event);
    expect(pointedErrorsOf(src)).toEqual([]);
    const tests = await loadTests(src);
    expect(() => runTest(tests, "t")).toThrow(
      `given.event hands reducer "onPanic" the field "${field}", which PanicInfo does not declare`,
    );
  });
});

describe("an invariant that runs reducers of both kinds on a written pattern", () => {
  it("hands the app.error reducer a PanicInfo, which has no pattern", async () => {
    const src = `${PROGRAM}slot info : Option(PanicInfo) = None
reducer keepInfo on=app.error do= info := Some($event)
test t =
    property-test
        for-all   = {m: Text}
        given     = {slots: {last: ""}, event: {message: m, pattern: "/items/:id"}}
        invariant = run-reducer(keepInfo).slots.info == Some({message: m, location: "", episode-id: None, cause: None, category: "unknown"}) && run-reducer(onItemErr).slots.at == "/items/:id"
`;
    expect(pointedErrorsOf(src)).toEqual([]);
    expect(await testResultsOf(src)).toEqual([expect.objectContaining({ name: "t", pass: true })]);
  });
});
