import { expect, it } from "vitest";
import { reactFailures, runReactScenario } from "./react-scenario.mjs";

/** An app that is `html` and nothing else, as the bundle of it would be. */
const page = (html) => `document.getElementById("root").innerHTML = ${JSON.stringify(html)};`;

it.each([
  ["an app that throws as it loads", 'throw new Error("no store");', { steps: [] }, /no store/],
  ["an element that is not there", page(""), { steps: [{ do: { click: "#a" } }] }, /#a/],
  [
    "choosing in what is no select",
    page('<div id="a"></div>'),
    { steps: [{ do: { choose: "#a", value: "x" } }] },
    /#a is no select/,
  ],
  [
    "filling what takes no text",
    page('<div id="a"></div>'),
    { steps: [{ do: { fill: "#a", value: "x" } }] },
    /#a is no input/,
  ],
  [
    "submitting outside a form",
    page('<input id="a">'),
    { steps: [{ do: { submit: "#a" } }] },
    /#a is in no form/,
  ],
  [
    "a text that never shows",
    page("<p>Loading</p>"),
    { steps: [{ expect: { domIncludes: "Ready" }, label: "loads" }] },
    /step 0 \(loads\).*Ready/,
  ],
])("counts %s as the app's failure", async (_, code, scenario, why) => {
  const failed = await reactFailures({ code }, [{ name: "criterion", scenario }]);
  expect(failed.criterion[0]).toMatch(why);
});

it("waits for what shows a moment later", async () => {
  const code = `setTimeout(() => { ${page("<button>Save</button>")} }, 120);`;
  const scenario = { steps: [{ do: { clickText: "Save" }, expect: { domIncludes: "Save" } }] };
  expect(await runReactScenario(code, scenario)).toBeNull();
});

it("refuses an action it does not know, which no app can be blamed for", async () => {
  const scenario = { steps: [{ do: { press: "Enter" } }] };
  await expect(runReactScenario(page(""), scenario)).rejects.toThrow("cannot press");
});
