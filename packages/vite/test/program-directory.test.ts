import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { build, createServer, normalizePath, type ServerOptions, type ViteDevServer } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type KumikiPluginOptions, kumiki } from "../src/index.ts";
import { APP_A, buildInto } from "./helpers/plugin.ts";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

const FILES = {
  "app.kumiki": `${APP_A}\n`,
  "view/tiles.kumiki": 'tile App = column(text("tiles"))\n',
};

/** Writes each of `files`, by its path from `at`. */
function write(at: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(at, path)), { recursive: true });
    writeFileSync(join(at, path), text);
  }
}

/** A project whose `src/main.ts` imports the program of `files` at `src/app.kumiki`. */
function project(files: Record<string, string> = FILES): { root: string; program: string } {
  const root = mkdtempSync(join(TMP, "project-"));
  write(root, {
    "package.json": JSON.stringify({ name: "p" }),
    "src/main.ts": `import App from "./app.kumiki";\nconsole.log(App);\n`,
  });
  const program = join(root, "src", "app.kumiki");
  write(program, files);
  return { root, program };
}

let server: ViteDevServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function serve(
  root: string,
  options?: KumikiPluginOptions,
  hot: ServerOptions = { hmr: false },
): Promise<ViteDevServer> {
  server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [kumiki(options)],
    resolve: { alias: { "@": join(root, "src") } },
    server: { middlewareMode: true, ...hot },
    appType: "custom",
  });
  return server;
}

describe("importing a program in several files", () => {
  it("compiles the files of its directory as one module", async () => {
    const { root } = project();
    const out = await buildInto(root, join(root, "dist"), [kumiki()]);
    expect(out).toContain('"/404"');
    expect(out).toContain('"tiles"');
  });

  it("is built again by a watching build once a file is added to it", async () => {
    const { root, program } = project();
    const outDir = join(root, "dist");
    const watcher = await build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [kumiki()],
      build: {
        watch: {},
        outDir,
        lib: { entry: join(root, "src", "main.ts"), formats: ["es"], fileName: "out" },
      },
    });
    if (!("close" in watcher)) throw new Error("the build is not watching");
    const built = () => readFileSync(join(outDir, "out.mjs"), "utf8");
    try {
      await vi.waitFor(() => expect(built()).toContain("tiles"), { timeout: 10_000 });
      await vi.waitFor(
        () => {
          write(program, { "more/slots.kumiki": "slot later : Int = 0\n" });
          expect(built()).toContain("later");
        },
        { timeout: 10_000, interval: 500 },
      );
    } finally {
      await watcher.close();
    }
  });

  it.each([
    ["relative to the importer", () => "./app.kumiki"],
    ["from the project's root", () => "/src/app.kumiki"],
    ["under an alias", () => "@/app.kumiki"],
    ["as its path on the disk", (program: string) => program],
    ["as the URL of a file outside the root", (program: string) => join("/@fs/", program)],
    ["with the query of a dev-server import", () => "./app.kumiki?import"],
  ])("resolves it %s", async (_how, source) => {
    const { root, program } = project();
    const { client } = (await serve(root)).environments;
    const resolved = await client?.pluginContainer.resolveId(
      normalizePath(source(program)),
      join(root, "src", "main.ts"),
    );
    expect(resolved?.id).toBe(normalizePath(program));
  });

  it("writes its typed helpers beside the directory", async () => {
    const { root, program } = project();
    await (await serve(root, { types: true })).transformRequest("/src/app.kumiki");
    expect(readFileSync(`${program}.gen.ts`, "utf8")).toContain("KumikiSlots");
  });

  it.each([
    ["a check error", "tile App = column(\n    text(nope))\n", { line: 2, column: 9 }],
    ["a parse error", 'tile App = column(\n    text("a") = 1)\n', { line: 2, column: 14 }],
  ])("reports %s in the file it is in", async (_what, tiles, at) => {
    const { root, program } = project({ ...FILES, "view/tiles.kumiki": tiles });
    const file = join(program, "view/tiles.kumiki");
    await expect((await serve(root)).transformRequest("/src/app.kumiki")).rejects.toMatchObject({
      loc: { file, ...at },
      frame: expect.stringContaining(tiles.split("\n")[1] ?? ""),
    });
  });
});

