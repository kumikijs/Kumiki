import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { request } from "node:http";
import { createRequire } from "node:module";
import { type AddressInfo, connect } from "node:net";
import { dirname, join, resolve } from "node:path";
import { app } from "@kumikijs/examples";
import type { AppShape } from "@kumikijs/runtime";
import { normalizePath, type ViteDevServer } from "vite";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { startDevServer } from "../src/dev.ts";
import { runCli, SPAWN, spawnCli, waitFor } from "./helpers/cli.ts";
import { seed, seedFiles, tempDir } from "./helpers/files.ts";

const COUNTER = app("01-counter");

/**
 * Starts a dev server and names it by the address it bound. `localhost` names two addresses and the
 * server binds one: on a loaded machine the first can take longer than the 250ms Node gives it, and
 * the other refuses the connection.
 */
async function startBound(file: string, opts: Parameters<typeof startDevServer>[1] = {}) {
  const { server } = await startDevServer(file, { port: 0, ...opts });
  const address = server.httpServer?.address();
  if (!address || typeof address !== "object") {
    await server.close();
    throw new Error("the dev server bound no address");
  }
  const host = address.family === "IPv6" ? `[${address.address}]` : address.address;
  return { server, url: `http://${host}:${address.port}/`, address };
}

describe("kumiki dev", () => {
  let close: () => Promise<void>;
  let baseUrl: string;
  let bound: AddressInfo;
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = tempDir();
  });

  afterEach(async () => {
    if (close) await close();
  });

  async function start(opts: Parameters<typeof startDevServer>[1] = {}) {
    const { server, url, address } = await startBound(COUNTER, opts);
    baseUrl = url;
    bound = address;
    close = () => server.close();
    return server;
  }

  /**
   * Posts `body` to the episode log as a client that is no browser does, or with the `headers` a
   * browser adds. The `fetch` of the test window sends that window's own origin.
   */
  function postEpisode(
    body: string,
    headers: Record<string, string> = {},
    under = baseUrl,
  ): Promise<{ status: number | undefined; text: string }> {
    return new Promise((resolve, reject) => {
      const url = new URL("__kumiki/episode", under);
      const req = request(url, { method: "POST", headers }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
        });
        res.on("end", () => resolve({ status: res.statusCode, text }));
      });
      req.on("error", reject);
      req.end(body);
    });
  }

  it("serves an HTML root with the app's container and client script tag", async () => {
    await start();
    const res = await fetch(baseUrl);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<div id="app">');
    expect(html).toContain('type="module"');
    expect(html).toContain("/@kumiki-dev/client.ts");
  });

  it.each([
    ["/items/42", "text/html,*/*;q=0.8", 200],
    ["/items/100%", "text/html,*/*;q=0.8", 200],
    ["/logo.png", "image/*", 404],
  ])("answers %s, asked for as %s, with %i", async (path, accept, status) => {
    await start();
    const res = await fetch(baseUrl.slice(0, -1) + path, { headers: { accept } });
    expect(res.status).toBe(status);
    expect((await res.text()).includes('<div id="app">')).toBe(status === 200);
  });

  it("serves a page that says what app.meta says as the program is now", async () => {
    const program = (meta: string) =>
      `tile Home = text("a")\napp A caps=[] routes={"/" -> Home} init=[] ${meta}\n`;
    const file = seed(program('meta={lang: "ja", title: "$& 店", favicon: "/f.ico"}'));
    const { server, url } = await startBound(file, { base: "/my-app/" });
    close = () => server.close();
    const page = async () => {
      const res = await fetch(new URL("/my-app/", url), { headers: { accept: "text/html" } });
      return new DOMParser().parseFromString(await res.text(), "text/html");
    };
    const first = await page();
    expect(first.documentElement.lang).toBe("ja");
    expect(first.title).toBe("$& 店");
    expect(first.querySelector('link[rel="icon"]')?.getAttribute("href")).toBe("/f.ico");

    writeFileSync(file, program('meta={lang: "fr"}'));
    const second = await page();
    expect(second.documentElement.lang).toBe("fr");
    expect(second.title).toBe("kumiki dev");

    writeFileSync(file, "app");
    expect((await page()).documentElement.lang).toBe("en");
  });

  it("serves the last of two saves, however soon it follows the first", async () => {
    const program = (text: string) =>
      `tile Home = text("${text}")\napp A caps=[] routes={"/" -> Home} init=[]\n`;
    const file = seed(program("first"));
    const { server, url } = await startBound(file);
    close = () => server.close();
    const served = async () => (await fetch(new URL("/app.kumiki?import", url))).text();
    await vi.waitFor(async () => expect(await served()).toContain("first"));
    const changed = vi.fn();
    server.watcher.on("change", changed);
    writeFileSync(file, program("second"));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1), { interval: 5 });
    writeFileSync(file, program("third"));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
    expect(await served()).toContain("third");
  });

  it("says in the terminal, once, which effect of the page has no provider", async () => {
    const file = seed(`effect track cap=telemetry.track in=Unit out=Unit
tile App = text("a")
app A caps=[telemetry.track] routes={"/" -> App} init=[]
`);
    writeFileSync(join(dirname(file), "kumiki.caps.json"), '{"capabilities": ["telemetry.track"]}');
    const { server, url } = await startBound(file);
    close = () => server.close();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warn.mockRestore());
    for (const _ of [1, 2]) await (await fetch(url)).text();
    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      expect.stringMatching(
        /W0230.* at 1:18: .*no kumiki\.providers\.ts gives the page a provider/,
      ),
    ]);
  });

  it("gives the page the files of public/, as a build does, and none beside the program", async () => {
    const program = 'tile Home = text("a")\napp A caps=[] routes={"/" -> Home} init=[]\n';
    const file = seed(program);
    const beside = (name: string) => join(dirname(file), name);
    mkdirSync(beside("public"));
    for (const name of ["public/a.svg", "b.svg"])
      writeFileSync(beside(name), `<svg id="${name}"/>`);
    const { server, url } = await startBound(file, { base: "/my-app/" });
    close = () => server.close();
    const get = async (path: string, accept = "*/*") => {
      const res = await fetch(new URL(path, url), { headers: { accept } });
      return { status: res.status, text: await res.text() };
    };
    expect(await get("/my-app/a.svg")).toEqual({ status: 200, text: '<svg id="public/a.svg"/>' });
    expect((await get("/my-app/b.svg")).status).toBe(404);
    expect((await get("/my-app/public/a.svg")).status).toBe(404);
    expect((await get("/my-app/app.kumiki")).status).toBe(404);
    expect((await get("/my-app/app.kumiki?import")).text).toContain("createApp");
    expect((await get("/my-app/b.svg", "text/html")).text).toContain('<div id="app">');

    writeFileSync(beside("public/b.svg"), "<svg/>");
    await vi.waitFor(async () => expect((await get("/my-app/b.svg")).status).toBe(200));
  });

  it("serves a file beside the program that a module of the page takes", async () => {
    const file = seed('tile Home = text("a")\napp A caps=[] routes={"/" -> Home} init=[]\n');
    const beside = (name: string) => join(dirname(file), name);
    writeFileSync(
      beside("kumiki.providers.ts"),
      `import imported from "./imported.svg";
import { named } from "./component.mdx";
const byItsUrl = new URL("./by-its-url.svg", import.meta.url).href;
export default { "a.b": () => ({ kind: "ok", value: [imported, named, byItsUrl] }) };`,
    );
    for (const name of ["imported.svg", "by-its-url.svg", "no-one-s.svg"])
      writeFileSync(beside(name), `<svg id="${name}"/>`);
    writeFileSync(beside("component.mdx"), "export const named = 1;");
    const { server, url } = await startBound(file);
    close = () => server.close();
    const statusOf = async (path: string) => (await fetch(new URL(path, url))).status;
    expect(await statusOf("/@kumiki-dev/client.ts")).toBe(200);
    expect(await statusOf("/@kumiki-dev/providers.ts")).toBe(200);
    expect(await statusOf("/kumiki.providers.ts")).toBe(200);
    expect(await statusOf("/component.mdx")).toBe(200);
    expect(await statusOf("/imported.svg")).toBe(200);
    expect(await statusOf("/by-its-url.svg")).toBe(200);
    expect(await statusOf("/no-one-s.svg")).toBe(404);
  });

  it("substitutes __KUMIKI_TARGET__ with the absolute path in the dev client", async () => {
    await start();
    const res = await fetch(new URL("/@kumiki-dev/client.ts", baseUrl));
    expect(res.status).toBe(200);
    const code = await res.text();
    expect(code).not.toContain("__KUMIKI_TARGET__");
    expect(code).toMatch(/app\.kumiki/);
  });

  it("serves every dev module the dev client imports", async () => {
    await start();
    const client = await (await fetch(new URL("/@kumiki-dev/client.ts", baseUrl))).text();
    const imports = Array.from(client.matchAll(/from\s*"(\/@kumiki-dev\/[^"]+)"/g), (m) => m[1]);
    expect(imports).toEqual(
      expect.arrayContaining([
        "/@kumiki-dev/episode-post.ts",
        "/@kumiki-dev/hot-swap.ts",
        "/@kumiki-dev/panel.ts",
      ]),
    );
    for (const path of imports) {
      expect((await fetch(new URL(path ?? "", baseUrl))).status, path).toBe(200);
    }
  });

  it("puts a project path holding `$$` or `$&` into the dev client as written", async () => {
    const dir = join(tempDir(), "a$$b$&c");
    mkdirSync(dir);
    const file = join(dir, "app.kumiki");
    copyFileSync(COUNTER, file);
    const { server, url } = await startBound(file);
    close = () => server.close();
    const res = await fetch(new URL("/@kumiki-dev/client.ts", url));
    // Read as a pattern, the path names a directory that does not exist and the import fails.
    expect(res.status).toBe(200);
    const code = await res.text();
    expect(code).not.toContain("__KUMIKI_TARGET__");
    expect(code).toContain('import InitialApp from "/app.kumiki?import"');
  });

  it("reads a capability manifest at the project root, as check does", {
    timeout: 60_000,
  }, async () => {
    const projectRoot = tempDir();
    mkdirSync(join(projectRoot, "src"), { recursive: true });
    writeFileSync(join(projectRoot, "package.json"), JSON.stringify({ name: "p" }));
    writeFileSync(
      join(projectRoot, "kumiki.caps.json"),
      JSON.stringify({ capabilities: ["telemetry.track"] }),
    );
    const file = join(projectRoot, "src", "app.kumiki");
    writeFileSync(
      file,
      `slot sent : Int = 0
effect track cap=telemetry.track in={name: Text} out=Unit
reducer fire on=ui.click(B) do= emit track({name: "x"})
tile B = button(text="b")
tile App = column(B, text(sent.show))
app A caps=[telemetry.track] routes={"/" -> App, "/404" -> App} init=[]
`,
    );
    expect(runCli(["check", file]).code).toBe(0);

    const { server, url } = await startBound(file);
    close = () => server.close();
    const res = await fetch(new URL("/app.kumiki?import", url));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("export default App;");
  });

  it("appends one JSONL line per /__kumiki/episode POST when --episode-log is set", async () => {
    const logFile = join(tmpRoot, "episodes.jsonl");
    await start({ episodeLog: logFile });

    const ep1 = {
      id: "ep_aaa",
      trigger: { kind: "ui.click", ts: 1 },
      steps: [],
      status: "completed",
    };
    const ep2 = {
      id: "ep_bbb",
      trigger: { kind: "ui.click", ts: 2 },
      steps: [],
      status: "completed",
    };

    expect((await postEpisode(JSON.stringify(ep1))).status).toBe(204);
    expect((await postEpisode(JSON.stringify(ep2))).status).toBe(204);

    expect(existsSync(logFile)).toBe(true);
    const lines = readFileSync(logFile, "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] as string)).toMatchObject({ id: "ep_aaa" });
    expect(JSON.parse(lines[1] as string)).toMatchObject({ id: "ep_bbb" });
  });

  it("discards POSTs to /__kumiki/episode silently when --episode-log is unset", async () => {
    await start();
    const res = await postEpisode(JSON.stringify({ id: "ep_xxx" }));
    expect(res.status).toBe(204);
  });

  it.each([
    ["another site's page", { origin: "https://example.com" }],
    ["a page without an origin of its own", { origin: "null" }],
    ["another port of this machine", { origin: "http://localhost:1" }],
    ["a page the browser calls cross-site", { "sec-fetch-site": "cross-site" }],
    ["a page the browser calls same-site", { "sec-fetch-site": "same-site" }],
  ])("refuses an episode from %s and writes nothing", async (_, headers) => {
    const logFile = join(tmpRoot, "episodes.jsonl");
    await start({ episodeLog: logFile });
    expect((await postEpisode('{"id":"ep_1"}', headers)).status).toBe(403);
    expect(existsSync(logFile)).toBe(false);
  });

  it("takes an episode from its own page, at the address of the request or behind a proxy", async () => {
    const logFile = join(tmpRoot, "episodes.jsonl");
    await start({ episodeLog: logFile });
    expect((await postEpisode('{"id":"ep_1"}', { origin: new URL(baseUrl).origin })).status).toBe(
      204,
    );
    const proxied = { origin: "https://dev.example.com", "sec-fetch-site": "same-origin" };
    expect((await postEpisode('{"id":"ep_2"}', proxied)).status).toBe(204);
    expect(readFileSync(logFile, "utf8")).toBe('{"id":"ep_1"}\n{"id":"ep_2"}\n');
  });

  it("writes an episode as one line however the request spells it", async () => {
    const logFile = join(tmpRoot, "episodes.jsonl");
    await start({ episodeLog: logFile });
    expect((await postEpisode('{\n  "id":\n  "ep_1"\n}')).status).toBe(204);
    expect(readFileSync(logFile, "utf8")).toBe('{"id":"ep_1"}\n');
  });

  it("rejects non-POST requests to /__kumiki/episode with 405", async () => {
    await start();
    const res = await fetch(new URL("/__kumiki/episode", baseUrl));
    expect(res.status).toBe(405);
  });

  it("returns 400 with an error body on /__kumiki/episode POSTs that are not valid JSON", async () => {
    const logFile = join(tmpRoot, "episodes.jsonl");
    await start({ episodeLog: logFile });
    const res = await postEpisode("{not valid json");
    expect(res.status).toBe(400);
    const payload = JSON.parse(res.text) as { error: string };
    expect(payload.error).toMatch(/invalid episode JSON/);
    if (existsSync(logFile)) {
      expect(readFileSync(logFile, "utf8")).toBe("");
    }
  });

  it("logs a client abort mid-body on /__kumiki/episode, writes nothing for it, and keeps serving", async () => {
    const logFile = join(tmpRoot, "episodes.jsonl");
    const server = await start({ episodeLog: logFile });
    const logged = vi.spyOn(server.config.logger, "error");
    // A URL writes an IPv6 host in brackets, which connect would look up as a name.
    const socket = connect(bound.port, bound.address);
    await new Promise<void>((resolve) => socket.once("connect", resolve));
    socket.write(
      `POST /__kumiki/episode HTTP/1.1\r\nHost: ${new URL(baseUrl).host}\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{"id":"ep_cut`,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    socket.destroy();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(logged).toHaveBeenCalledWith("[kumiki dev] request stream error: aborted");

    const res = await postEpisode(JSON.stringify({ id: "ep_after" }));
    expect(res.status).toBe(204);
    expect(readFileSync(logFile, "utf8").trim().split("\n")).toEqual(['{"id":"ep_after"}']);
  });

  it("returns 500 when --episode-log points at a path that cannot be written", async () => {
    await start({ episodeLog: tmpRoot });
    const res = await postEpisode(JSON.stringify({ id: "ep_zzz" }));
    expect(res.status).toBe(500);
    const payload = JSON.parse(res.text) as { error: string };
    expect(payload.error).toMatch(/failed to append episode log/);
  });

  it("serves the app under --base, with its client, its app and its episode log below it", async () => {
    const logFile = join(tmpRoot, "episodes.jsonl");
    await start({ base: "/my-app/", episodeLog: logFile });
    const under = new URL("/my-app/", baseUrl);
    const html = await (await fetch(under)).text();
    const page = new DOMParser().parseFromString(html, "text/html");
    const client = page
      .querySelector<HTMLScriptElement>('script[src*="kumiki-dev"]')
      ?.getAttribute("src");
    expect(client).toBe("/my-app/@kumiki-dev/client.ts");
    expect(page.querySelector("base")?.getAttribute("href")).toBe("/my-app/");
    const code = await (await fetch(new URL(client ?? "", baseUrl))).text();
    const appUrl = /from "([^"]*app\.kumiki[^"]*)"/.exec(code)?.[1] ?? "";
    expect(appUrl.startsWith("/my-app/")).toBe(true);
    expect(await (await fetch(new URL(appUrl, baseUrl))).text()).toContain('base: "/my-app/"');

    const posted = await postEpisode('{"id":"ep_1"}', {}, under.href);
    expect(posted.status).toBe(204);
    expect(readFileSync(logFile, "utf8")).toBe('{"id":"ep_1"}\n');
  });

  it("compiles the app with a key of each slot's type, which a hot update compares", async () => {
    const server = await start();
    const { default: served } = (await server.ssrLoadModule(COUNTER)) as { default: AppShape };
    expect(served.slots.count?.typeKey).toBeTypeOf("string");
  });

  it("serves a program in several files, and what the client imports is its one app", async () => {
    const program = seedFiles({
      "app.kumiki": 'app A caps=[] routes={"/" -> App, "/404" -> App} init=[]\n',
      "count/slots.kumiki": "slot count : Int = 0\n",
      "count/tiles.kumiki": "tile App = text(count)\n",
    });
    const { server, url } = await startBound(program);
    close = () => server.close();
    const client = await (await fetch(new URL("/@kumiki-dev/client.ts", url))).text();
    const imported = /import\s+\w+\s+from\s*"([^"]+\.kumiki[^"]*)"/.exec(client)?.[1];
    if (imported === undefined) throw new Error(`the dev client imports no program:\n${client}`);
    expect((await fetch(new URL(imported, url))).status).toBe(200);
    const { default: served } = (await server.ssrLoadModule(imported)) as { default: AppShape };
    expect(Object.keys(served.slots)).toEqual(["count"]);
  });

  it("propagates --strict-a11y to the kumiki vite plugin so a11y violations fail compile", async () => {
    const dir = mkdtempSync(join(tmpRoot, "a11y-"));
    const file = join(dir, "bad.kumiki");
    writeFileSync(
      file,
      `tile App = button()
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`,
    );
    try {
      const { server, url } = await startBound(file, { strictA11y: true });
      baseUrl = url;
      close = () => server.close();
      await expect(server.transformRequest(file)).rejects.toThrow(/E0701/);
    } finally {
      try {
        unlinkSync(file);
      } catch {
        /* best-effort */
      }
    }
  });
});

