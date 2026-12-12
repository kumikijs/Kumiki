import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { feature } from "@kumikijs/examples";
import { expect, test } from "@playwright/test";

// `hi` holds Bytes.from-text("hi"), whose base64 is "aGk=".
const SOURCE = readFileSync(feature("246-bytes-show-base64"), "utf8");

for (const [form, want] of [
  ["its base64 text", "aGk="],
  ["the bytes at its indexes", { 0: 104, 1: 105 }],
] as const) {
  test(`a state line matches a Bytes slot by ${form}`, async ({ page }) => {
    const report = await runOnPage(page, SOURCE, { steps: [{ expect: { state: { hi: want } } }] });
    expect(report.steps[0]?.failures).toEqual([]);
  });
}

test("a state line writes a Bytes slot as its base64 text", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, { steps: [{ expect: { state: { hi: "qA==" } } }] });
  expect(report.steps[0]?.failures).toEqual(['state hi: expected "qA==", got "aGk="']);
});
