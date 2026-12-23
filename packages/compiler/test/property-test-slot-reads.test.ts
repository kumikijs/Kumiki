// What a slot read in a property-test is depends on when the generated trial resets the table, so
// the generated tests are run rather than read.

import { describe, expect, it } from "vitest";
import { testResultsOf } from "./helpers/module.ts";

const APP = `slot count : Int = 0
slot step  : Int = 1
slot seen  : Text = ""
reducer inc on=ui.click(IncBtn) do= count := count + step
reducer take on=ui.click(TakeBtn) do= seen := $event.label
tile IncBtn = button(text="+1")
tile TakeBtn = button(text="take")
tile App = column(IncBtn, TakeBtn, text(count.show), text(seen))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

const property = (name: string, slots: string, invariant: string, target = "IncBtn"): string => `
test ${name} =
    property-test
        for-all   = {n: Int where between(1, 50)}
        given     = {slots: ${slots}, event: {type: ui.click, target: ${target}, label: step.show}}
        invariant = ${invariant}
`;

/** Leaves `count` at 40 and `step` at 7 for the test after it. */
const LEAVES_SLOTS = `
test leaves-slots =
    reducer-test inc
        given  = {slots: {count: 40, step: 7}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: 47}, effects: []}
`;

describe("a slot read in a property-test", () => {
  it.each([
    ["before a step", "count + 1 == run-reducer(inc).slots.count"],
    ["after a step", "run-reducer(inc).slots.count == count + 1"],
    ["after a chain", "run-reducer(inc).run-reducer(inc).slots.count == count + 2"],
    [
      "between two steps",
      "run-reducer(inc).slots.count == count + 1 && run-reducer(inc).slots.count == count + 1",
    ],
    ["with no step", "count == n && step == 1"],
    ["of the route", 'route.path == "/"'],
  ])("is the trial's own table %s", async (_, invariant) => {
    const [, result] = await testResultsOf(
      APP + LEAVES_SLOTS + property("reads", "{count: n}", invariant),
    );
    expect(result).toEqual({ name: "reads", pass: true, cases: 100 });
  });

  it("is the declared value in `given.slots`, not what the test before left", async () => {
    const [, result] = await testResultsOf(
      APP +
        LEAVES_SLOTS +
        property("seeds", "{count: count + step + n}", "run-reducer(inc).slots.count == n + 2"),
    );
    expect(result).toEqual({ name: "seeds", pass: true, cases: 100 });
  });

  it("is the seeded value in `given.event`", async () => {
    const [, result] = await testResultsOf(
      APP +
        LEAVES_SLOTS +
        property("event", "{step: n}", "run-reducer(take).slots.seen == n.show", "TakeBtn"),
    );
    expect(result).toEqual({ name: "event", pass: true, cases: 100 });
  });
});
