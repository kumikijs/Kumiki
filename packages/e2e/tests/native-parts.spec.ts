// What the browser draws by itself, under a dark theme and a light one: on a page that its script
// has mounted, and on a served one before its script.

import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";
import { renderedBy } from "./helpers/server.ts";

const SOURCE = readFileSync(regression("native-parts-under-a-theme"), "utf8");

type Parts = { scheme: Record<string, string>; select: string[]; input: string[]; error: string };

const parts = (page: Page): Promise<Parts> =>
  page.evaluate(() => {
    const style = (at: string) => getComputedStyle(document.querySelector(at) as Element);
    const names = ["html", "body", "select", "#day", "#agree", "#level", "progress", "#glass"];
    const box = (at: string): string[] => {
      const { backgroundColor, color, fontFamily, padding, borderRadius } = style(at);
      return [backgroundColor, color, fontFamily, padding, borderRadius];
    };
    return {
      scheme: Object.fromEntries(names.map((at) => [at, style(at).colorScheme])),
      select: box("select"),
      input: box("#name"),
      error: style('[data-kumiki-tile="error"]').color,
    };
  });

/** That every part is drawn for a page of `scheme`, in the colors of its theme. */
function expectDrawnFor(scheme: "dark" | "light", drawn: Parts): void {
  expect(new Set(Object.values(drawn.scheme))).toEqual(new Set([scheme]));
  expect(drawn.select).toEqual(drawn.input);
  expect(drawn.error).toBe(scheme === "dark" ? "rgb(252, 165, 165)" : "rgb(185, 28, 28)");
}

test("the parts that the browser draws follow a switch of the theme", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [
      {
        do: { submit: "form" },
        expect: { actionErrorIncludes: ["held the submit back"], visible: ["Required"] },
      },
    ],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  const skeleton = () =>
    page.locator("#loading").evaluate((el) => getComputedStyle(el).backgroundColor);
  const onDark = await skeleton();
  expectDrawnFor("dark", await parts(page));
  for (const scheme of ["light", "dark"] as const) {
    await page.locator("#flip").click();
    await expect.poll(async () => (await parts(page)).scheme.html).toBe(scheme);
    expectDrawnFor(scheme, await parts(page));
  }
  expect(await skeleton()).toBe(onDark);
});

test("a served page has them before its script runs", async ({ page }) => {
  await page.setContent(
    `<!doctype html><body><div id="root">${await renderedBy(SOURCE)}</div></body>`,
  );
  const { scheme, select, input } = await parts(page);
  expect(new Set(Object.values(scheme))).toEqual(new Set(["dark"]));
  expect(select).toEqual(input);
});

test("a theme says itself which it is, where its colors do not tell", async ({ page }) => {
  const night = SOURCE.replace(/bg: "#0f172a"/, 'bg: "oklch(0.2 0.04 265)"');
  const schemeOf = async (source: string): Promise<string | undefined> => {
    await runOnPage(page, source, { steps: [{ expect: { noErrors: true } }] });
    return (await parts(page)).scheme.html;
  };
  expect(await schemeOf(night)).toBe("normal");
  expect(
    await schemeOf(night.replace("theme Night = {", 'theme Night = {color-scheme: "dark", ')),
  ).toBe("dark");
});
