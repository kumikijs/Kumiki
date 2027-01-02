// An app under the strictest Content-Security-Policy that the spec says it runs under.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { type BuildOptions, buildFile } from "@kumikijs/cli";
import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { type AppShape, renderToString } from "@kumikijs/runtime";
import { expect, type Page, test } from "@playwright/test";

const APP = `
theme Look = {
    colors: {bg: "#fdf6e3", fg: "#073642", surface: "#eee8d5", primary: "#268bd2", border: "#93a1a1"},
    fonts: {body: "Georgia, serif"}}
motion Rise = {keyframes: {from: {translate-y: 8}, to: {translate-y: 0}}, duration: "slow"}
slot sure : Text = "not asked"
reducer ask on=ui.click(Ask)
    do= emit confirm({title: "Sure?", onYes: answered, onNo: answered})
        emit toast({kind: "info", text: "asked"})
reducer answered on=confirm.answer do= sure := "answered"
tile Ask  = button(text="Ask", hover={bg: "primary"})
tile Home = page(
    heading("Under a policy"),
    card(text(sure), Ask, motion="Rise") {id: "card"},
    row(pad={base: "sm", md: "lg"}, text("a"), text("b", color="primary")),
    spinner(size="lg"),
    icon(name="check"),
    table(table-head(text("name")), table-row(text("one"))),
    overlay(box(text("under"), pad="lg"), text("over"), align="top-right"),
    box(text("menu"), popover(text("in it"), open=true, placement="bottom")))
app Strict
    caps   = [notification.show]
    routes = {"/" -> Home}
    init   = []
    theme  = Look
    meta   = {title: "Strict"}
`;

const POLICY =
  "default-src 'none'; script-src 'self'; base-uri 'self'; require-trusted-types-for 'script'; trusted-types 'none'";

const TYPES: Record<string, string> = { ".js": "text/javascript", ".html": "text/html" };

/** Serves what is in `dir`, and `pages` by their paths, each page with the header `policy`. */
async function serve(
  page: Page,
  dir: string,
  policy: string | undefined,
  pages: Record<string, string> = {},
): Promise<void> {
  await page.unrouteAll();
  await page.route("http://strict.test/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace(/\/$/, "/index.html");
    return route.fulfill({
      contentType: TYPES[extname(path)] ?? "text/plain",
      headers: policy === undefined ? {} : { "content-security-policy": policy },
      body: pages[path] ?? readFileSync(join(dir, path), "utf8"),
    });
  });
}

/** How every element of the page looks, in the document and in each open shadow root. */
const lookOf = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const all = (tree: Document | ShadowRoot): Element[] => {
      for (const animation of tree.getAnimations()) {
        animation.pause();
        animation.currentTime = 0;
      }
      return [...tree.querySelectorAll("*")].flatMap((el) =>
        el.shadowRoot ? [el, ...all(el.shadowRoot)] : [el],
      );
    };
    return all(document)
      .filter((el) => el.matches("html, body, body *") || el.getRootNode() !== document)
      .filter((el) => !el.matches("script, style, template"))
      .map((el) => {
        const style = getComputedStyle(el);
        const said = [...style].map((name) => `${name}: ${style.getPropertyValue(name)}`);
        return `${el.localName} { ${said.join("; ")} }`;
      });
  });

/** What the page looks like once it is drawn and once it is used, and what the browser refused. */
async function visit(page: Page): Promise<{ looks: string[][]; problems: string[] }> {
  const problems: string[] = [];
  page.removeAllListeners("console");
  page.removeAllListeners("pageerror");
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("http://strict.test/");
  const ask = page.getByRole("button", { name: "Ask" });
  await ask.waitFor();
  await page.mouse.move(0, 0);
  const looks = [await lookOf(page)];
  await ask.hover();
  looks.push(await lookOf(page));
  await ask.click();
  await page.getByRole("alertdialog").waitFor();
  looks.push(await lookOf(page));
  return { looks, problems };
}

async function inFolder(run: (dir: string, source: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "kumiki-e2e-policy-"));
  try {
    const source = join(dir, "app.kumiki");
    writeFileSync(source, APP);
    await run(dir, source);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const [flags, options] of [
  ["without an option", {}],
  ["with --bundle", { bundle: true }],
] satisfies Array<[string, BuildOptions]>) {
  test(`a page built ${flags} looks the same under the policy`, async ({ page }) => {
    await inFolder(async (dir, source) => {
      const out = join(dir, "out");
      expect(await buildFile(source, out, options)).toMatchObject({ kind: "ok", warnings: [] });
      await serve(page, out, undefined);
      const free = await visit(page);
      await serve(page, out, POLICY);
      const strict = await visit(page);
      expect(strict.problems).toEqual([]);
      expect(strict.looks).toEqual(free.looks);
      await expect(page.locator("body")).toHaveCSS("background-color", "rgb(253, 246, 227)");
    });
  });
}

for (const [where, script] of [
  [
    "a part of a page",
    'mount(createApp(), document.querySelector("my-app"), { router: "memory", adoptStyles: true });',
  ],
  ["an element with a shadow root", 'defineKumikiElement("my-app", createApp, { shadow: true });'],
] as const) {
  test(`an app in ${where} looks the same under the policy`, async ({ page }) => {
    await inFolder(async (dir, source) => {
      const built = await buildFile(source, join(dir, "app"), { module: true });
      expect(built).toMatchObject({ kind: "ok" });
      const pages = {
        "/index.html": `<!doctype html><title>Host</title><h1>Host</h1><my-app></my-app>
<script type="module" src="/host.js"></script>`,
        "/host.js": `import { createApp, defineKumikiElement, mount } from "./app/app.js";\n${script}`,
      };
      await serve(page, dir, undefined, pages);
      const free = await visit(page);
      await serve(page, dir, POLICY, pages);
      const strict = await visit(page);
      expect(strict.problems).toEqual([]);
      expect(strict.looks).toEqual(free.looks);
      await expect(page.locator("#card")).toHaveCSS("background-color", "rgb(238, 232, 213)");
    });
  });
}

test("a served page looks the same with a nonce for its style before a script runs", async ({
  page,
}) => {
  const built = compile(APP, {
    runtimeSpecifier: "",
    bundle: true,
    exportApp: true,
    readRuntimeBundle: nodeRuntimeBundleReader,
  });
  if (built.kind !== "ok") throw new Error(JSON.stringify(built.errors));
  const { createApp } = (await import(`data:text/javascript,${encodeURIComponent(built.js)}`)) as {
    createApp: () => AppShape;
  };
  const served = async (options: { nonce?: string }): Promise<Record<string, string>> => ({
    "/index.html": `<!doctype html><body><div id="root">${(await renderToString(createApp(), options)).html}</div>`,
  });
  const refused: string[] = [];
  page.on("console", (message) => refused.push(message.text()));
  await serve(page, "", undefined, await served({}));
  await page.goto("http://strict.test/");
  const free = await lookOf(page);
  await serve(
    page,
    "",
    "default-src 'none'; style-src 'nonce-abc'",
    await served({ nonce: "abc" }),
  );
  await page.goto("http://strict.test/");
  expect(await lookOf(page)).toEqual(free);
  expect(refused).toEqual([]);
  await expect(page.locator("#card")).toHaveCSS("background-color", "rgb(238, 232, 213)");
});
