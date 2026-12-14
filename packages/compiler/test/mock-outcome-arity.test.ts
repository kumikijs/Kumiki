import { describe, expect, it } from "vitest";
import { locatedSummariesOf, summariesOf } from "./helpers/diagnostics.ts";

const program = (test: string) => `slot status : Text = ""
effect save cap=storage.write in=Text out=Result(Unit, Text)
    map-request={key: "k", value: $1}
reducer go     on=ui.click(GoBtn) do= emit save("x")
reducer saved  on=save.ok(_, _)    do= status := "saved"
reducer failed on=save.err($e, _)  do= status := $e
tile GoBtn = button(text="Go") {id: "go"}
tile App = column(GoBtn, text(status))
app MockArity
    caps   = [storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []

test t =
${test}
`;

const reducerTest = (mock: string) =>
  program(`    reducer-test go
        given  = {slots: {status: ""}, event: {type: ui.click, target: GoBtn}, mocks: {save: ${mock}}}
        expect = {slots: {status: "saved"}, effects: []}`);

const episodeTest = (mock: string) =>
  program(`    episode-test
        load   = "x.jsonl"
        mocks  = {save: ${mock}}
        expect = {slots-equal: from-log}`);

const count = (form: string, wants: number, got: number) =>
  `E0213 Mock "${form}" for "save" expects ${wants} argument(s) but got ${got}`;

describe("a reducer-test's mock outcome takes exactly its arguments", () => {
  it.each([
    ["ok()", count("ok", 1, 0)],
    [`ok((), "x")`, count("ok", 1, 2)],
    ["err()", count("err", 1, 0)],
    [`err("a", "b")`, count("err", 1, 2)],
    ["delay()", count("delay", 2, 0)],
    ["delay(10)", count("delay", 2, 1)],
    ["delay(10, ok(()), 7)", count("delay", 2, 3)],
    ["delay(10, ok())", count("ok", 1, 0)],
    [`delay(10, err("a", "b"))`, count("err", 1, 2)],
  ])("%s is E0213", (mock, message) => {
    expect(summariesOf(reducerTest(mock))).toEqual([message]);
  });

  it.each([
    "ok(())",
    `err("no")`,
    "delay(10, ok(()))",
    `delay(10, err("no"))`,
  ])("%s passes check", (mock) => {
    expect(summariesOf(reducerTest(mock))).toEqual([]);
  });

  it.each([
    [`delay(10, ok((), "x"))`, `E0213 16:104 Mock "ok" for "save" expects 1 argument(s) but got 2`],
    ["delay(10, ok(()), 7)", `E0213 16:94 Mock "delay" for "save" expects 2 argument(s) but got 3`],
  ])("reports the count of %s at the call it is wrong for", (mock, located) => {
    expect(locatedSummariesOf(reducerTest(mock))).toEqual([located]);
  });

  it.each([
    [`ok((), doubel(1))`, count("ok", 1, 2)],
    ["delay(10, ok(()), doubel(1))", count("delay", 2, 3)],
    ["delay(10, doubel(1), 7)", count("delay", 2, 3)],
    ["delay(10, ok(doubel(1)), 7)", count("delay", 2, 3)],
    ["delay(10, ok(()), err(doubel(1)))", count("delay", 2, 3)],
  ])("still resolves the names in every argument of %s", (mock, message) => {
    expect(summariesOf(reducerTest(mock))).toEqual([
      'E0116 Call to undefined function "doubel"',
      message,
    ]);
  });

  it("resolves the names in a delay's milliseconds", () => {
    expect(summariesOf(reducerTest("delay(doubel(1), ok(()))"))).toEqual([
      'E0116 Call to undefined function "doubel"',
    ]);
  });

  it("reads an outcome past a delay's count as an outcome, not as a call", () => {
    expect(summariesOf(reducerTest(`delay(10, ok(()), err("x"))`))).toEqual([count("delay", 2, 3)]);
  });

  it("checks the payload against the effect's outcome only when the count is right", () => {
    expect(summariesOf(reducerTest("err(5)"))).toEqual(["E0201 Expected Text but got Int"]);
    expect(summariesOf(reducerTest("err(5, 6)"))).toEqual([count("err", 1, 2)]);
  });

  it("reports a delay of the wrong count once when its second argument isn't an outcome", () => {
    expect(summariesOf(reducerTest("delay(10, 7, 8)"))).toEqual([count("delay", 2, 3)]);
  });
});

describe("an episode-test's mock outcome takes exactly one payload", () => {
  it.each([
    ["ok()", count("ok", 1, 0)],
    ["ok((), 5)", count("ok", 1, 2)],
    ["err()", count("err", 1, 0)],
  ])("%s is E0213", (mock, message) => {
    expect(summariesOf(episodeTest(mock))).toEqual([message]);
  });

  it.each(["ok(())", `err("no")`, "from-log", "ignore"])("%s passes check", (mock) => {
    expect(summariesOf(episodeTest(mock))).toEqual([]);
  });

  it("reports a delay as a form it has no place for, not as a count", () => {
    expect(summariesOf(episodeTest("delay(10)"))).toEqual([
      'E0712 Mock for "save" must be `from-log`, `ignore`, `ok(...)`, or `err(...)`',
    ]);
  });
});
