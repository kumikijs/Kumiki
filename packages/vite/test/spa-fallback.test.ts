import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createServer, type InlineConfig, type PluginOption, preview } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { kumiki } from "../src/index.ts";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

const page = (id: string): string =>
  `<!doctype html><html><body><div id="${id}"></div></body></html>`;

type Kind = "dev" | "preview";
type Setup = { appType?: "spa" | "mpa"; base?: string; plugins: PluginOption[] };
/** A response's status, and which page its body is: `entry`, `other`, or neither. */
type Reply = { status: number; page?: "entry" | "other" };

/** A project whose root and build output each hold the entry `index.html` and an `other.html`. */
function siteRoot(): string {
  const root = mkdtempSync(join(TMP, "site-"));
  for (const dir of [root, join(root, "dist")]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.html"), page("entry"));
    writeFileSync(join(dir, "other.html"), page("other"));
  }
  return root;
}

const servers: Array<() => Promise<void>> = [];
afterAll(async () => {
  await Promise.all(servers.map((close) => close()));
});

/** A running dev or preview server for `setup`; resolves to its origin. */
async function serve(kind: Kind, setup: Setup): Promise<string> {
  const config: InlineConfig = {
    root: siteRoot(),
    configFile: false,
    logLevel: "silent",
    plugins: setup.plugins,
    ...(setup.appType ? { appType: setup.appType } : {}),
    ...(setup.base ? { base: setup.base } : {}),
  };
  if (kind === "preview") {
    const server = await preview({ ...config, preview: { port: 0, host: "127.0.0.1" } });
    servers.push(() => server.close());
    const { port } = server.httpServer.address() as AddressInfo;
    return `127.0.0.1:${port}`;
  }
  const vite = await createServer({
    ...config,
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  const http = createHttpServer(vite.middlewares);
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  servers.push(async () => {
    await new Promise<void>((resolve) => http.close(() => resolve()));
    await vite.close();
  });
  const { port } = http.address() as AddressInfo;
  return `127.0.0.1:${port}`;
}

/** Requests `path` as written: no client in between gets to encode or reject it. */
function fetchRaw(
  origin: string,
  path: string,
  { method = "GET", accept = "text/html" }: { method?: string; accept?: string } = {},
): Promise<Reply> {
  const [host, port] = origin.split(":");
  return new Promise((resolve, reject) => {
    const req = request({ host, port: Number(port), path, method, headers: { accept } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        body += chunk;
      });
      res.on("end", () => {
        const which = body.match(/<div id="(entry|other)">/)?.[1] as Reply["page"];
        resolve({ status: res.statusCode ?? 0, ...(which ? { page: which } : {}) });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

const UNDECODABLE = [
  ["a stray `%`", "/items/100%"],
  ["a `%` before non-hex digits", "/items/%zz"],
  ["an escape that is not UTF-8", "/items/%E0%A4%A"],
  ["a stray `%` before a query", "/items/100%?tab=1"],
] as const;

describe.each(["dev", "preview"] as const)("the %s server of a single-page app", (kind) => {
  it.each(UNDECODABLE)(
    "serves the entry for a path with %s",
    async (_, path) => {
      const origin = await serve(kind, { plugins: [kumiki()] });
      expect(await fetchRaw(origin, path)).toEqual({ status: 200, page: "entry" });
    },
    60_000,
  );

  it("serves the entry for such a path under a `base`", async () => {
    const origin = await serve(kind, { base: "/app/", plugins: [kumiki()] });
    expect(await fetchRaw(origin, "/app/items/100%")).toEqual({ status: 200, page: "entry" });
  }, 60_000);

  it("answers a HEAD for such a path as it answers the GET", async () => {
    const origin = await serve(kind, { plugins: [kumiki()] });
    expect((await fetchRaw(origin, "/items/100%", { method: "HEAD" })).status).toBe(200);
  }, 60_000);

  it("serves the entry for a path that decodes, as Vite does", async () => {
    const origin = await serve(kind, { plugins: [kumiki()] });
    expect(await fetchRaw(origin, "/items/100%25")).toEqual({ status: 200, page: "entry" });
  }, 60_000);

  it("leaves a page that Vite's fallback found to that page", async () => {
    const origin = await serve(kind, { plugins: [kumiki()] });
    expect(await fetchRaw(origin, "/other")).toEqual({ status: 200, page: "other" });
  }, 60_000);
});

const AS_VITE_ANSWERS = [
  ["a request that does not accept HTML", { accept: "application/json" }, {}],
  ["a POST", { method: "POST" }, {}],
  ["a multi-page app", {}, { appType: "mpa" }],
] as const;

describe.each(["dev", "preview"] as const)("the %s server", (kind) => {
  it.each(AS_VITE_ANSWERS)(
    "answers %s for an undecodable path exactly as Vite does without the plugin",
    async (_, init, setup) => {
      const alone = await serve(kind, { ...setup, plugins: [] });
      const withPlugin = await serve(kind, { ...setup, plugins: [kumiki()] });
      const expected = await fetchRaw(alone, "/items/100%", init);
      expect(expected.page).toBeUndefined();
      expect(await fetchRaw(withPlugin, "/items/100%", init)).toEqual(expected);
    },
    60_000,
  );
});
