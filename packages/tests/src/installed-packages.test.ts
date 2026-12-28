import { spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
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

  const kumiki = (...args: string[]) =>
    spawnSync(process.execPath, [project.bin, ...args], { cwd: project.dir, encoding: "utf8" });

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

  it("kumiki build draws a built-in icon from the installed set", () => {
    writeFileSync(join(project.dir, "icon.kumiki"), ICON_APP);
    const built = kumiki("build", "icon.kumiki", "out");
    expect({ status: built.status, stderr: built.stderr }).toEqual({ status: 0, stderr: "" });
    expect(readFileSync(join(project.dir, "out", "app.js"), "utf8")).toContain(ALL_ICONS.plus);
  });

  it("kumiki check --strict-icons knows the installed set", () => {
    writeFileSync(join(project.dir, "icon.kumiki"), ICON_APP);
    const checked = kumiki("check", "icon.kumiki", "--strict-icons");
    expect({ status: checked.status, stderr: checked.stderr }).toEqual({ status: 0, stderr: "" });
  });
});
