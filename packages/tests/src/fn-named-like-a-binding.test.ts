import { runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { freshRoot } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";
import { withApp } from "./helpers/source.ts";

const DEFS = `slot names : List(Text) = ["a", "b"]
fn tag(x: Text) -> Text = "[" + x + "]"
`;

describe("a call names a fn where a binding shares the fn's name", () => {
  it.each([
    [
      "in a tile a loop over that name renders",
      'tile Show = text(tag("slot"))\ntile App = column(for tag in names Show)',
      ["[slot]"],
    ],
    ["in the loop itself", "tile App = column(for tag in names text(tag(tag)))", ["[a]", "[b]"]],
    [
      "in a match arm's tile",
      'tile App = column(match Some("m") with | Some(tag) -> text(tag(tag)) | None -> text("none"))',
      ["[m]"],
    ],
    [
      "in a match arm's value",
      'tile App = text(match Some("m") with | Some(tag) -> tag(tag) | None -> "none")',
      ["[m]"],
    ],
    [
      "in a fn whose parameter has it",
      'fn twice(tag: Text) -> Text = tag(tag(tag))\ntile App = text(twice("t"))',
      ["[[t]]"],
    ],
    [
      "in a fragment over the loop's elements",
      "tile App = column(for tag in names text(names.map(tag($1)).join(tag)))",
      ["[a]a[b]", "[a]b[b]"],
    ],
  ])("%s", async (_place, app, domIncludes) => {
    const shape = await loadSource(withApp(DEFS + app));
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ expect: { noErrors: true, domIncludes } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
  });

  it("in a reducer, past a `let`", async () => {
    const shape = await loadSource(
      withApp(`${DEFS}slot made : Text = "-"
tile Make = button(text="make") {id: "make"}
reducer make
    on=ui.click(Make)
    do= let tag = "new"
        made := tag(tag)
tile App = column(Make, text(made))`),
    );
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ do: { click: "#make" }, expect: { noErrors: true, state: { made: "[new]" } } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
  });

  it("reads the binding where the name has no parentheses", async () => {
    // Beside the call form, `names.map(tag)` maps each element to the loop's own value.
    const shape = await loadSource(
      withApp(`${DEFS}tile App = column(for tag in names text(names.map(tag).join("+") + ";"))`),
    );
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ expect: { noErrors: true, domIncludes: ["a+a;", "b+b;"], domExcludes: ["["] } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
  });
});
