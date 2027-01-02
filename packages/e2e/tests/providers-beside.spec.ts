// The module graph and the reloads of a page that runs the providers beside its program.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BuildOptions, buildFile } from "@kumikijs/cli";
import { expect, type Page, test } from "@playwright/test";
import { devProgram } from "./helpers/dev.ts";

const APP = `slot said : Text = "nothing"
effect pay cap=payments.charge in=Int out=Result(Text, {message: Text})
reducer go on=ui.click(Pay) do= emit pay(500)
reducer ok on=pay.ok($r, _) do= said := $r
reducer no on=pay.err($e, _) do= said := $e.message
tile Pay = button(text="Pay")
tile Home = page(text(said), Pay)
app A caps=[payments.charge] routes={"/" -> Home} init=[]
`;
const FILE = "kumiki.providers.ts";
const CAPS = { "kumiki.caps.json": '{"capabilities": ["payments.charge"]}' };
const answering = (verb: string) =>
  `const verb: string = "${verb}";
export default { "payments.charge": (yen: number) => ({ kind: "ok", value: verb + " " + yen }) };
`;

/** Pays until the page says `text`: a save of the providers loads the page again. */
const says = (page: Page, text: string) =>
  expect(async () => {
    await page.getByRole("button", { name: "Pay" }).click({ timeout: 1000 });
    await expect(page.getByText(text)).toBeVisible({ timeout: 1000 });
  }).toPass();

test("the dev page follows the providers as they are saved, removed and written again", async ({
  page,
}) => {
  const dev = await devProgram(APP, { beside: { ...CAPS, [FILE]: answering("paid") } });
  try {
    await page.goto(dev.url);
    await says(page, "paid 500");

    dev.saveBeside(FILE, answering("billed"));
    await says(page, "billed 500");

    dev.saveBeside(FILE, null);
    await says(page, "Capability payments.charge has no provider");

    dev.saveBeside(FILE, answering("charged"));
    await says(page, "charged 500");

    dev.saveBeside(FILE, "export const a = 1;");
    await expect(page.getByText(`${FILE} has no default export`)).toBeVisible();
  } finally {
    await dev.close();
  }
});

for (const [flags, options] of [
  ["without an option", {}],
  ["with --minify", { minify: true }],
  ["with --bundle", { bundle: true }],
] satisfies Array<[string, BuildOptions]>) {
  test(`a page built ${flags} runs the providers`, async ({ page }) => {
    const dir = mkdtempSync(join(tmpdir(), "kumiki-e2e-providers-"));
    try {
      const source = join(dir, "app.kumiki");
      writeFileSync(source, APP);
      writeFileSync(join(dir, FILE), answering("paid"));
      const report = await buildFile(source, join(dir, "out"), options, ["payments.charge"]);
      expect(report).toMatchObject({ kind: "ok", warnings: [] });
      await page.route("http://host.test/**", (route) => {
        const { pathname } = new URL(route.request().url());
        return route.fulfill({
          contentType: pathname === "/" ? "text/html" : "text/javascript",
          body: readFileSync(join(dir, "out", pathname === "/" ? "index.html" : pathname), "utf8"),
        });
      });
      await page.goto("http://host.test/");
      await says(page, "paid 500");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
