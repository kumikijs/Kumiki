import { runScenarioSource } from "@kumikijs/cli";
import { expect, it } from "vitest";

const source = (field: string): string => `
slot bio : Text where len-lt(5) = ""
tile App = column(${field}, error(field=bio))
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

it.each([
  "editable",
  "textarea",
])("a scenario's `blur` step leaves the %s it filled, whose reason then shows", async (tile) => {
  const report = await runScenarioSource(
    source(`${tile}(bind=bio, id="bio", aria-label="Bio") {auto-focus: true}`),
    {
      steps: [
        { do: { focus: "#bio" } },
        { do: { fill: "#bio", value: "too long" } },
        { do: { blur: "#bio" }, expect: { domIncludes: ["Must be less than 5 characters"] } },
      ],
    },
  );

  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
});
