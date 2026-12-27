import { describe, expect, it } from "vitest";
import { BUILTIN_EFFECTS } from "../src/capabilities.ts";
import { summariesOf } from "./helpers/diagnostics.ts";
import { type MockPlaces, mockPlaces } from "./helpers/mocks.ts";

const program = (test: string) => `slot told : Text = ""
effect save cap=storage.write in=Text out=Unit map-request={key: "k", value: $1}
reducer go on=ui.click(GoBtn) do= emit log({level: "info", message: "x", data: {}})
tile GoBtn = button(text="Go") {id: "go"}
app MockStandard
    caps   = [storage.write, log.write]
    routes = {"/" -> GoBtn, "/404" -> GoBtn}
    init   = []

test t =
${test}
`;

const mocking = (effect: string): MockPlaces =>
  mockPlaces({
    program,
    effect,
    reducer: "go",
    target: "GoBtn",
    slots: `{told: ""}`,
    expectSlots: `{told: ""}`,
  });

describe.each(["inReducerTest", "inEpisodeTest"] as const)("a mock %s", (place) => {
  const summaries = (effect: string, mock: string) => summariesOf(mocking(effect)[place](mock));

  it.each([...BUILTIN_EFFECTS.keys()])("may name the standard effect %s", (effect) => {
    expect(summaries(effect, "ok(())")).toEqual([]);
    expect(summaries(effect, `err({message: "refused"})`)).toEqual([]);
  });

  it("is held to what the standard effect answers, as to what a declared one does", () => {
    const refused = ["E0201 Expected Unit but got Text"];
    expect(summaries("log", `ok("done")`)).toEqual(refused);
    expect(summaries("save", `ok("done")`)).toEqual(refused);
    expect(summaries("log", `err("refused")`)).toEqual([
      "E0201 Expected {message: Text} but got Text",
    ]);
  });

  it("still reports a name that is no effect's", () => {
    expect(summaries("logg", "ok(())")).toEqual(['E0104 Mock targets undefined effect "logg"']);
  });
});
