import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { app } from "@kumikijs/examples";
import { build, type Plugin, type Rollup } from "vite";
import { describe, expect, it, onTestFinished } from "vitest";
import { type KumikiPluginOptions, kumiki } from "../src/index.ts";
import {
  buildInto,
  configOf,
  olderPlugin,
  project,
  recordingWarnings,
  resolveIdOf,
  transformCode,
  withOlderRuntime,
} from "./helpers/plugin.ts";
import { removeScratch, scratchRoot } from "./helpers/scratch.ts";

const COUNTER = app("01-counter");
const TMP = scratchRoot(import.meta.url);

/** A literal the runtime carries and nothing else does — one hit set per copy. */
const RUNTIME_MARK = "__kumikiRenderPanic__";

/** Inside the workspace, where the project itself resolves `@kumikijs/runtime`. */
function buildProject(main: string, opts?: KumikiPluginOptions): Promise<string> {
  const root = project({ where: TMP, source: readFileSync(COUNTER, "utf8"), main });
  return buildInto(root, join(root, "dist"), [kumiki(opts)]);
}

type External = NonNullable<Rollup.ExternalOption>;

const marks = (code: string): number => code.split(RUNTIME_MARK).length - 1;

const leavesOut = (external: External): Plugin => ({
  name: "leaves-the-runtime-out",
  config: () => ({ build: { rolldownOptions: { external } } }),
});

const MOUNTS_THE_APP = `
import App from "./app.kumiki";
import { mount } from "@kumikijs/runtime";
mount(App, document.body);
`;

describe("the built app carries one runtime", () => {
  // Four `vite build`s: the runtime alone, and the pages measured against it.
  it("shares it with whatever else of the page imports the runtime", async () => {
    const one = marks(
      await buildProject(
        `import { mountCore } from "@kumikijs/runtime";\nconsole.log(mountCore);\n`,
      ),
    );
    expect(one).toBeGreaterThan(0);

    expect(marks(await buildProject(MOUNTS_THE_APP))).toBe(one);
    expect(
      marks(
        await buildProject(
          `import { mountCore } from "@kumikijs/runtime";\nconsole.log(mountCore);\n${MOUNTS_THE_APP}`,
        ),
      ),
    ).toBe(one);

    const bundled = marks(await buildProject(MOUNTS_THE_APP, { bundle: true }));
    expect(bundled).toBe(one * 2);
  }, 60_000);

  it.each([
    ["alone", () => [kumiki()]],
    ["beside a plugin of an older release", () => [olderPlugin(), kumiki()]],
  ])(
    "builds %s where the project cannot resolve the runtime at all",
    async (_how, plugins) => {
      const where = mkdtempSync(join(tmpdir(), "kumiki-"));
      onTestFinished(() => removeScratch(where));
      const root = project({ where, source: readFileSync(COUNTER, "utf8"), main: MOUNTS_THE_APP });
      expect(await buildInto(root, join(root, "dist"), plugins())).toContain(RUNTIME_MARK);
    },
    60_000,
  );

  it("has the plugin's own where the project installed an older release, and says so", async () => {
    const root = withOlderRuntime(
      project({ where: TMP, source: readFileSync(COUNTER, "utf8"), main: MOUNTS_THE_APP }),
    );
    const { plugin, warnings } = recordingWarnings();
    const out = await buildInto(root, join(root, "dist"), [kumiki(), plugin]);
    expect(out).toContain(RUNTIME_MARK);
    expect(out).not.toContain("the older runtime");
    expect(warnings).toEqual([expect.stringContaining("older @kumikijs/runtime")]);
  }, 60_000);

  it("has the plugin's own in a server build too, where the project installed an older release", async () => {
    const main = `import { createApp } from "./app.kumiki";
import { renderToString } from "@kumikijs/runtime";
export const render = () => renderToString(createApp());
`;
    const root = withOlderRuntime(
      project({ where: TMP, source: readFileSync(COUNTER, "utf8"), main }),
    );
    await build({
      root,
      logLevel: "silent",
      plugins: [kumiki()],
      build: { ssr: join(root, "src", "main.ts"), rolldownOptions: { output: { format: "es" } } },
    });
    const server: { render: () => Promise<{ html: string }> } = await import(
      pathToFileURL(join(root, "dist", "main.js")).href
    );
    expect((await server.render()).html).toContain("Count: 0");
  }, 60_000);

  it("says nothing of the older release that a project installed and leaves out of its build", async () => {
    const root = withOlderRuntime(
      project({ where: TMP, source: readFileSync(COUNTER, "utf8"), main: MOUNTS_THE_APP }),
    );
    const { plugin, warnings } = recordingWarnings();
    const out = await buildInto(root, join(root, "dist"), [
      kumiki(),
      plugin,
      leavesOut(["@kumikijs/runtime"]),
    ]);
    expect(marks(out)).toBe(0);
    expect(warnings).toEqual([]);
  });

  // A library leaves the runtime to the page that uses it, by the name the page imports it by.
  it.each<[string, External]>([
    ["by its name", ["@kumikijs/runtime"]],
    ["by a pattern for its name", /^@kumikijs\/runtime$/],
    ["by a function", (id) => id === "@kumikijs/runtime"],
  ])("has none where the build leaves the runtime out %s", async (_how, external) => {
    const main =
      'export { default } from "./app.kumiki";\nexport { mount } from "@kumikijs/runtime";';
    const root = project({ where: TMP, source: readFileSync(COUNTER, "utf8"), main });
    const out = await buildInto(root, join(root, "dist"), [kumiki(), leavesOut(external)]);
    expect(marks(out)).toBe(0);
    expect(Array.from(out.matchAll(/ from "([^"]+)"/g), ([, from]) => from).sort()).toEqual([
      "@kumikijs/runtime",
      "@kumikijs/runtime/parts",
      "@kumikijs/runtime/stdlib",
    ]);
  });

  it("compiles to a module that imports the runtime by default", async () => {
    const code = await transformCode(readFileSync(COUNTER, "utf8"), COUNTER);
    expect(code).toMatch(/from "@kumikijs\/runtime\/parts"/);
    expect(code).not.toContain(RUNTIME_MARK);
  });
});

