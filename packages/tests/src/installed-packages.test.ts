import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { app } from "@kumikijs/examples";
import { ALL_ICONS } from "@kumikijs/icons";
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { httpGet, servedModules, withDevServer } from "./helpers/dev-server.ts";
import { installPacked, projectOf } from "./helpers/installed.ts";

/** A literal of the runtime's core, so each module that has it is a copy of the core. */
const CORE_MARK = "__kumikiRenderPanic__";

const ICON_APP = `tile App = icon() {name: "plus"}
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

describe("the packages as npm installs them", { timeout: 60_000 }, () => {
  let project: ReturnType<typeof installPacked>;
  beforeAll(() => {
    project = installPacked();
  }, 120_000);
  afterAll(() => project?.remove());

  /** Without the `NODE_PATH` pnpm runs the tests with, by which this repository's own packages are found. */
  const nodeIn = (cwd: string, ...args: string[]) => {
    const { NODE_PATH: _, ...env } = process.env;
    const { status, stderr } = spawnSync(process.execPath, args, { cwd, env, encoding: "utf8" });
    return { status, stderr };
  };
  const kumikiIn = (cwd: string, ...args: string[]) => nodeIn(cwd, project.bin, ...args);
  const kumiki = (...args: string[]) => kumikiIn(project.dir, ...args);
  const PASSED = { status: 0, stderr: "" };

  it("kumiki dev serves the app and the runtime it imports", async () => {
    const source = join(project.dir, "counter.kumiki");
    copyFileSync(app("01-counter"), source);
    await withDevServer(project.bin, source, async (url) => {
      const compiled = await httpGet(new URL("/counter.kumiki?import", url));
      expect(compiled.status, compiled.body).toBe(200);
      expect(compiled.body).toContain("createApp");
      const client = await httpGet(new URL("/@kumiki-dev/client.ts", url));
      const runtime = /import \{[^}]*\bmount\b[^}]*\} from "([^"]+)"/.exec(client.body)?.[1];
      expect(runtime, client.body).toBeDefined();
      const served = await httpGet(new URL(runtime!, url));
      expect(served.status, served.body).toBe(200);
    });
  });

  it("a dev server gives the page one runtime where only the plugin has it", async () => {
    const page = projectOf(project.dir, ["@kumikijs/vite", "vite"], {
      "index.html": `<script type="module" src="/main.ts"></script>`,
      "main.ts": `import { mount } from "@kumikijs/runtime";
import App from "./app.kumiki";
mount(App, document.body);`,
      "app.kumiki": readFileSync(app("01-counter"), "utf8"),
    });
    onTestFinished(page.remove);
    const warned: string[] = [];
    const modules = await servedModules(page.dir, "/main.ts", (message) => warned.push(message));
    expect(modules.filter(({ code }) => code.includes(CORE_MARK))).toHaveLength(1);
    expect(warned).toEqual([]);
  });

  describe("a built-in icon", () => {
    it("is drawn by kumiki build, and known to kumiki check, in the project kumiki is in", () => {
      writeFileSync(join(project.dir, "icon.kumiki"), ICON_APP);
      expect(kumiki("build", "icon.kumiki", "out")).toEqual(PASSED);
      expect(readFileSync(join(project.dir, "out", "app.js"), "utf8")).toContain(ALL_ICONS.plus);
      expect(kumiki("check", "icon.kumiki", "--strict-icons")).toEqual(PASSED);
    });

    it.each([
      { where: "in a project that has only kumiki, as pnpm lays one out", has: ["kumiki"] },
      { where: "in a directory kumiki is not installed in, as with npm i -g and npx", has: [] },
    ])("is drawn, and known, $where", ({ has }) => {
      const { dir, remove } = projectOf(project.dir, has, { "icon.kumiki": ICON_APP });
      onTestFinished(remove);
      expect(kumikiIn(dir, "build", "icon.kumiki", "out")).toEqual(PASSED);
      expect(readFileSync(join(dir, "out", "app.js"), "utf8")).toContain(ALL_ICONS.plus);
      expect(kumikiIn(dir, "check", "icon.kumiki", "--strict-icons")).toEqual(PASSED);
    });

    it("is drawn by Vite in a project that has only the plugin", () => {
      const page = projectOf(project.dir, ["@kumikijs/vite", "vite"], {
        "index.html": `<script type="module" src="/main.ts"></script>`,
        "main.ts": `import App from "./icon.kumiki";
console.log(App.icons);`,
        "icon.kumiki": ICON_APP,
        "vite.config.mjs": `import { kumiki } from "@kumikijs/vite";
export default { plugins: [kumiki({ strictIcons: true })] };`,
      });
      onTestFinished(page.remove);
      const vite = join(page.dir, "node_modules", "vite", "bin", "vite.js");
      expect(nodeIn(page.dir, vite, "build", "--logLevel", "warn")).toEqual(PASSED);
      const assets = join(page.dir, "dist", "assets");
      const js = readdirSync(assets).map((name) => readFileSync(join(assets, name), "utf8"));
      expect(js.join("\n")).toContain(ALL_ICONS.plus);
    });

    it("is that of the @kumikijs/icons the project has itself", () => {
      const { dir, remove } = projectOf(project.dir, ["kumiki"], { "icon.kumiki": ICON_APP });
      onTestFinished(remove);
      const own = join(dir, "node_modules", "@kumikijs", "icons");
      mkdirSync(own, { recursive: true });
      writeFileSync(
        join(own, "package.json"),
        JSON.stringify({ name: "@kumikijs/icons", type: "module", exports: "./index.js" }),
      );
      writeFileSync(join(own, "index.js"), `export const ALL_ICONS = { plus: "M1 2 L3 4" };`);
      expect(kumikiIn(dir, "build", "icon.kumiki", "out")).toEqual(PASSED);
      const js = readFileSync(join(dir, "out", "app.js"), "utf8");
      expect(js).toContain("M1 2 L3 4");
      expect(js).not.toContain(ALL_ICONS.plus);
    });

    it("is warned of, with the reason, where the set is not there", () => {
      const icons = join(project.dir, "node_modules", "@kumikijs", "icons");
      renameSync(icons, `${icons}-away`);
      onTestFinished(() => renameSync(`${icons}-away`, icons));
      writeFileSync(join(project.dir, "icon.kumiki"), ICON_APP);
      for (const args of [
        ["check", "icon.kumiki"],
        ["build", "icon.kumiki", "out"],
      ]) {
        const { status, stderr } = kumiki(...args);
        expect(status, stderr).toBe(0);
        expect(stderr).toMatch(/W0228.*Cannot find package '@kumikijs\/icons'/);
      }
    });
  });
});
