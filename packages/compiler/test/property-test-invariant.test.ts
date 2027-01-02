import { describe, expect, it } from "vitest";
import { locatedSummariesOf } from "./helpers/diagnostics.ts";

const property = (invariant: string): string => `slot count : Int = 0
reducer inc on=ui.click(IncBtn) do= count := count + 1
tile IncBtn = button(text="+1")
app A caps=[] routes={"/" -> IncBtn} init=[]
test holds = property-test for-all={n: Int} given={slots: {count: n}} invariant=${invariant}
`;

describe("the invariant of a property-test", () => {
  it.each([
    ["an Int", "5", "Int"],
    ["a slot a step leaves", "run-reducer(inc).slots.count", "Int"],
    ["a Text", '"count"', "Text"],
  ])("is a Bool, so %s is E0201", (_, invariant, type) => {
    expect(locatedSummariesOf(property(invariant))).toEqual([
      `E0201 5:81 Expected Bool but got ${type}`,
    ]);
  });

  it.each(["run-reducer(inc).slots.count == n + 1", "true", "if n > 0 then count > 0 else true"])(
    "takes the Bool %s",
    (invariant) => {
      expect(locatedSummariesOf(property(invariant))).toEqual([]);
    },
  );
});