describe("a program in several files under the dev server", () => {
  /**
   * The watcher reports no edit made before it has read the directory, which it says of each file but
   * not of the whole: a new file is to be written until it is seen.
   */
  async function watching(vite: ViteDevServer, program: string): Promise<void> {
    await vi.waitFor(() =>
      expect(vite.watcher.getWatched()[join(program, "view")]).toContain("tiles.kumiki"),
    );
  }

  /** Serves `program` at `url` from `root`, and expects `shown` once `edit` is made to it. */
  async function recompiled(
    root: string,
    url: string,
    program: string,
    edit: (program: string) => void,
    shown: RegExp,
  ) {
    const vite = await serve(root);
    expect((await vite.transformRequest(url))?.code).not.toMatch(shown);
    await watching(vite, program);
    await vi.waitFor(
      async () => {
        edit(program);
        const compiled = await vite
          .transformRequest(url)
          .catch((e: Error) => ({ code: e.message }));
        expect(compiled?.code).toMatch(shown);
      },
      { timeout: 10_000, interval: 100 },
    );
  }

  const EDITS: Array<[string, (program: string) => void, RegExp]> = [
    [
      "one of its files changes",
      (program) => write(program, { "view/tiles.kumiki": 'tile App = column(text("changed"))\n' }),
      /"changed"/,
    ],
    [
      "a file is added to it",
      (program) => write(program, { "more/slots.kumiki": "slot later : Int = 0\n" }),
      /later/,
    ],
    [
      "one of its files is gone",
      (program) => rmSync(join(program, "view/tiles.kumiki"), { force: true }),
      /undefined tile "App"/i,
    ],
  ];

  it.each(EDITS)("is compiled again once %s", async (_what, edit, shown) => {
    const { root, program } = project();
    await recompiled(root, "/src/app.kumiki", program, edit, shown);
  });

  it.each(EDITS)("is compiled again outside the root once %s", async (_what, edit, shown) => {
    const { program } = project();
    const { root } = project();
    await recompiled(root, `/@fs${normalizePath(program)}`, program, edit, shown);
  });

  it.each(EDITS)("reloads the page that shows it once %s", async (_what, edit) => {
    const { root, program } = project();
    const vite = await serve(root, {}, { ws: false });
    const { client } = vite.environments;
    const send = vi.spyOn(client.hot, "send");
    await vite.transformRequest("/src/main.ts");
    await vite.transformRequest("/src/app.kumiki");
    await watching(vite, program);
    await vi.waitFor(
      () => {
        edit(program);
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: "full-reload" }));
      },
      { timeout: 10_000, interval: 100 },
    );
  });

  it("leaves the page as it is when an editor locks one of its files", async () => {
    const { root, program } = project();
    const vite = await serve(root, {}, { ws: false });
    const send = vi.spyOn(vite.environments.client.hot, "send");
    await vite.transformRequest("/src/main.ts");
    await vite.transformRequest("/src/app.kumiki");
    await watching(vite, program);
    const lock = join(program, "view/.#tiles.kumiki");
    const file = join(program, "view/tiles.kumiki");
    const reloadedBy = (path: string) =>
      expect.objectContaining({ type: "full-reload", triggeredBy: path });
    writeFileSync(lock, "");
    await vi.waitFor(() =>
      expect(vite.watcher.getWatched()[dirname(lock)]).toContain(basename(lock)),
    );
    writeFileSync(file, 'tile App = column(text("changed"))\n');
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(reloadedBy(file)));
    expect(send).not.toHaveBeenCalledWith(reloadedBy(lock));
  });
});
