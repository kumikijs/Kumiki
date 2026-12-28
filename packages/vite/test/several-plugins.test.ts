import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { AppShape, mount } from "@kumikijs/runtime";
import { createServer, type Plugin, type PluginOption } from "vite";
import { describe, expect, it, onTestFinished } from "vitest";
import { type KumikiPluginOptions, kumiki } from "../src/index.ts";
import { APP_A, buildInto, olderPlugin, project, recordingWarnings } from "./helpers/plugin.ts";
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

/** `plugin`, saying its `name` to `compiled` for each app it compiles. */
function saying(name: string, compiled: string[], plugin: Plugin): Plugin {
  const transform = plugin.transform as Extract<Plugin["transform"], (...args: never[]) => unknown>;
  return {
    ...plugin,
    async transform(...args) {
      const result = await transform.apply(this, args);
      if (result) compiled.push(name);
      return result;
    },
  };
}

describe("a configuration with several kumiki plugins", () => {
  // `kumiki dev` adds its plugin after the project's, which may have been installed with another Vite.
  it("leaves an app to the last of them", async () => {
    const compiled: string[] = [];
    await builtWith(saying("first", compiled, kumiki()), saying("last", compiled, kumiki()));
    expect(compiled).toEqual(["last"]);
  });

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

  it("compiles an app that one of an older release has compiled before it, and says to update that one", async () => {
    const { plugin, warnings } = recordingWarnings();
    const { app, mount } = await builtWith(olderPlugin(), kumiki({ slotTypeKeys: true }), plugin);
    expect(app.slots.n?.typeKey).toBeDefined();
    expect(warnings).toEqual([expect.stringContaining("older @kumikijs/vite")]);

    GlobalRegistrator.register({ url: "http://localhost/" });
    onTestFinished(() => GlobalRegistrator.unregister());
    mount(app, document.body);
    expect(document.body.textContent).toContain("about");
  });

  it("is refused where one of an older release comes last, which would compile the app once more", async () => {
    await expect(builtWith(kumiki(), olderPlugin())).rejects.toThrow("older @kumikijs/vite");
  });

  // As a dev server that restarts does, whose plugins the one it had runs on with if that fails.
  it("compiles in each of the servers that share a plugin by the configuration of that server", async () => {
    const root = project({ where: TMP, source: SOURCE });
    const ours = kumiki({ slotTypeKeys: true });
    const serve = async (...plugins: PluginOption[]) => {
      const server = await createServer({
        root,
        logLevel: "silent",
        configFile: false,
        plugins,
        server: { middlewareMode: true, hmr: false, ws: false },
        optimizeDeps: { noDiscovery: true, include: [] },
      });
      onTestFinished(() => server.close());
      return server;
    };
    const servers = [
      await serve(kumiki(), ours),
      await serve(ours, kumiki({ base: "/later/" })),
      await serve(ours),
    ];
    const compiled = await Promise.all(
      servers.map((server) => server.transformRequest("/src/app.kumiki")),
    );
    expect(compiled.map((module) => module?.code.includes('base: "/later/"'))).toEqual([
      false,
      true,
      false,
    ]);
    expect(compiled.map((module) => module?.code.includes("typeKey"))).toEqual([true, true, true]);
  });
});
