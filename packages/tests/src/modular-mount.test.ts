import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { compile } from "@kumikijs/compiler";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { TMP_ROOT } from "./helpers/load.ts";
import { modulesDir } from "./helpers/modular.ts";

const runtime = pathToFileURL(createRequire(import.meta.url).resolve("@kumikijs/runtime")).href;

const app = (defs: string, { caps = "", init = "", more = "" } = {}): string =>
  `${defs}
tile Go = button(text="go")
app A
    caps   = [${caps}]
    routes = {"/" -> App, "/404" -> App}
    init   = [${init}]
    ${more}`;

const click = (): void => document.querySelector("button")?.click();

/** Load `src` as a page does: the module it compiles to mounts itself into `#root`. */
async function open(src: string, opts: { runtimeModulesDir?: string }): Promise<HTMLElement> {
  const compiled = compile(src, { runtimeSpecifier: runtime, ...opts });
  if (compiled.kind !== "ok") throw new Error(compiled.errors.map((e) => e.message).join(", "));
  const root = document.createElement("div");
  root.id = "root";
  document.body.replaceChildren(root);
  const dir = mkdtempSync(join(TMP_ROOT, "page-"));
  const file = join(dir, "app.mjs");
  writeFileSync(file, compiled.js);
  await import(/* @vite-ignore */ `${pathToFileURL(file).href}?page=${dir}`);
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  return root;
}

// The runtime's modules hand the core only the parts the app uses, and the runtime's one file every
// part, so what each shows for the same app is the same.
describe.each([
  ["the runtime's modules", { runtimeModulesDir: pathToFileURL(modulesDir).href }],
  ["the runtime's one file", {}],
])("a page built from %s", (_which, opts) => {
  let errors: MockInstance<typeof console.error>;
  let logs: MockInstance<typeof console.log>;

  beforeEach(() => {
    errors = vi.spyOn(console, "error").mockImplementation(() => {});
    logs = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.head.replaceChildren();
    document.title = "";
  });

  it("runs a reducer that emits nothing", async () => {
    const root = await open(
      app(`slot n : Int = 0
reducer inc on=ui.click(Go) do= n := n + 1
tile App = column(text("n=" + n), Go)`),
      opts,
    );
    click();
    expect(root.textContent).toContain("n=1");
    expect(errors).not.toHaveBeenCalled();
  });

  it("runs what `init` lists and what a reducer emits", async () => {
    await open(
      app(
        `reducer say on=ui.click(Go) do= emit log({level: "info", message: "clicked", data: {}})
tile App = column(Go)`,
        { caps: "log.write", init: `log({level: "info", message: "opened", data: {}})` },
      ),
      opts,
    );
    click();
    const said = () => logs.mock.calls.map(([, entry]) => (entry as { message: string }).message);
    await vi.waitFor(() => expect(said()).toEqual(["opened", "clicked"]));
  });

  it("animates a tile as it appears", async () => {
    const root = await open(
      app(`motion Turn = {keyframes: {from: {rotate: 0}, to: {rotate: 90}}, duration: "fast", easing: "linear"}
tile App = column(card(text("in")) {transition: "fade"}, card(text("turned")) {motion: "Turn"}, Go)`),
      opts,
    );
    const [faded, turned] = root.querySelectorAll<HTMLElement>('[data-kumiki-tile="card"]');
    expect(faded?.classList).toContain("kumiki-anim-fade");
    for (const name of ["kumiki-fade", "kumiki-motion-Turn"]) {
      expect(document.head.textContent).toContain(`@keyframes ${name} `);
    }
    expect(turned?.classList).toContain("kumiki-motion-Turn");
  });

  it("tells a reducer of an event the page raises", async () => {
    const root = await open(
      app(`slot online : Bool = true
reducer lost on=app.offline do= online := false
tile App = column(text(if online then "up" else "down"), Go)`),
      opts,
    );
    window.dispatchEvent(new Event("offline"));
    expect(root.textContent).toContain("down");
  });

  it("paints the theme on the page, and the one switched to", async () => {
    await open(
      app(
        `theme Light = {colors: {bg: "rgb(255, 255, 255)"}}
theme Dark = {colors: {bg: "rgb(0, 0, 0)"}}
slot chosen : Text = "Light"
reducer dark on=ui.click(Go) do= chosen := "Dark"
tile App = column(Go)`,
        { more: "theme = chosen" },
      ),
      opts,
    );
    expect(document.body.style.background).toBe("rgb(255, 255, 255)");
    click();
    expect(document.body.style.background).toBe("rgb(0, 0, 0)");
  });

  it("titles the document", async () => {
    await open(app("tile App = column(Go)", { more: `meta = {title: "The title"}` }), opts);
    expect(document.title).toBe("The title");
  });

  it("refuses a write past a slot's refinement, and reports it", async () => {
    const root = await open(
      app(`slot n : Int where between(0, 1) = 1
reducer inc on=ui.click(Go) do= n := n + 1
tile App = column(text("n=" + n), Go)`),
      opts,
    );
    click();
    expect(root.textContent).toContain("n=1");
    expect(errors.mock.calls.flat().join("\n")).toContain("between(0, 1)");
  });

  it.each([
    ["the rows of a `for`", "for x in xs text(x)"],
    ["tiles written with a key", "text(xs[0]) {key: xs[0]}, text(xs[1]) {key: xs[1]}"],
  ])("moves %s with their elements", async (_what, rows) => {
    const root = await open(
      app(`slot xs : List(Text) = ["a", "b"]
reducer swap on=ui.click(Go) do= xs := ["b", "a"]
tile App = column(row(${rows}), Go)`),
      opts,
    );
    const shown = () => [...root.querySelectorAll('[data-kumiki-tile="text"]')];
    const [a, b] = shown();
    click();
    expect(shown()).toEqual([b, a]);
    expect(root.textContent).toContain("ba");
    expect(errors).not.toHaveBeenCalled();
  });

  it("draws again a page that may come to nothing", async () => {
    const root = await open(
      app(`slot n : Int = 1
reducer inc on=ui.click(Go) do= n := n + 1
tile App = when(n > 0, column(text("n=" + n), Go))`),
      opts,
    );
    click();
    expect(root.textContent).toContain("n=2");
    expect(errors).not.toHaveBeenCalled();
  });

  it("enters the route it opens on", async () => {
    const root = await open(
      app(`slot at : Text = ""
reducer entered on=route.enter("/") do= at := "home"
tile App = column(text("at=" + at), Go)`),
      opts,
    );
    expect(root.textContent).toContain("at=home");
  });
});
