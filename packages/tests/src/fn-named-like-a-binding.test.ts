import { testFile } from "@kumikijs/cli";
import { runScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { freshRoot } from "./helpers/dom.ts";
import { loadSource, writeSource } from "./helpers/load.ts";
import { failureDetail } from "./helpers/scenario.ts";
import { withApp } from "./helpers/source.ts";

const DEFS = `slot names : List(Text) = ["a", "b"]
fn tag(x: Text) -> Text = "[" + x + "]"
`;

describe("a call names a fn where a binding shares the fn's name", () => {
  it.each([
    [
      // The tile's body is emitted inside the loop, where the loop's local is in scope.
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
      "in a match arm's value, past a tuple pattern",
      'tile App = text(match ("p", 1) with | (tag, _) -> tag(tag))',
      ["[p]"],
    ],
    ["in a let's body", 'tile App = text(let tag = "l" in tag(tag))', ["[l]"]],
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

  it.each([
    ["past a `let`", 'let tag = "new"\n        made := tag(tag)', "[new]"],
    ["in a `for`", "for tag in names made := made + tag(tag)", "-[a][b]"],
    [
      "in a `match` arm",
      'match Some("m") with | Some(tag) -> made := tag(tag) | None -> made := "none"',
      "[m]",
    ],
  ])("in a reducer, %s", async (_place, body, made) => {
    const shape = await loadSource(
      withApp(`${DEFS}slot made : Text = "-"
tile Make = button(text="make") {id: "make"}
reducer make
    on=ui.click(Make)
    do= ${body}
tile App = column(Make, text(made))`),
    );
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ do: { click: "#make" }, expect: { noErrors: true, state: { made } } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
  });

  it("in a reducer whose trigger binds it", async () => {
    const shape = await loadSource(`${DEFS}slot made : Text = "-"
effect store cap=storage.write in=Text out=Result(Unit, Text) map-request={key: "k", value: $1}
tile Save = button(text="save") {id: "save"}
reducer save  on=ui.click(Save) do= emit store("s")
reducer saved on=store.ok(_, tag) do= made := tag(tag)
tile App = column(Save, text(made))
app A
    caps   = [storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []`);
    const report = await runScenario(shape, freshRoot(), {
      steps: [{ do: { click: "#save" }, expect: { noErrors: true, state: { made: "[s]" } } }],
    });
    expect(report.ok, failureDetail(report)).toBe(true);
  });

  it("in an invariant whose for-all binds it", async () => {
    const file = writeSource(
      "fn-named-like-a-for-all.kumiki",
      withApp(`${DEFS}tile App = text("app")
test brackets =
    property-test
        for-all   = {tag: Text}
        given     = {slots: {names: []}}
        invariant = tag(tag) == "[" + tag + "]"
        count     = 3`),
    );
    expect(await testFile(file)).toMatchObject([{ name: "brackets", pass: true }]);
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
