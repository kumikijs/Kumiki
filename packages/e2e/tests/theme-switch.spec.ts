import { readFileSync } from "node:fs";
import { runOnPage } from "@kumikijs/e2e";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const SOURCE = readFileSync(regression("a-theme-switch-in-place"), "utf8");

/** What a user has of the page that no slot holds. */
const held = (page: Page) =>
  page.evaluate(() => {
    const at = <T extends Element>(id: string) => document.getElementById(id) as unknown as T;
    const search = at<HTMLInputElement>("search");
    const [turning] = at("turning").getAnimations();
    return {
      active: document.activeElement?.id,
      typed: [search.value, search.selectionStart, search.selectionEnd],
      refused: at<HTMLInputElement>("contact").value,
      scrolled: at("log").scrollTop,
      animation: [turning?.id, turning?.playState],
      hosted: at("hosted").parentElement?.id,
    };
  });

const look = (page: Page) =>
  page.evaluate(() => {
    const style = getComputedStyle(document.getElementById("turning") as HTMLElement);
    const icon = document.querySelector("#sky path")?.getAttribute("d");
    const message = document.querySelector('[data-kumiki-tile="error"]')?.textContent;
    return { background: style.backgroundColor, padding: style.paddingTop, icon, message };
  });

test("a theme switch changes the look of the elements and nothing they hold", async ({ page }) => {
  const report = await runOnPage(page, SOURCE, {
    steps: [
      { do: { fill: "#contact", value: "ada@examplecom" }, expect: { noErrors: true } },
      { do: { blur: "#contact" }, expect: { visible: ["Write an address like ada@example.com"] } },
    ],
  });
  expect(report.ok, JSON.stringify(report.steps)).toBe(true);
  await page.locator("#search").fill("sunrise");
  await page.evaluate(() => {
    (document.getElementById("search") as HTMLInputElement).setSelectionRange(1, 4);
    (document.getElementById("log") as HTMLElement).scrollTop = 90;
    for (const animation of document.getElementById("turning")?.getAnimations() ?? [])
      animation.id = "since the page was shown";
    // What a script beside the app, such as an extension, has put in an element of it.
    const hosted = Object.assign(document.createElement("i"), { id: "hosted" });
    document.getElementById("turning")?.append(hosted);
  });
  const before = await held(page);
  expect(before.animation).toEqual(["since the page was shown", "running"]);
  const day = await look(page);

  // Clicked from a script, which leaves the focus where it is.
  await page.locator("#flip").evaluate((el: HTMLElement) => el.click());
  await expect.poll(async () => (await look(page)).message).toBe("That is no address");
  const night = await look(page);
  expect(night.background).toBe("rgb(31, 41, 55)");
  expect(night.padding).toBe("24px");
  expect(night.icon).not.toBe(day.icon);
  expect(await held(page)).toEqual(before);

  await page.locator("#flip").evaluate((el: HTMLElement) => el.click());
  await expect.poll(() => look(page)).toEqual(day);
  expect(await held(page)).toEqual(before);
});