// The runtime keeps module-level state, so the page works only if what the dev client imports of it
// and what the app does are of one copy.
describe("the runtime kumiki dev serves", () => {
  const RUNTIME = "@kumikijs/runtime";
  /** What the dev client imports, and the two entry points a compiled app does. */
  const ENTRIES = [RUNTIME, `${RUNTIME}/parts`, `${RUNTIME}/stdlib`] as const;
  /** A literal of the runtime's core, so each module that has it is a copy of the core. */
  const CORE_MARK = "__kumikiRenderPanic__";
  const requireHere = createRequire(import.meta.url);
  // Resolved per describe, not at collection, so a runtime that stops resolving fails these
  // cases alone rather than the whole file.
  let pluginRuntime: string[];
  beforeAll(() => {
    pluginRuntime = runtimeFrom(dirname(requireHere.resolve("@kumikijs/vite")));
  });
  /** The workspace links the runtime into this package, so a project here resolves the link. */
  const WORKSPACE_TMP = resolve(import.meta.dirname, "../test-tmp");

  const APP = `slot n : Int = 0
reducer inc on=ui.click(B) do= n := n + 1
tile B = button(text="+")
tile App = column(B, text(n.show))
app A caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

  const cleanups: (() => Promise<void> | void)[] = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  function workspaceDir(): string {
    mkdirSync(WORKSPACE_TMP, { recursive: true });
    return tempDir(WORKSPACE_TMP);
  }

  function project(where: "tmp" | "workspace" = "tmp"): string {
    const dir = where === "tmp" ? tempDir() : workspaceDir();
    writeFileSync(join(dir, "app.kumiki"), APP);
    return dir;
  }

  /** The files that {@link ENTRIES} are to a module in `dir`. */
  function runtimeFrom(dir: string): string[] {
    const { resolve: resolveFrom } = createRequire(join(dir, "package.json"));
    return ENTRIES.map((entry) => normalizePath(resolveFrom(entry)));
  }

  /** Asked of the directories, not of `require`: the runner's `NODE_PATH` is not read by Vite. */
  function runtimeAbove(dir: string): boolean {
    for (let d = dir; ; d = dirname(d)) {
      if (existsSync(join(d, "node_modules", RUNTIME))) return true;
      if (dirname(d) === d) return false;
    }
  }

  async function serve(dir: string) {
    const warnings: string[] = [];
    const warn = vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
      warnings.push(args.join(" "));
    });
    let started: Awaited<ReturnType<typeof startBound>>;
    try {
      started = await startBound(join(dir, "app.kumiki"));
    } finally {
      warn.mockRestore();
    }
    cleanups.push(() => started.server.close());
    return { ...started, warned: warnings.join("\n") };
  }

  /**
   * Requests the client and every module it imports, as a browser would, and answers the files they
   * are served from, the pre-bundle of each entry point of the runtime that has one, and how many
   * of the modules have the runtime's core.
   */
  async function loadPage(server: ViteDevServer, url: string) {
    const { moduleGraph, depsOptimizer } = server.environments.client;
    const loaded = new Map<string, { file: string | null; code: string }>();
    const load = async (path: string): Promise<void> => {
      if (loaded.has(path)) return;
      const res = await fetch(new URL(path, url));
      expect(res.status, path).toBe(200);
      const module = await moduleGraph.getModuleByUrl(path);
      loaded.set(path, { file: module?.file ?? null, code: await res.text() });
      for (const { url: imported } of module?.importedModules ?? []) {
        // As the page asks for a module whose name is not a script's: without it, it is the text.
        await load(imported.endsWith(".kumiki") ? `${imported}?import` : imported);
      }
    };
    await load("/@kumiki-dev/client.ts");

    const meta = depsOptimizer?.metadata;
    expect(meta, "the client environment has a deps optimizer").toBeDefined();
    const modules = [...loaded.values()];
    return {
      files: modules.map(({ file }) => file),
      prebundles: ENTRIES.map((entry) => meta?.optimized[entry] ?? meta?.discovered[entry]),
      cores: modules.filter(({ code }) => code.includes(CORE_MARK)).length,
    };
  }

  it("serves the plugin's runtime, once, where the project installed one of an older release", async () => {
    const dir = project();
    const installed = join(dir, "node_modules", "@kumikijs", "runtime");
    mkdirSync(installed, { recursive: true });
    writeFileSync(
      join(installed, "package.json"),
      JSON.stringify({ name: RUNTIME, type: "module", exports: { ".": "./index.js" } }),
    );
    writeFileSync(join(installed, "index.js"), "export const mount = undefined;\n");

    const { server, url } = await serve(dir);
    const page = await loadPage(server, url);
    expect(page.cores).toBe(1);
    expect(page.files).toEqual(expect.arrayContaining(pluginRuntime));
  });

  it("serves the plugin's runtime, without a warning, where the root cannot resolve one", async () => {
    const dir = project();
    expect(runtimeAbove(dir), "a directory above the OS temp dir holds @kumikijs/runtime").toBe(
      false,
    );

    const { server, url, warned } = await serve(dir);
    expect(warned).not.toContain("Failed to resolve dependency");

    const page = await loadPage(server, url);
    expect(page.cores).toBe(1);
    expect(page.files).toEqual(expect.arrayContaining(pluginRuntime));
    expect(page.prebundles).toEqual(ENTRIES.map(() => undefined));
  });

  it("pre-bundles the runtime the project installed, once, for the client and the app", async () => {
    const dir = project();
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "p", private: true }));
    const installed = join(dir, "node_modules", "@kumikijs", "runtime");
    const dist = dirname(requireHere.resolve(`${RUNTIME}/bundle`));
    cpSync(dist, join(installed, "dist"), { recursive: true });
    const exports = {
      ".": "./dist/index.js",
      "./parts": "./dist/parts.js",
      "./stdlib": "./dist/stdlib.js",
    };
    writeFileSync(
      join(installed, "package.json"),
      JSON.stringify({ name: RUNTIME, type: "module", exports }),
    );
    const own = runtimeFrom(dir);
    expect(own).not.toEqual(pluginRuntime);

    const { server, url } = await serve(dir);
    const page = await loadPage(server, url);
    expect(page.cores).toBe(1);
    expect(page.prebundles.map((prebundle) => prebundle?.src)).toEqual(own);
    expect(page.files).toEqual(
      expect.arrayContaining(page.prebundles.map((prebundle) => prebundle?.file)),
    );
  });

  it("does not pre-bundle a runtime linked from the workspace, and serves its source once, for the client and the app", async () => {
    // Vite serves a linked package from its source.
    const dir = project("workspace");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "p", private: true }));
    const linked = runtimeFrom(dir);
    // So this case cannot tell the link's answer from the plugin's: what it pins is the pre-bundle.
    expect(linked, "the workspace link is the plugin's own copy").toEqual(pluginRuntime);

    const { server, url } = await serve(dir);
    const page = await loadPage(server, url);
    expect(page.cores).toBe(1);
    expect(page.files).toEqual(expect.arrayContaining(linked));
    expect(page.prebundles).toEqual(ENTRIES.map(() => undefined));
  });

  it("compiles the app once where the project's vite.config has the plugin too, by its options but those the dev server decides", async () => {
    const dir = project("workspace");
    writeFileSync(
      join(dir, "vite.config.mjs"),
      `import { kumiki } from "@kumikijs/vite";
export default { plugins: [kumiki({ types: true, bundle: true, base: "/pages/" })] };
`,
    );

    const { server, url } = await serve(dir);
    const page = await loadPage(server, url);
    expect(page.cores).toBe(1);
    expect(existsSync(join(dir, "app.kumiki.gen.ts"))).toBe(true);

    const app = await (await fetch(new URL("/app.kumiki?import", url))).text();
    expect(app).toContain("typeKey");
    expect(app).not.toContain("/pages/");
  });
});

const DISPATCH_TIMEOUT_MS = 30_000;

describe("kumiki dev — CLI dispatch argument parsing", () => {
  it(
    "exits 2 with a usage message when no input file is given",
    () => {
      const { code, out } = runCli(["dev"]);
      expect(code).toBe(2);
      expect(out).toMatch(/kumiki dev <file>/);
    },
    DISPATCH_TIMEOUT_MS,
  );

  it(
    "rejects --port with a non-numeric value",
    () => {
      const { code, out } = runCli(["dev", "fake.kumiki", "--port", "abc"]);
      expect(code).toBe(2);
      expect(out).toMatch(/invalid --port 'abc'/);
    },
    DISPATCH_TIMEOUT_MS,
  );

  it(
    "rejects --port outside the valid range",
    () => {
      const { code, out } = runCli(["dev", "fake.kumiki", "--port", "70000"]);
      expect(code).toBe(2);
      expect(out).toMatch(/invalid --port '70000'/);
    },
    DISPATCH_TIMEOUT_MS,
  );

  it(
    "rejects --episode-log when its value is missing (next token starts with --)",
    () => {
      const { code, out } = runCli(["dev", "fake.kumiki", "--episode-log", "--strict-a11y"]);
      expect(code).toBe(2);
      expect(out).toMatch(/Usage: kumiki dev/);
    },
    DISPATCH_TIMEOUT_MS,
  );

  it(
    "rejects --episode-log when it is the last argument",
    () => {
      const { code, out } = runCli(["dev", "fake.kumiki", "--episode-log"]);
      expect(code).toBe(2);
      expect(out).toMatch(/Usage: kumiki dev/);
    },
    DISPATCH_TIMEOUT_MS,
  );

  it(
    "starts the server when the arguments are valid",
    async () => {
      // `--port 0` takes any free port; only a non-zero port is strict.
      const dev = spawnCli(["dev", COUNTER, "--port", "0"]);
      try {
        await waitFor(
          dev,
          () => /kumiki dev — http:\/\/\S+/.test(dev.stdout),
          "the listening banner",
        );
      } finally {
        await dev.stop();
      }
    },
    SPAWN.timeout,
  );
});
