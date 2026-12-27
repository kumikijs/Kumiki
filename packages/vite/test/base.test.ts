import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { describe, expect, it } from "vitest";
import { type KumikiPluginOptions, kumiki } from "../src/index.ts";
import { APP_A, project } from "./helpers/plugin.ts";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

/** The app a project whose Vite `base` is `base` imports, out of the project's build. */
async function appBuiltUnder(
  base: string,
  options: KumikiPluginOptions = {},
): Promise<{ base?: string }> {
  const root = project({
    where: TMP,
    source: `tile App = link(to="/about", text="about")\n${APP_A}\n`,
    main: `export { default } from "./app.kumiki";\n`,
  });
  await build({
    root,
    base,
    logLevel: "silent",
    plugins: [kumiki(options)],
    build: {
      lib: { entry: join(root, "src", "main.ts"), formats: ["es"], fileName: "out" },
    },
  });
  const built: { default: { base?: string } } = await import(
    pathToFileURL(join(root, "dist", "out.js")).href
  );
  return built.default;
}

describe("Vite's own `base`", () => {
  it.each([
    ["/my-app/", "/my-app/"],
    ["https://cdn.example.com/my-app/", undefined],
    ["/", undefined],
    ["./", undefined],
  ])("%s gives the app the base path %s", async (base, expected) => {
    expect((await appBuiltUnder(base)).base).toBe(expected);
  });

  it.each([
    ["/", undefined],
    ["/shop/", "/shop/"],
  ])("gives way to the plugin's own base %s, for one that only says where the assets are", async (own, expected) => {
    expect((await appBuiltUnder("/static/", { base: own })).base).toBe(expected);
  });
});
