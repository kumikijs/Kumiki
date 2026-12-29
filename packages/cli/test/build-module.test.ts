import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { type BuildOptions, buildFile } from "@kumikijs/cli";
import { type AppShape, createEpisodeLogger, type mount, renderToString } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { CHILD_TIMEOUT_MS, runCli, SPAWN, spawns } from "./helpers/cli.ts";
import { seed } from "./helpers/files.ts";
import { tscOutput } from "./helpers/tsc.ts";

const CART = `
type Count = Int where between(0, 99)
slot count : Count = 0
reducer inc on=ui.click(Add) do= count := count + 1
tile Add = button(text="Add")
tile App = column(heading("In the cart: " + count.show, level=2), Add)
app Cart caps=[] routes={"/" -> App} init=[]
`;

/** A door, with a reducer that hears each key typed into the field of its code. */
const DOOR = `
slot code : Text volatile = ""
slot last : Text = "-"
reducer heard on=ui.key(Code) do= if $event.key == "Enter" then last := $event.key
tile Code = input(value=code) {id: "code", aria-label: "Door code"}
tile App = column(Code, text("last key: " + last))
app Door caps=[] routes={"/" -> App} init=[]
`;

type CartModule = {
  default: AppShape;
  createApp: () => AppShape;
  mount: typeof mount;
  hydrate: typeof import("@kumikijs/runtime").hydrate;
  defineKumikiElement: typeof import("@kumikijs/runtime").defineKumikiElement;
};

/** The directory a `--module` build of `source` is written into. */
async function built(options: BuildOptions = {}, source = CART): Promise<string> {
  const file = seed(source);
  const outDir = join(dirname(file), "out");
  const report = await buildFile(file, outDir, { ...options, module: true });
  expect(report.kind).toBe("ok");
  return outDir;
}

const imported = (outDir: string): Promise<CartModule> =>
  import(/* @vite-ignore */ pathToFileURL(join(outDir, "app.js")).href);

/** A place of the host page's for an app. */
function place(html = ""): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = html;
  document.body.append(el);
  return el;
}

const count = (el: Element | null): string | null | undefined =>
  el?.querySelector("h2")?.textContent;

afterEach(() => {
  document.body.replaceChildren();
});

const layouts: [string, BuildOptions][] = [
  ["--module", {}],
  ["--module --minify", { minify: true }],
  ["--module --bundle", { bundle: true }],
];

describe.each(layouts)("the module `kumiki build %s` writes", (_flags, options) => {
  it("mounts nothing where it is imported, in a page with no #root or with one", async () => {
    await imported(await built(options));
    expect(document.body.innerHTML).toBe("");
    const root = place();
    root.id = "root";
    await imported(await built(options));
    expect(document.body.innerHTML).toBe('<div id="root"></div>');
  });

  it("mounts an app where the host says, until the host disposes it", async () => {
    const { createApp, mount } = await imported(await built(options));
    const [first, second] = [place(), place()];
    const handle = mount(createApp(), first);
    mount(createApp(), second);
    first.querySelector("button")?.click();
    expect([count(first), count(second)]).toEqual(["In the cart: 1", "In the cart: 0"]);
    handle.dispose();
    expect(first.innerHTML).toBe("");
  });

  it("hydrates what a server rendered of its app", async () => {
    const { createApp, hydrate } = await imported(await built(options));
    const rendered = await renderToString(createApp());
    const el = place(rendered.html);
    expect(count(el)).toBe("In the cart: 0");
    hydrate(createApp(), el, rendered);
    el.querySelector("button")?.click();
    expect(count(el)).toBe("In the cart: 1");
  });

  it("keeps a volatile field's keys from the episode logger of the runtime's package", async () => {
    const { createApp, mount } = await imported(await built(options, DOOR));
    const episodeLogger = createEpisodeLogger();
    const el = place();
    mount(createApp(), el, { episodeLogger });
    el.querySelector("input")?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "4", code: "Digit4" }),
    );
    const hidden = expect.objectContaining({ key: "[volatile]", code: "[volatile]" });
    expect(episodeLogger.list().map((ep) => ep.trigger.payload)).toEqual([
      expect.objectContaining({ $event: hidden }),
    ]);
  });

  it("registers its app as a custom element", async () => {
    const { createApp, defineKumikiElement } = await imported(await built(options));
    const tag = `x-cart-${options.bundle ? "bundle" : options.minify ? "minify" : "plain"}`;
    defineKumikiElement(tag, createApp, {
      attributeSlots: { "data-count": { slot: "count", parse: Number } },
    });
    const el = place(`<${tag} data-count="3"></${tag}>`);
    expect(count(el)).toBe("In the cart: 3");
  });
});

describe("kumiki build --module", () => {
  it.each([
    [{}, ["app.d.ts", "app.js", "package.json", "runtime"], "embed"],
    [{ bundle: true }, ["app.d.ts", "app.js", "package.json"], undefined],
  ])("given %j beside it, writes the module's types and kind, and no page", async (options, files, ships) => {
    const outDir = await built(options);
    expect(readdirSync(outDir).sort()).toEqual(files);
    expect(existsSync(join(outDir, "runtime/embed.js"))).toBe(ships !== undefined);
  });

  it("is what the option of that name asks for, and says what it wrote", SPAWN, () => {
    const file = seed(CART);
    const outDir = join(dirname(file), "out");
    const { stdout, code } = runCli(["build", file, outDir, "--module"]);
    expect(code).toBe(0);
    expect(stdout).toContain(
      `Wrote ${outDir}/app.d.ts, package.json, app.js, runtime/ (core, stdlib,`,
    );
    expect(existsSync(join(outDir, "index.html"))).toBe(false);
  });

  it("types the module without the runtime's package", spawns(2), async () => {
    const host = join(await built(), "../host.ts");
    const uses = `import App, { createApp, defineKumikiElement, mount, type MountHandle } from "./out/app.js";
const el: HTMLElement = document.body;
const handles: MountHandle[] = [mount(App, el), mount(createApp(), el, { router: "memory" })];
defineKumikiElement("x-cart", createApp, { shadow: true });
for (const { dispose } of handles) dispose();
`;
    writeFileSync(host, uses);
    expect(tscOutput(host)).toBe("");
    writeFileSync(host, `${uses}mount(App, el, { router: "hash" });\n`);
    expect(tscOutput(host)).toMatch(/host\.ts\(6,.*TS2322/);
  });

  it("leaves the package.json of a project it is written into", async () => {
    const file = seed(CART);
    const own = join(dirname(file), "package.json");
    writeFileSync(own, '{ "name": "the-project" }');
    const report = await buildFile(file, dirname(file), { module: true });
    expect(report).toMatchObject({ kind: "ok", companions: ["app.d.ts"] });
    expect(readFileSync(own, "utf8")).toBe('{ "name": "the-project" }');
  });

  it("can be imported where there is no DOM, by a server whose own files are CommonJS", async () => {
    const outDir = await built();
    writeFileSync(join(outDir, "../package.json"), '{ "type": "commonjs" }');
    const url = pathToFileURL(join(outDir, "app.js")).href;
    const script = `const { createApp } = await import(${JSON.stringify(url)});
console.log(typeof document, createApp().live.count);`;
    const run = spawnSync(
      process.execPath,
      ["--input-type=module", "--no-warnings", "-e", script],
      {
        encoding: "utf8",
        timeout: CHILD_TIMEOUT_MS,
      },
    );
    expect(run).toMatchObject({ stdout: "undefined 0\n", stderr: "" });
  });
});
