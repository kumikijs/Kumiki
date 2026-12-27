import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const page = (input: string): string =>
  withApp(`type Day = Time
slot first : Day = now
slot asked : Text = "date"
tile App = ${input}`);

describe("a Time an input is limited by", () => {
  it.each([
    [`input(value="", type="date", min=first, max=now)`],
    [`input(value="", type="datetime-local") {max: first}`],
    [`input(value="", type=asked, min=first)`],
    [`input(value="", type="time", min="09:00")`],
  ])("is accepted: %s", (input) => {
    expect(pointedErrorsOf(page(input))).toEqual([]);
  });

  it.each([
    [`input(value="", type="month", min=first)`, "min", "first)"],
    [`input(value="", type="number", max=now)`, "max", "now)"],
    [`input(value="") {max: first}`, "max", "first}"],
  ])("is refused on a field that holds no date: %s", (input, prop, text) => {
    expect(pointedErrorsOf(page(input))).toEqual([
      {
        code: "E0201",
        message: `input(${prop}=…) is a Time, which limits a field with type="date" / type="datetime-local" (see docs/spec/forms.md)`,
        text,
      },
    ]);
  });
});
