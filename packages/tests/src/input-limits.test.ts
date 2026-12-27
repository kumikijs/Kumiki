import { describe, expect, it } from "vitest";
import { button, find, mountSource, served } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { withApp } from "./helpers/source.ts";

const LIMITS = ["min", "max", "step", "pattern"] as const;

const limitsOf = (root: ParentNode): Partial<Record<(typeof LIMITS)[number], string>> => {
  const input = find(root, "input");
  return Object.fromEntries(
    LIMITS.flatMap((name) => {
      const value = input.getAttribute(name);
      return value === null ? [] : [[name, value]];
    }),
  );
};

const page = (input: string): string =>
  withApp(`slot first : Time = Time.parse("2026-01-02T03:04").get-or(now)
slot price : Float = 5.0
slot count : Int = 5
slot day   : Time = now
reducer later on=ui.click(Later) do= first := Time.parse("2027-01-02T03:04").get-or(now)
tile Later = button(text="later")
tile App = column(Later, ${input})`);

describe("the limits an input renders", () => {
  it.each([
    ["a Time on a date field", `input(bind=day, type="date", min=first)`, { min: "2026-01-02" }],
    [
      "a Time on a datetime-local field, written as a prop",
      `input(value="", type="datetime-local") {max: first}`,
      { max: "2026-01-02T03:04" },
    ],
    [
      "a Time an if gives a date field",
      `input(bind=day, type="date", max=if count > 1 then first else now)`,
      { max: "2026-01-02" },
    ],
    ["a text", `input(value="", type="date", min="2026-01-01")`, { min: "2026-01-01" }],
    [
      "a field bound to a Float, which takes one between the steps of 1",
      `input(bind=price, type="number", min=0.01)`,
      { min: "0.01", step: "any" },
    ],
    [
      "a field bound to a Float that gives its step",
      `input(bind=price, type="number", min=0, step=0.25)`,
      { min: "0", step: "0.25" },
    ],
    ["a field bound to an Int", `input(bind=count, type="number", max=9)`, { max: "9" }],
    ["an empty one", `input(value="", min="", step="", pattern="")`, {}],
  ])("are those of %s", async (_, input, expected) => {
    const src = page(input);
    expect(limitsOf((await mountSource(src)).root)).toEqual(expected);
    expect(limitsOf(await served(await loadSource(src)))).toEqual(expected);
  });

  it("follow the slot a Time is read from", async () => {
    const { root } = await mountSource(page(`input(value="", type="date", min=first)`));
    button(root, "later").click();
    expect(limitsOf(root)).toEqual({ min: "2027-01-02" });
  });
});
