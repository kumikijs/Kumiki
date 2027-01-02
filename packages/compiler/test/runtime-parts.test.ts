import { compile, type ExtendedCodegenOptions } from "@kumikijs/compiler";
import type { AppRuntime, AppShape } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { compileOrFail, importModule, LOADABLE, loadTestedApp, runTest } from "./helpers/module.ts";
import { withApp, withButtonApp } from "./helpers/programs.ts";

const IN_PARTS = { ...LOADABLE, runtimeParts: true } as const;

const STILL = withApp(`tile App = column(text("still"))`);

type Module = { default: AppShape; createApp: () => AppShape };

const load = (src: string): Promise<Module> => importModule<Module>(compileOrFail(src, IN_PARTS));

/** The runtime the app `src` compiles to carries, failing the test when it carries none. */
async function runtimeOf(src: string): Promise<AppRuntime> {
  const { runtime } = (await load(src)).default;
  if (!runtime) expect.fail("the compiled app carries no runtime");
  return runtime;
}

/** What `src` imports, by the module it imports it from. */
const importsOf = (js: string): Record<string, string> =>
  Object.fromEntries(
    Array.from(js.matchAll(/^import (.+) from "(.+)";$/gm), ([, names, from]) => [from, names]),
  );

describe("an app compiled with `runtimeParts`", () => {
  it("imports what it uses, and nothing more, from two entry points of the runtime", () => {
    expect(importsOf(compileOrFail(STILL, IN_PARTS))).toEqual({
      "@kumikijs/runtime/parts":
        "{ mountCore, layoutTiles, layoutPatchers, textTile, textPatcher }",
      "@kumikijs/runtime/stdlib": "* as _s",
    });
  });

  it("carries the renderers and patchers of the tiles it uses", async () => {
    const { tiles, tilePatchers } = await runtimeOf(STILL);
    for (const table of [tiles, tilePatchers]) {
      expect(Object.keys(table)).toEqual(expect.arrayContaining(["column", "text"]));
      expect(Object.keys(table)).not.toContain("heading");
    }
  });

  it.each([
    ["nothing more", STILL, []],
    [
      "the effects and the toast",
      withButtonApp(`reducer say on=ui.click(B) do= emit toast({kind: "success", text: "saved"})`, {
        caps: "notification.show",
      }),
      ["builtins", "keepFocus", "startEffects"],
    ],
    [
      "what keeps the focus on a button as the client takes a served page over",
      withApp(`tile App = column(button(text="a"))`),
      ["keepFocus"],
    ],
    [
      "what keeps the focus in a cell that may become a header",
      `slot named : Bool = false
reducer flip on=ui.click(Flip) do= named := not named
tile Flip = button(text="flip")
${withApp("tile App = table(table-body(table-row(table-cell(Flip, header=named))))")}`,
      ["keepFocus"],
    ],
    [
      "the router, and what reads the page aloud that the user is moved to",
      `tile Home = column(link(to="/about", text="go"))
tile About = column(text("about"))
app A caps=[nav.push] routes={"/" -> Home, "/about" -> About, "/404" -> Home} init=[]`,
      ["builtins", "createNavigation", "keepFocus", "routing"],
    ],
    [
      "the focus",
      withApp(`tile App = column(input(value="a", auto-focus=true))`),
      ["keepEntries", "keepFocus", "startAutoFocus", "startFields"],
    ],
    [
      "what a form tells the reasons in it that no control is bound to",
      withApp(`slot qty : Int where positive = 0
tile App = form(button(text="Send"), error(field=qty))`),
      ["keepFocus", "reportRejectedBatch", "startFields"],
    ],
  ])("carries, beside its tiles and the core, %s", async (_what, src, parts) => {
    const runtime = await runtimeOf(src);
    expect(typeof runtime.mountCore).toBe("function");
    const { mountCore: _, tiles: _tiles, tilePatchers: _patchers, ...rest } = runtime;
    expect(Object.keys(rest).sort()).toEqual(parts);
  });

  it("gives every instance `createApp` makes the same runtime", async () => {
    const { default: app, createApp } = await load(STILL);
    expect(app.runtime).toBeDefined();
    expect(createApp().runtime).toBe(app.runtime);
  });

  it("runs its own test blocks", async () => {
    const js = compileOrFail(
      withButtonApp(`slot n : Int = 0
reducer inc on=ui.click(B) do= n := n + 1
test counts = reducer-test inc
    given  = {slots: {n: 1}, event: {type: ui.click, target: B}}
    expect = {slots: {n: 2}}`),
      { ...IN_PARTS, includeTests: true },
    );
    expect(runTest((await loadTestedApp(js))._tests, "counts")).toMatchObject({ pass: true });
  });

  it("mounts itself with those parts where it is not exported", () => {
    const js = compileOrFail(STILL, { runtimeSpecifier: "@kumikijs/runtime", runtimeParts: true });
    expect(js).toMatch(/^mountCore\(App, document\.getElementById\("root"\), \{ tiles: _tiles/m);
    expect(js).not.toContain("export default");
  });

  it.each<[string, Partial<ExtendedCodegenOptions>]>([
    ["bundle", { bundle: true, readRuntimeBundle: () => "" }],
    ["runtimeModulesDir", { runtimeModulesDir: "./runtime" }],
  ])("is refused `%s`, which says otherwise where the runtime comes from", (_name, other) => {
    expect(() => compile(STILL, { ...IN_PARTS, ...other })).toThrow(/mutually exclusive/);
  });
});

describe("an exported app compiled with the whole runtime", () => {
  it("carries none of it", async () => {
    const { default: app } = await importModule<Module>(compileOrFail(STILL, LOADABLE));
    expect(app.runtime).toBeUndefined();
  });
});
