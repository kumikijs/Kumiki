import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { AppShape } from "@kumikijs/runtime";
import type { PluginOption } from "vite";
import { describe, expect, it } from "vitest";
import { kumiki } from "../src/index.ts";
import { APP_A, buildInto, project, warningsOf } from "./helpers/plugin.ts";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

const SOURCE = `slot n : Int = 0
tile App = column(link(to="/about", text="about"), text(n.show))
${APP_A}
`;

/** The project's root, and the app it imports, out of a build with `plugins`. */
async function builtWith(...plugins: PluginOption[]): Promise<{ root: string; app: AppShape }> {
  const root = project({
    where: TMP,
    source: SOURCE,
    main: `export { default } from "./app.kumiki";\n`,
  });
  await buildInto(root, join(root, "dist"), plugins);
  const built: { default: AppShape } = await import(pathToFileURL(join(root, "dist/out.js")).href);
  return { root, app: built.default };
}

/** The plugin as a release made it that told the others nothing. */
const older = (plugin: ReturnType<typeof kumiki>): PluginOption => ({
  ...plugin,
  api: undefined,
});

describe("a configuration with several kumiki plugins", () => {
  it("compiles an app once, by the options of each", async () => {
    const { root, app } = await builtWith(kumiki({ types: true }), [
      kumiki({ slotTypeKeys: true }),
    ]);
    expect(app.slots.n?.typeKey).toBeDefined();
    expect(existsSync(join(root, "src/app.kumiki.gen.ts"))).toBe(true);
  });

  it("takes an option that two of them give from the later one", async () => {
    const { app } = await builtWith(kumiki({ base: "/first/" }), kumiki({ base: "/second/" }));
    expect(app.base).toBe("/second/");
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
    ["before", () => [older(kumiki()), kumiki({ slotTypeKeys: true })]],
    ["after", () => [kumiki({ slotTypeKeys: true }), older(kumiki())]],
  ])("leaves the app to one of an older release listed %s it, and says so", async (_where, plugins) => {
    const { root, app } = await builtWith(...plugins());
    expect(app.slots.n?.typeKey).toBeUndefined();
    expect(await warningsOf(root, plugins())).toEqual([
      expect.stringContaining("older @kumikijs/vite"),
    ]);
  });
});
