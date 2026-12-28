import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { type BuildOptions, buildFile } from "@kumikijs/cli";
import { expect, type Page, test } from "@playwright/test";

const WIDGET = `
type Receipt = {id: Text}
slot count : Int = 0
slot paid : Text = "not paid"
effect charge cap=payments.charge in={count: Int} out=Result(Receipt, Text)
effect track cap=telemetry.track in={count: Int} out=Unit
reducer buy on=ui.click(Buy) do= emit charge({count: count}); emit track({count: count})
reducer charged on=charge.ok($receipt, _) do= paid := "paid by " + $receipt.id
tile Buy = button(text="Buy")
tile App = column(text("Items: " + count.show), text(paid), Buy)
app Widget caps=[payments.charge, telemetry.track] routes={"/" -> App} init=[]
`;

const HOST = `<!doctype html>
<title>A page of its own</title>
<h1>Shop</h1>
<my-widget data-count="3"></my-widget>
<script type="module">
  import { createApp, defineKumikiElement } from "./widget/app.js";

  defineKumikiElement("my-widget", createApp, {
    providers: {
      "payments.charge": async (input) => {
        const response = await fetch("/charges", { method: "POST", body: JSON.stringify(input) });
        return { kind: response.ok ? "ok" : "err", value: await response.json() };
      },
    },
    events: ["telemetry.track"],
    attributeSlots: { "data-count": { slot: "count", parse: Number } },
  });
</script>
<script>
  window.tracked = [];
  document.querySelector("my-widget")
    .addEventListener("telemetry.track", (e) => window.tracked.push(e.detail));
</script>`;

const TYPES: Record<string, string> = { ".js": "text/javascript", "": "text/html" };

/** Serves the host page, and beside it the widget as a build with `options` wrote it. */
async function serveHost(page: Page, options: BuildOptions): Promise<() => void> {
  const dir = mkdtempSync(join(tmpdir(), "kumiki-e2e-module-"));
  const source = join(dir, "widget.kumiki");
  writeFileSync(source, WIDGET);
  const caps = ["payments.charge", "telemetry.track"];
  const report = await buildFile(source, join(dir, "widget"), { ...options, module: true }, caps);
  expect(report).toMatchObject({ kind: "ok" });
  await page.route("http://host.test/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/charges") {
      return route.fulfill({ json: { id: `r-${route.request().postDataJSON().count}` } });
    }
    const body = pathname === "/" ? HOST : readFileSync(join(dir, pathname), "utf8");
    return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body });
  });
  return () => rmSync(dir, { recursive: true, force: true });
}

for (const [flags, options] of [
  ["--module", {}],
  ["--module --bundle", { bundle: true }],
] as const) {
  test(`a page with no build tool and no #root shows what ${flags} writes`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const remove = await serveHost(page, options);
    try {
      await page.goto("http://host.test/");
      const widget = page.locator("my-widget");
      await expect(widget).toContainText("Items: 3");
      await widget.getByRole("button", { name: "Buy" }).click();
      await expect(widget).toContainText("paid by r-3");
      expect(await page.evaluate("window.tracked")).toEqual([{ count: 3 }]);
      await expect(page.getByRole("heading", { name: "Shop" })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      remove();
    }
  });
}
