import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "@kumikijs/examples";
import { build, type UserConfig } from "vite";
import { describe, expect, it, onTestFinished } from "vitest";
import { kumiki } from "../src/index.ts";
import {
  APP_A,
  configOf,
  installRuntime,
  project,
  transformCode,
  withOlderRuntime,
} from "./helpers/plugin.ts";
import { removeScratch, scratchRoot } from "./helpers/scratch.ts";

const COUNTER = readFileSync(app("01-counter"), "utf8");
const TMP = scratchRoot(import.meta.url);

/** The tiles, effects and other parts of the runtime that an app can do without. */
const OPTIONAL =
  /^(?:tiles[-/]|effects|router$|navigation$|motion$|state-styles$|testkit|scenario|smoke$|episode$)/;

/** What of {@link OPTIONAL} has code in the page Vite builds from `main` beside `sources`. */
async function partsBuilt(
  main: string,
  sources: Record<string, string> = {},
  config: UserConfig = {},
): Promise<string[]> {
  const root = project({ where: TMP, source: COUNTER, main });
  for (const [name, source] of Object.entries(sources)) {
    writeFileSync(join(root, "src", name), source);
  }
  const built = await build({
    ...config,
    root,
    logLevel: "silent",
    plugins: [kumiki()],
    build: {
      write: false,
      lib: { entry: join(root, "src", "main.ts"), formats: ["es"], fileName: "out" },
    },
  });
  if (!Array.isArray(built)) throw new Error("vite watched instead of building");
  const kept = built
    .flatMap(({ output }) => output)
    .flatMap((file) => (file.type === "chunk" ? Object.entries(file.modules) : []))
    .filter(([, module]) => module.renderedLength > 0)
    .flatMap(([id]) => /\/runtime\/src\/(.+)\.ts$/.exec(id)?.[1] ?? []);
  return [...new Set(kept)].filter((name) => OPTIONAL.test(name)).sort();
}

const COUNTER_PARTS = [
  "tiles-layout",
  "tiles/input/_shared",
  "tiles/input/button",
  "tiles/text/heading",
];

describe("a page built with the plugin", { timeout: 60_000 }, () => {
  it.each([
    [
      "mounts it",
      `import { mount } from "@kumikijs/runtime";
mount(App, document.body);`,
    ],
    [
      "hydrates it",
      `import { hydrate } from "@kumikijs/runtime";
hydrate(App, document.body, JSON.parse(document.body.dataset.rendered));`,
    ],
    [
      "defines an element of it",
      `import { defineKumikiElement } from "@kumikijs/runtime";
defineKumikiElement("my-counter", App);`,
    ],
  ])("has only the parts its app uses when it %s", async (_how, start) => {
    expect(await partsBuilt(`import App from "./app.kumiki";\n${start}`)).toEqual(COUNTER_PARTS);
  });

  it("has the parts each of its apps uses", async () => {
    const parts = await partsBuilt(
      `import Counter from "./app.kumiki";
import Notes from "./notes.kumiki";
import { mount } from "@kumikijs/runtime";
mount(Counter, document.body);
mount(Notes, document.body);`,
      { "notes.kumiki": `tile App = column(markdown("*a note*"))\n${APP_A}` },
    );
    expect(parts).toEqual([...COUNTER_PARTS, "tiles/text/markdown"]);
  });

  it("has every part where the project says that it mounts an app that carries none", async () => {
    const parts = await partsBuilt(
      `import { mount } from "@kumikijs/runtime";
mount({ slots: {}, caps: [], effects: {}, init: [], reducers: [] }, document.body);`,
      {},
      { define: { __KUMIKI_FULL_RUNTIME__: true } },
    );
    expect(parts).toEqual(expect.arrayContaining([...COUNTER_PARTS, "effects", "router"]));
  });
});

describe("the compiled module", () => {
  const importsOf = (code: string): string[] =>
    Array.from(code.matchAll(/^import .+ from "(.+)";$/gm), ([, from]) => from as string);

  it("imports the runtime from the entry points a bundler can take apart", async () => {
    expect(importsOf(await transformCode(COUNTER, app("01-counter")))).toEqual([
      "@kumikijs/runtime/parts",
      "@kumikijs/runtime/stdlib",
    ]);
  });
});

describe("what the plugin adds to the project's configuration", () => {
  const FLAG = "__KUMIKI_FULL_RUNTIME__";
  const configured = async (
    user: UserConfig,
    ...options: Parameters<typeof configOf>
  ): Promise<UserConfig> => {
    const env = { command: "build", mode: "production" } as const;
    return (await configOf(...options).call({} as never, user, env)) as UserConfig;
  };

  it("leaves the full runtime out, since the apps the plugin compiles carry their own", async () => {
    expect((await configured({})).define).toEqual({ [FLAG]: "false" });
  });

  it("keeps the full runtime where the project says to", async () => {
    expect((await configured({ define: { [FLAG]: true } })).define).toEqual({ [FLAG]: true });
  });

  it("keeps the full runtime with `bundle`, whose apps carry none", async () => {
    expect((await configured({}, { bundle: true })).define).toBeUndefined();
  });

  it("has a dev server pre-bundle the runtime the project installed, from the start", async () => {
    const root = project({ where: TMP, source: COUNTER });
    installRuntime(root, {});
    expect((await configured({ root })).optimizeDeps?.include).toEqual([
      "@kumikijs/runtime",
      "@kumikijs/runtime/parts",
      "@kumikijs/runtime/stdlib",
    ]);
  });

  it.each([
    ["links to", () => TMP],
    ["does not have", () => mkdtempSync(join(tmpdir(), "kumiki-"))],
    ["has from an older release", () => withOlderRuntime(project({ where: TMP, source: COUNTER }))],
  ])("keeps a runtime the project %s from being pre-bundled in part", async (_how, rootOf) => {
    const root = rootOf();
    if (!root.startsWith(TMP)) onTestFinished(() => removeScratch(root));
    expect((await configured({ root })).optimizeDeps).toEqual({ exclude: ["@kumikijs/runtime"] });
  });

  // pnpm runs a project's `vite` with a `NODE_PATH` that has all its packages depend on.
  it("takes a runtime that only `NODE_PATH` leads to for one the project does not have", () => {
    const root = mkdtempSync(join(tmpdir(), "kumiki-"));
    onTestFinished(() => removeScratch(root));
    const store = join(root, "node_modules", ".pnpm", "node_modules");
    const installed = join(store, "@kumikijs", "runtime");
    mkdirSync(installed, { recursive: true });
    writeFileSync(join(installed, "package.json"), "{}");
    const plugin = new URL("../src/index.ts", import.meta.url).href;
    const script = `import { kumiki } from ${JSON.stringify(plugin)};
console.log(JSON.stringify((await kumiki().config({ root: ${JSON.stringify(root)} })).optimizeDeps));`;
    const said = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      env: { ...process.env, NODE_PATH: store },
      encoding: "utf8",
    });
    expect(JSON.parse(said)).toEqual({ exclude: ["@kumikijs/runtime"] });
  });
});