describe("resolving the runtime", () => {
  /** The hook, plus a context whose `resolve` answers however the case needs. */
  function resolverWith(answer: unknown) {
    const fn = resolveIdOf();
    const calls: unknown[][] = [];
    const ctx = {
      resolve(...args: unknown[]) {
        calls.push(args);
        return Promise.resolve(answer);
      },
    };
    return {
      calls,
      run: (source: string) => fn.call(ctx as never, source, "/proj/src/main.ts", {} as never),
    };
  }

  const ENTRIES = ["@kumikijs/runtime", "@kumikijs/runtime/parts", "@kumikijs/runtime/stdlib"];

  it.each(ENTRIES)("says nothing when the project resolves %s itself", async (entry) => {
    const { run, calls } = resolverWith({ id: "/proj/node_modules/@kumikijs/runtime/index.js" });
    await expect(run(entry)).resolves.toBeNull();
    expect(calls[0]?.[2]).toMatchObject({ skipSelf: true });
  });

  it.each(ENTRIES)("resolves %s from the plugin when the project cannot", async (entry) => {
    const { run } = resolverWith(null);
    const id = (await run(entry)) as string;
    expect(typeof id).toBe("string");
    expect(id).not.toContain("\\");
    expect(readFileSync(id, "utf8").length).toBeGreaterThan(0);
  });

  it("leaves every other specifier alone", async () => {
    const { run, calls } = resolverWith(null);
    await expect(run("react")).resolves.toBeNull();
    await expect(run("@kumikijs/runtime/modules/core")).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("asks the bundler to keep one copy of the runtime", () => {
    const partial = configOf().call({} as never, {}, { command: "build", mode: "production" }) as
      | { resolve?: { dedupe?: string[] } }
      | null
      | undefined;
    expect(partial?.resolve?.dedupe).toContain("@kumikijs/runtime");
  });
});
