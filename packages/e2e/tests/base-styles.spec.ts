import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildFile, startDevServer } from "@kumikijs/cli";
import { compile } from "@kumikijs/compiler";
import { type AppShape, renderToString } from "@kumikijs/runtime";
import { kumiki } from "@kumikijs/vite";
import { expect, type Page, test } from "@playwright/test";
import { createServer as createViteServer } from "vite";

const program = (tiles: string, theme = ""): string => `${tiles}
tile NotFound = page(heading("404"))
${theme && 'theme Look = {colors: {bg: "#0a0a0a", fg: "#ffffff"}, typography: {family: "Georgia", line-height: "1.5"}}'}
app A
    caps   = []
    routes = {"/" -> App, "/404" -> NotFound}
    init   = []
    ${theme}
`;

const EVERY_KIND = `slot name : Text = "Ann"
slot done : Bool = true
tile App = page(
    heading("Heading"),
    heading("Smaller", level=2),
    text("text"),
    link(to="/", text="link"),
    button(text="button"),
    input(bind=name, aria-label="input"),
    textarea(bind=name, aria-label="textarea"),
    select(value=name, options=[{label: "Ann", value: "Ann"}], aria-label="select"),
    check(bind=done, aria-label="check"),
    card(text("card")),
    divider(),
    markdown("# Title\n\nA *paragraph*."))`;

type Served = { url: string; close: () => Promise<unknown> };

/** An empty directory below this package, where a project resolves what the package depends on. */
function projectDir(): string {
  const under = join(import.meta.dirname, "..", "node_modules", ".tmp");
  mkdirSync(under, { recursive: true });
  return mkdtempSync(join(under, "base-styles-"));
}

