import { describe, expect, it } from "vitest";
import { locatedSummariesOf, summariesOf } from "./helpers/diagnostics.ts";
import { mockAritySummary, mockPlaces } from "./helpers/mocks.ts";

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

const { inReducerTest, inEpisodeTest } = mockPlaces({
  program,
  effect: "save",
  reducer: "go",
  target: "GoBtn",
  slots: `{status: ""}`,
  expectSlots: `{status: "saved"}`,
});

const arityMessage = (form: string, wants: number, got: number): string =>
  mockAritySummary("save", form, wants, got);

describe("a reducer-test's mock outcome takes exactly its arguments", () => {
  it.each([
    ["ok()", arityMessage("ok", 1, 0)],
    [`ok((), "x")`, arityMessage("ok", 1, 2)],
    ["err()", arityMessage("err", 1, 0)],
    [`err("a", "b")`, arityMessage("err", 1, 2)],
    ["delay()", arityMessage("delay", 2, 0)],
    ["delay(10)", arityMessage("delay", 2, 1)],
    ["delay(10, ok(()), 7)", arityMessage("delay", 2, 3)],
    ["delay(10, ok())", arityMessage("ok", 1, 0)],
    [`delay(10, err("a", "b"))`, arityMessage("err", 1, 2)],
  ])("%s is E0213", (mock, message) => {
    expect(summariesOf(inReducerTest(mock))).toEqual([message]);
  });

  it.each([
    "ok(())",
    `err("no")`,
    "delay(10, ok(()))",
    `delay(10, err("no"))`,
  ])("%s passes check", (mock) => {
    expect(summariesOf(inReducerTest(mock))).toEqual([]);
  });

  it.each([
    [`delay(10, ok((), "x"))`, `E0213 16:104 Mock "ok" for "save" expects 1 argument(s) but got 2`],
    ["delay(10, ok(()), 7)", `E0213 16:94 Mock "delay" for "save" expects 2 argument(s) but got 3`],
  ])("reports the count of %s at the call it is wrong for", (mock, located) => {
    expect(locatedSummariesOf(inReducerTest(mock))).toEqual([located]);
  });

  it.each([
    [`ok((), doubel(1))`, arityMessage("ok", 1, 2)],
    ["delay(10, ok(()), doubel(1))", arityMessage("delay", 2, 3)],
    ["delay(10, doubel(1), 7)", arityMessage("delay", 2, 3)],
    ["delay(10, ok(doubel(1)), 7)", arityMessage("delay", 2, 3)],
    ["delay(10, ok(()), err(doubel(1)))", arityMessage("delay", 2, 3)],
  ])("still resolves the names in every argument of %s", (mock, message) => {
    expect(summariesOf(inReducerTest(mock))).toEqual([
      'E0116 Call to undefined function "doubel"',
      message,
    ]);
  });

  it("resolves the names in a delay's milliseconds", () => {
    expect(summariesOf(inReducerTest("delay(doubel(1), ok(()))"))).toEqual([
      'E0116 Call to undefined function "doubel"',
    ]);
  });

  it("reads an outcome past a delay's count as an outcome, not as a call", () => {
    expect(summariesOf(inReducerTest(`delay(10, ok(()), err("x"))`))).toEqual([
      arityMessage("delay", 2, 3),
    ]);
  });

  it("checks the payload against the effect's outcome only when the count is right", () => {
    expect(summariesOf(inReducerTest("err(5)"))).toEqual(["E0201 Expected Text but got Int"]);
    expect(summariesOf(inReducerTest("err(5, 6)"))).toEqual([arityMessage("err", 1, 2)]);
  });

  it("reports a delay of the wrong count once when its second argument isn't an outcome", () => {
    expect(summariesOf(inReducerTest("delay(10, 7, 8)"))).toEqual([arityMessage("delay", 2, 3)]);
  });
});

describe("an episode-test's mock outcome takes exactly one payload", () => {
  it.each([
    ["ok()", arityMessage("ok", 1, 0)],
    ["ok((), 5)", arityMessage("ok", 1, 2)],
    ["err()", arityMessage("err", 1, 0)],
  ])("%s is E0213", (mock, message) => {
    expect(summariesOf(inEpisodeTest(mock))).toEqual([message]);
  });

  it.each(["ok(())", `err("no")`, "from-log", "ignore"])("%s passes check", (mock) => {
    expect(summariesOf(inEpisodeTest(mock))).toEqual([]);
  });

  it("reports a delay as a form it has no place for, not as a count", () => {
    expect(summariesOf(inEpisodeTest("delay(10)"))).toEqual([
      'E0712 Mock for "save" must be `from-log`, `ignore`, `ok(...)`, or `err(...)`',
    ]);
  });
});
