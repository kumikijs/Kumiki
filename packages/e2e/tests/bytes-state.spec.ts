import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, test } from "@playwright/test";

// `hi` holds Bytes.from-text("hi"), whose base64 is "aGk=".
const SOURCE = readFileSync(feature("23-bytes-show-base64"), "utf8");

for (const [form, want] of [
  ["its base64 text", "aGk="],
  ["the bytes at its indexes", { 0: 104, 1: 105 }],
] as const) {
  test(`a state line matches a Bytes slot by ${form}`, async ({ page }) => {
    const report = await runOnPage(page, SOURCE, { steps: [{ expect: { state: { hi: want } } }] });
    expect(report.steps[0]?.failures).toEqual([]);
  });
}

test("a state line reads the route, and a slot that holds a part of it", async ({ page }) => {
  const source = `slot kept : Map(Text, Text) = {}
reducer keep on=route.enter("/items/:id") do= kept := route.query
tile Home = page(text("home"))
tile Item = page(text("item"))
app A
    caps   = []
    routes = {"/" -> Home, "/items/:id" -> Item}
    init   = []
`;
  const report = await runOnPage(page, source, {
    steps: [
      { do: { navigate: "/items/1?tab=a" } },
      { expect: { state: { kept: { tab: "a" }, "route.query": { tab: "a" } } } },
    ],
  });
  expect(report.steps.flatMap((s) => [...s.failures, ...s.errors])).toEqual([]);
});

test("a state line writes a Bytes slot as its base64 text", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, { steps: [{ expect: { state: { hi: "qA==" } } }] });
  expect(report.steps[0]?.failures).toEqual(['state hi: expected "qA==", got "aGk="']);
});