async function serveBuild(source: string): Promise<Served> {
  const dir = projectDir();
  writeFileSync(join(dir, "app.kumiki"), source);
  const out = join(dir, "out");
  const report = await buildFile(join(dir, "app.kumiki"), out);
  if (report.kind === "fail") throw new Error(JSON.stringify(report.errors));
  const server = createServer((req, res) => {
    const path = req.url === "/" ? "/index.html" : (req.url ?? "");
    const type = extname(path) === ".js" ? "text/javascript" : "text/html";
    res.writeHead(200, { "content-type": type }).end(readFileSync(join(out, path)));
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    close: async () => {
      const closed = new Promise((done) => server.close(done));
      server.closeAllConnections();
      await closed;
      rmSync(dir, { recursive: true });
    },
  };
}

async function serveDev(source: string): Promise<Served> {
  const dir = projectDir();
  writeFileSync(join(dir, "app.kumiki"), source);
  const { server, url } = await startDevServer(join(dir, "app.kumiki"), { port: 0 });
  return {
    url,
    close: async () => {
      await server.close();
      rmSync(dir, { recursive: true });
    },
  };
}

/** A project of Vite's own making, whose page has the app's element and nothing else. */
const servePlugin = (body = '<div id="root"></div>', head = "") =>
  async function serve(source: string): Promise<Served> {
    const dir = projectDir();
    writeFileSync(join(dir, "app.kumiki"), source);
    writeFileSync(
      join(dir, "index.html"),
      `<!doctype html><html lang="en"><head>${head}</head><body>${body}
<script type="module" src="/main.ts"></script></body></html>`,
    );
    writeFileSync(
      join(dir, "main.ts"),
      `import { mount } from "@kumikijs/runtime";
import App from "./app.kumiki";
mount(App, document.getElementById("root")!);`,
    );
    const server = await createViteServer({
      root: dir,
      configFile: false,
      logLevel: "error",
      plugins: [kumiki()],
      server: { port: 0, host: "127.0.0.1" },
    });
    await server.listen();
    return {
      url: server.resolvedUrls?.local[0] ?? "",
      close: async () => {
        await server.close();
        rmSync(dir, { recursive: true });
      },
    };
  };

/** What `inspect` answers in `page` once it shows `source` as `serve` serves it. */
async function shown<T>(
  page: Page,
  serve: (source: string) => Promise<Served>,
  source: string,
  inspect: () => T,
): Promise<T> {
  const { url, close } = await serve(source);
  try {
    await page.goto(url);
    await expect(page.locator("[data-kumiki-tile]").first()).toBeVisible();
    return await page.evaluate(inspect);
  } finally {
    await page.goto("about:blank");
    await close();
  }
}

/** Every computed style of the body and of each element the app draws, by its place in the page. */
function computedStyles(): Record<string, Record<string, string>> {
  const drawn = document.querySelectorAll("[data-kumiki-tile], [data-kumiki-tile] *");
  return Object.fromEntries(
    [document.body, ...drawn].map((el, i) => {
      const style = getComputedStyle(el);
      return [
        `${i} ${el.tagName}`,
        Object.fromEntries(Array.from(style, (name) => [name, style.getPropertyValue(name)])),
      ];
    }),
  );
}

for (const [named, theme] of [
  ["with a theme", "theme = Look"],
  ["without a theme", ""],
] as const) {
  test(`${named}, an app looks the same built, in kumiki dev and through the Vite plugin`, async ({
    page,
  }) => {
    const source = program(EVERY_KIND, theme);
    const built = await shown(page, serveBuild, source, computedStyles);
    expect(Object.keys(built).length).toBeGreaterThan(12);
    expect(await shown(page, serveDev, source, computedStyles)).toEqual(built);
    expect(await shown(page, servePlugin(), source, computedStyles)).toEqual(built);
  });
}

const box = () => {
  const { x, y, width, height } = (
    document.querySelector("[data-kumiki-tile]") as HTMLElement
  ).getBoundingClientRect();
  const { scrollHeight, clientHeight, clientWidth } = document.documentElement;
  const text = document.querySelector("[data-kumiki-tile=text]") as HTMLElement;
  return {
    x,
    y,
    fillsWidth: width === clientWidth,
    fillsHeight: height === clientHeight,
    scrolls: scrollHeight > clientHeight,
    textAt: text.getBoundingClientRect().x,
  };
};

for (const [how, serve] of [
  ["built", serveBuild],
  ["in kumiki dev", serveDev],
  ["through the Vite plugin", servePlugin()],
] as const) {
  test(`${how}, a page as high as the window fits it, and has the padding it is given`, async ({
    page,
  }) => {
    const filled = { x: 0, y: 0, fillsWidth: true, fillsHeight: true, scrolls: false };
    const by = (props: string) => program(`tile App = page(text("x")) {h: "100vh"${props}}`);
    expect(await shown(page, serve, by(""), box)).toEqual({ ...filled, textAt: 24 });
    expect(await shown(page, serve, by(", pad: 0"), box)).toEqual({ ...filled, textAt: 0 });
  });
}

test("a page that shows more than the app keeps its own margin, font and elements", async ({
  page,
}) => {
  const host = '<h1 id="title">Host</h1><button id="own">own</button><div id="root"></div>';
  const around = () =>
    ["body", "#title", "#own"].map((selector) => {
      const style = getComputedStyle(document.querySelector(selector) as Element);
      return [style.margin, style.padding, style.fontFamily, style.fontSize, style.cursor];
    });
  await page.setContent(host);
  const untouched = await page.evaluate(around);
  const source = program(EVERY_KIND);
  expect(await shown(page, servePlugin(host), source, around)).toEqual(untouched);
});

test("a served app looks before its script runs as it does after", async ({ page }) => {
  const built = compile(program(EVERY_KIND), {
    runtimeSpecifier: import.meta.resolve("@kumikijs/runtime"),
    exportApp: true,
  });
  if (built.kind === "fail") throw new Error(JSON.stringify(built.errors));
  const module = join(projectDir(), "app.mjs");
  writeFileSync(module, built.js);
  const { default: app } = (await import(pathToFileURL(module).href)) as { default: AppShape };
  rmSync(dirname(module), { recursive: true });
  const { html } = await renderToString(app);
  const root = `<div id="root">${html}</div>`;
  const bodyOf = async (body: string) => {
    await page.setContent(`<!doctype html><body>${body}<script></script></body>`);
    return page.evaluate(() => {
      const { margin, fontFamily } = getComputedStyle(document.body);
      return [margin, fontFamily];
    });
  };
  expect(await bodyOf(root)).toEqual(["0px", "system-ui, sans-serif"]);
  expect(await bodyOf(`<h1>Host</h1>${root}`)).toEqual(await bodyOf("<h1>Host</h1>"));
});

test("the page's own rules win over the reset", async ({ page }) => {
  const head = "<style>body { margin: 3px; font-family: serif } button { padding: 1px }</style>";
  const styles = () => {
    const body = getComputedStyle(document.body);
    const button = getComputedStyle(document.querySelector("button") as Element);
    return [body.marginTop, body.fontFamily, button.paddingLeft, button.fontFamily];
  };
  const source = program(EVERY_KIND);
  expect(await shown(page, servePlugin(undefined, head), source, styles)).toEqual([
    "3px",
    "serif",
    "1px",
    "serif",
  ]);
});
