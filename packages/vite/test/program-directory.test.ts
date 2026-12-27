import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, posix } from "node:path";
import {
  build,
  createServer,
  normalizePath,
  type Plugin,
  type ServerOptions,
  type ViteDevServer,
} from "vite";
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

/**
 * The dev server's URL of the file at `path`, which is outside its root. A path starts with a slash
 * on POSIX and with a drive on Windows: the join leaves one slash between either and the prefix.
 */
const fsUrl = (path: string): string => posix.join("/@fs/", normalizePath(path));

/**
 * Adds a file to `program`, in a directory of its own that is made anew each time: a watcher reads a
 * directory before it watches it, and what is made in between it reports only once it is made again.
 */
function addFile(program: string): void {
  rmSync(join(program, "more"), { recursive: true, force: true });
  write(program, { "more/slots.kumiki": "slot later : Int = 0\n" });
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
          addFile(program);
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
    ["as the URL of a file outside the root", fsUrl],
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

  it("compiles a directory that only a link names as a program", async () => {
    const { root, program } = project();
    renameSync(program, join(root, "src", "parts"));
    symlinkSync(join(root, "src", "parts"), program, "junction");
    expect(await buildInto(root, join(root, "dist"), [kumiki()])).toContain('"tiles"');
  });

  describe("of a package, by the package's name", () => {
    type Manifest = { name: string; exports?: object };

    /** A project with `manifest`'s package in `node_modules`, whose program is at `at` in it. */
    function depending(manifest: Manifest, at = "app.kumiki") {
      const { root } = project();
      const dir = join(root, "node_modules", manifest.name);
      write(dir, { "package.json": JSON.stringify(manifest) });
      write(join(dir, at), FILES);
      return { root, dir, program: join(dir, at) };
    }

    const resolvedIn = async (root: string, source: string) =>
      (await serve(root)).environments.client.pluginContainer.resolveId(
        source,
        join(root, "src", "main.ts"),
      );

    it.each<[string, Manifest]>([
      ["with no `exports`", { name: "pkg" }],
      ["of a scope", { name: "@acme/pkg" }],
      ["named as a module of Node's is", { name: "events" }],
      ["that exports it", { name: "pkg", exports: { "./app.kumiki": "./src/app.kumiki" } }],
      ["that exports all of a directory", { name: "pkg", exports: { "./*": "./src/*" } }],
      [
        "that exports it on a condition of Vite's",
        {
          name: "pkg",
          exports: {
            "./app.kumiki": { production: "./dist/app.js", development: "./src/app.kumiki" },
          },
        },
      ],
    ])("resolves one %s", async (_what, manifest) => {
      const { root, program } = depending(manifest, manifest.exports && "src/app.kumiki");
      const resolved = await resolvedIn(root, `${manifest.name}/app.kumiki`);
      expect(resolved?.id).toBe(normalizePath(program));
    });

    it("resolves none that the package does not export", async () => {
      const { root } = depending({ name: "pkg", exports: { ".": "./index.js" } });
      await expect(resolvedIn(root, "pkg/app.kumiki")).rejects.toThrow(/"\.\/app\.kumiki"/);
    });

    it("resolves a linked one to where it is", async () => {
      const { program } = project();
      write(dirname(program), { "package.json": JSON.stringify({ name: "pkg" }) });
      const { root } = project();
      mkdirSync(join(root, "node_modules"));
      symlinkSync(dirname(program), join(root, "node_modules", "pkg"), "junction");
      expect((await resolvedIn(root, "pkg/app.kumiki"))?.id).toBe(normalizePath(program));
    });

    it("builds it", async () => {
      const { root } = depending({ name: "pkg" });
      write(root, { "src/main.ts": 'import App from "pkg/app.kumiki";\nconsole.log(App);\n' });
      expect(await buildInto(root, join(root, "dist"), [kumiki()])).toContain('"tiles"');
    });
  });

  it("leaves a program that another plugin makes up to that plugin", async () => {
    const { root } = project();
    write(root, { "src/main.ts": 'import App from "virtual:app.kumiki";\nconsole.log(App);\n' });
    const virtual: Plugin = {
      name: "virtual-program",
      resolveId: (source) => (source === "virtual:app.kumiki" ? `\0${source}` : null),
      load: (id) =>
        id === "\0virtual:app.kumiki" ? `tile App = column(text("made up"))\n${APP_A}` : null,
    };
    expect(await buildInto(root, join(root, "dist"), [kumiki(), virtual])).toContain('"made up"');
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

  it("names the file of each error in a build", async () => {
    const { root } = project({
      "app.kumiki": FILES["app.kumiki"].replace('"/" -> App', '"/" -> Home'),
      "view/tiles.kumiki": "tile App = column(\n    text(nope))\n",
    });
    const failure = await buildInto(root, join(root, "dist"), [kumiki()]).catch((e: Error) => e);
    expect(failure).toMatchObject({
      message: expect.stringMatching(
        /E0105 undef-tile at app\.kumiki:1:\d+: [\s\S]*E0103 undef-ref at view\/tiles\.kumiki:2:10: /,
      ),
    });
  });

  it("names the file of a warning", async () => {
    const { root } = project({
      ...FILES,
      "view/card.kumiki":
        'slot f : Text = ""\nreducer mark on=ui.focus(Card) do= f := "x"\ntile Card = box(text(f))\n',
      "view/tiles.kumiki": "tile App = column(Card)\n",
    });
    const warned: string[] = [];
    const listener: Plugin = {
      name: "listener",
      onLog: (_level, log) => void warned.push(log.message),
    };
    await buildInto(root, join(root, "dist"), [kumiki(), listener]);
    expect(warned).toEqual([expect.stringMatching(/^W0212 .* at view\/card\.kumiki:2:\d+: /)]);
  });
});

describe("a program in several files that `server.fs` keeps from the page", () => {
  /** A dev server that allows its own project alone, and a program in another one. */
  async function fenced() {
    const { program } = project();
    const { root } = project();
    const vite = await serve(root, {}, { hmr: false, fs: { allow: [root] } });
    return { root, program, vite };
  }

  it("is not served", async () => {
    const { program, vite } = await fenced();
    await expect(vite.transformRequest(fsUrl(program))).rejects.toThrow(/Failed to load url/);
  });

  it("is served once a module of the project imports it", async () => {
    const { root, program, vite } = await fenced();
    write(root, { "src/main.ts": `import App from ${JSON.stringify(fsUrl(program))};\nApp;\n` });
    await vite.transformRequest("/src/main.ts");
    expect((await vite.transformRequest(fsUrl(program)))?.code).toContain('"tiles"');
  });

  it("is loaded on the server, as a file is", async () => {
    const { program, vite } = await fenced();
    expect((await vite.transformRequest(fsUrl(program), { ssr: true }))?.code).toContain('"tiles"');
  });
});

describe("a program in several files under the dev server", () => {
  /**
   * The watcher reports no edit made before it has read the directory, which it says of each file but
   * not of the whole: a new file is to be written until it is seen.
   */
  async function watching(vite: ViteDevServer, program: string): Promise<void> {
    await vi.waitFor(
      () => expect(vite.watcher.getWatched()[join(program, "view")]).toContain("tiles.kumiki"),
      { timeout: 10_000 },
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
    ["a file is added to it", addFile, /later/],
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
    await recompiled(root, fsUrl(program), program, edit, shown);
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
    const until = (seen: () => void) => vi.waitFor(seen, { timeout: 10_000, interval: 100 });
    await until(() => {
      writeFileSync(lock, "");
      expect(vite.watcher.getWatched()[dirname(lock)]).toContain(basename(lock));
    });
    await until(() => {
      writeFileSync(file, 'tile App = column(text("changed"))\n');
      expect(send).toHaveBeenCalledWith(reloadedBy(file));
    });
    expect(send).not.toHaveBeenCalledWith(reloadedBy(lock));
  });
});
