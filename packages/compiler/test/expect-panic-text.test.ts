import { describe, expect, it } from "vitest";
import { codesOf, locatedSummariesOf, summariesOf } from "./helpers/diagnostics.ts";
import { GIVEN, reducerTest } from "./helpers/test-layer.ts";

const expectingPanic = (value: string): string => reducerTest(GIVEN, `{panic: ${value}}`);

describe("a reducer-test's `expect.panic` is a Text", () => {
  it.each([
    ["an Int literal", "5", "Int"],
    ["a Bool literal", "true", "Bool"],
    ["a Float literal", "1.5", "Float"],
    ["a List literal", `["boom"]`, "List(Text)"],
    ["an Int slot read", "count", "Int"],
    ["an Int expression", "count + 1", "Int"],
    ["a fn result of another type", "double(2)", "Int"],
    ["a `<slots.X>` of an Int slot", "<slots.count>", "Int"],
  ])("reports %s (E0201)", (_what, value, got) => {
    expect(summariesOf(expectingPanic(value))).toEqual([`E0201 Expected Text but got ${got}`]);
  });

  it("reports it at the value", () => {
    expect(locatedSummariesOf(expectingPanic("5"))).toEqual([
      "E0201 19:26 Expected Text but got Int",
    ]);
  });

  it.each([
    ["a Text literal", `"boom"`],
    ["a Text concatenation", `"bo" + "om"`],
    ["a Text slot read", "label"],
    ["a `.show`", "count.show"],
  ])("accepts %s", (_what, value) => {
    expect(summariesOf(expectingPanic(value))).toEqual([]);
  });

  it("reports a name it cannot resolve as that alone", () => {
    expect(codesOf(expectingPanic("doubel(1)"))).toEqual(["E0116"]);
  });

  it("reports a `<slots.X>` naming no slot as that alone", () => {
    expect(codesOf(expectingPanic("<slots.nope>"))).toEqual(["E0103"]);
  });
});
