import { runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { freshRoot } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";
import { withApp } from "./helpers/source.ts";

// The first `.get` unwraps the variant; the second names the payload's own field `get`, as it
// does through an Option or a Result.
describe("a write through .get on a union whose payload has a field named get", () => {
  it.each([
    ["Ok({get: Int}) | Err(Text)", "Ok({get: 1})", { _tag: "Ok", _0: { get: 5 } }],
    ["Some({get: Int}) | None", "Some({get: 1})", { _tag: "Some", _0: { get: 5 } }],
    ["Result({get: Int}, Text)", "Ok({get: 1})", { _tag: "Ok", _0: { get: 5 } }],
    ["Option({get: Int})", "Some({get: 1})", { _tag: "Some", _0: { get: 5 } }],
  ])("writes that field and keeps the tag: %s", async (type, held, after) => {
    const shape = await loadSource(
      withApp(`type Held = ${type}
slot v : Held = ${held}
reducer edit on=ui.click(Btn) do= v.get.get := 5
tile Btn = button(text="edit")
tile App = column(Btn)`),
    );
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ do: { dispatch: "edit" }, expect: { noErrors: true } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
    expect(shape.live?.v).toEqual(after);
  });
});
