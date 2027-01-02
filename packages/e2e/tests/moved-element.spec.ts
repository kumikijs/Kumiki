import { readFileSync } from "node:fs";
import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { regression } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

const source = readFileSync(regression("element-keeps-its-state-when-moved"), "utf8");

/** Serves a page with one `my-note` in `#first`, and answers what its app logs from here on. */
async function open(page: Page): Promise<string[]> {
  const built = compile(source, {
    runtimeSpecifier: "",
    bundle: true,
    exportApp: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (built.kind !== "ok") throw new Error(JSON.stringify(built.errors));
  const js = built.js.replaceAll(/<\/script/gi, "<\\/script");
  const logged: string[] = [];
  page.on("console", async (message) => {
    const [, entry] = await Promise.all(message.args().map((arg) => arg.jsonValue()));
    if (entry?.message) logged.push(entry.message);
  });
  await page.route("http://kumiki.local/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><div id="first"><my-note></my-note></div><div id="second"></div>
<script type="module">${js}
defineKumikiElement("my-note", createApp);</script>`,
    }),
  );
  await page.goto("http://kumiki.local/");
  await expect.poll(() => logged).toEqual(["started"]);
  return logged;
}

/** Leaves the note with a count, a draft in a field that has the focus, and a request under way. */
async function useNote(page: Page): Promise<() => void> {
  const asked = page.waitForRequest("http://kumiki.local/note");
  let answer = (): void => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("http://kumiki.local/note", async (route) => {
    await answered;
    // Refused once the page has given the request up.
    await route.fulfill({ json: { name: "a note" } }).catch(() => {});
  });
  await page.locator("#bump").dblclick();
  await page.locator("#ask").click();
  await page.locator("#draft").pressSequentially("hello");
  await asked;
  return answer;
}

async function expectInUse(page: Page, answer: () => void): Promise<void> {
  await expect(page.locator("#second #count")).toHaveText("count 2");
  await expect(page.locator("#draft")).toHaveValue("hello");
  answer();
  await expect(page.locator("#found")).toHaveText("a note");
  await page.locator("#bump").click();
  await expect(page.locator("#count")).toHaveText("count 3");
}

test("an element put elsewhere in one task goes on where it was", async ({ page }) => {
  const logged = await open(page);
  const answer = await useNote(page);
  await page.evaluate(async () => {
    const note = document.querySelector("my-note");
    note?.remove();
    await Promise.resolve();
    if (note) document.querySelector("#second")?.append(note);
  });
  await expectInUse(page, answer);
  expect(logged).toEqual(["started"]);
});

test("moveBefore keeps the focus as well", async ({ page }) => {
  const logged = await open(page);
  const answer = await useNote(page);
  await page.evaluate(() => {
    const [to, note] = [document.querySelector("#second"), document.querySelector("my-note")];
    (to as unknown as { moveBefore(node: Element | null, child: null): void }).moveBefore(
      note,
      null,
    );
  });
  await expect(page.locator("#draft")).toBeFocused();
  await expectInUse(page, answer);
  expect(logged).toEqual(["started"]);
});

test("an element that stays out stops once, and starts over when it is put back", async ({
  page,
}) => {
  const logged = await open(page);
  await useNote(page);
  const note = await page.locator("my-note").elementHandle();
  await note?.evaluate((el) => el.remove());
  await expect.poll(() => logged).toEqual(["started", "stopped"]);
  await note?.evaluate((el) => document.querySelector("#second")?.append(el));
  await expect(page.locator("#second #count")).toHaveText("count 0");
  await expect.poll(() => logged).toEqual(["started", "stopped", "started"]);
});
