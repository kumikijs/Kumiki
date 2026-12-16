import { describe, expect, it } from "vitest";
import { locatedSummariesOf, summariesOf } from "./helpers/diagnostics.ts";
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
    ["a `Some`", `Some("x")`, `variant "Some"`],
  ])("reports %s (E0201)", (_what, value, got) => {
    expect(summariesOf(expectingPanic(value))).toEqual([`E0201 Expected Text but got ${got}`]);
  });

  it("reports an Option slot read (E0201)", () => {
    const source = expectingPanic("maybe").replace(
      'slot label : Text = ""',
      'slot label : Text = ""\nslot maybe : Option(Text) = None',
    );
    expect(summariesOf(source)).toEqual(["E0201 Expected Text but got Option(Text)"]);
  });

  it("reports it at the value", () => {
    expect(locatedSummariesOf(expectingPanic("5"))).toEqual([
      "E0201 19:26 Expected Text but got Int",
    ]);
  });

  it("reports an `if` whose `else` arm is another type at that arm", () => {
    expect(locatedSummariesOf(expectingPanic(`if count > 0 then "a" else 5`))).toEqual([
      "E0201 19:53 Expected Text but got Int",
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

  it("reports a type error inside the value once, and nothing more for the value", () => {
    expect(summariesOf(expectingPanic(`if 5 then "a" else "b"`))).toEqual([
      'E0201 Condition of "if" must be Bool but got Int',
    ]);
  });
});
