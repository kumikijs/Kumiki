import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { compile } from "@kumikijs/compiler";
import type { AppShape, mount } from "@kumikijs/runtime";
import type { Plugin, PluginOption } from "vite";
import { describe, expect, it, onTestFinished } from "vitest";
import { type KumikiPluginOptions, kumiki } from "../src/index.ts";
import { APP_A, buildInto, project, recordingWarnings } from "./helpers/plugin.ts";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

const SOURCE = `slot n : Int = 0
tile App = column(link(to="/about", text="about"), text(n.show))
${APP_A}
`;

const MAIN = `export { default as app } from "./app.kumiki";
export { mount } from "@kumikijs/runtime";
`;

type Built = { app: AppShape; mount: typeof mount };

/** The project's root, and what its page has, out of a build with `plugins`. */
async function builtWith(...plugins: PluginOption[]): Promise<Built & { root: string }> {
  const root = project({ where: TMP, source: SOURCE, main: MAIN });
  await buildInto(root, join(root, "dist"), plugins);
  const built: Built = await import(pathToFileURL(join(root, "dist/out.js")).href);
  return { ...built, root };
}

/** The plugin as a release made it that told the others nothing, and whose apps carry no runtime. */
const older = (): Plugin => ({
  name: "vite-plugin-kumiki",
  enforce: "pre",
  transform(code, id) {
    if (!id.endsWith(".kumiki")) return null;
    const compiled = compile(code, { runtimeSpecifier: "@kumikijs/runtime", exportApp: true });
    if (compiled.kind !== "ok") throw new Error("the fixture does not compile");
    return { code: compiled.js, map: null };
  },
});

describe("a configuration with several kumiki plugins", () => {
  it("compiles an app once, by the options of each", async () => {
    const { root, app } = await builtWith(kumiki({ types: true }), [
      kumiki({ slotTypeKeys: true }),
    ]);
    expect(app.slots.n?.typeKey).toBeDefined();
    expect(existsSync(join(root, "src/app.kumiki.gen.ts"))).toBe(true);
  });

  it.each([
    ["/second/", "/second/"],
    [undefined, "/first/"],
  ])("with `base: %s` in the later one, takes %s", async (base, expected) => {
    const later = { base } as KumikiPluginOptions;
    const { app } = await builtWith(kumiki({ base: "/first/" }), kumiki(later));
    expect(app.base).toBe(expected);
  });

  it.each([
    [true, false, false],
    [false, true, false],
    [true, true, true],
  ])("with `bundle: %s` and `bundle: %s`, inlines the runtime: %s", async (first, second, inlined) => {
    const { app } = await builtWith(kumiki({ bundle: first }), kumiki({ bundle: second }));
    expect(app.runtime === undefined).toBe(inlined);
  });

  it("asks nothing of one that Vite does not apply", async () => {
    const { app } = await builtWith(
      { ...kumiki({ base: "/dev/" }), apply: "serve" },
      { ...kumiki({ slotTypeKeys: true }), apply: "build" },
    );
    expect(app.base).toBeUndefined();
    expect(app.slots.n?.typeKey).toBeDefined();
  });

  it.each([
    ["before", [older(), kumiki({ slotTypeKeys: true })]],
    ["after", [kumiki({ slotTypeKeys: true }), Promise.resolve([older()])]],
  ])("leaves the app to one of an older release listed %s it, and says so", async (_where, plugins) => {
    const { plugin, warnings } = recordingWarnings();
    const { app, mount } = await builtWith(...plugins, plugin);
    expect(app.slots.n?.typeKey).toBeUndefined();
    expect(warnings).toEqual([expect.stringContaining("older @kumikijs/vite")]);

    GlobalRegistrator.register({ url: "http://localhost/" });
    onTestFinished(() => GlobalRegistrator.unregister());
    mount(app, document.body);
    expect(document.body.textContent).toContain("about");
  });
});
