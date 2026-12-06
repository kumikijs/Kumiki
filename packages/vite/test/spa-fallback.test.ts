import { mkdirSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import {
  type Connect,
  createServer,
  type InlineConfig,
  type Plugin,
  type PluginOption,
  preview,
} from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kumiki } from "../src/index.ts";
import { scratchRoot } from "./helpers/scratch.ts";

const TMP = scratchRoot(import.meta.url);

const page = (id: string): string =>
  `<!doctype html><html><body><div id="${id}"></div></body></html>`;

type Kind = "dev" | "preview";
type Setup = { appType?: "spa" | "mpa" | "custom"; base?: string; plugins: PluginOption[] };
type Origin = { host: string; port: number };
/** A response's status, which page its body is, and the URL the echo handler was given. */
type Reply = { status: number; page?: "entry" | "other"; echoed?: string };

let site: string | undefined;
/** The project every server serves: its root and build output each hold `index.html` and `other.html`. */
function siteRoot(): string {
  if (site) return site;
  site = join(TMP, "site");
  for (const dir of [site, join(site, "dist")]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.html"), page("entry"));
    writeFileSync(join(dir, "other.html"), page("other"));
  }
  return site;
}

const echo: Connect.NextHandleFunction = (req, res) => {
  res.end(`<p data-url="${req.url}"></p>`);
};

/** Answers whatever reaches it with the URL it was given, after Vite's middlewares and the plugin's. */
const echoUrl: Plugin = {
  name: "echo-url",
  configureServer: (server) => () => server.middlewares.use(echo),
  configurePreviewServer: (server) => () => server.middlewares.use(echo),
};

const decodeOrThrow: Connect.NextHandleFunction = (req, _res, next) => {
  if (req.url?.startsWith("/items/boom")) throw new Error("boom");
  decodeURIComponent(req.url ?? "/");
  next();
};

/** Throws on a path that does not decode, ahead of Vite's own middlewares, as Vite did before 7.1.8. */
const throwsOnUndecodable: Plugin = {
  name: "throws-on-undecodable",
  configureServer: (server) => {
    server.middlewares.use(decodeOrThrow);
  },
  configurePreviewServer: (server) => {
    server.middlewares.use(decodeOrThrow);
  },
};

async function serve(
  kind: Kind,
  setup: Setup,
): Promise<{ origin: Origin; close: () => Promise<void> }> {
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
    const { port } = server.httpServer.address() as AddressInfo;
    return { origin: { host: "127.0.0.1", port }, close: () => server.close() };
  }
  const vite = await createServer({
    ...config,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  const http = createHttpServer(vite.middlewares);
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const { port } = http.address() as AddressInfo;
  const close = async () => {
    await new Promise<void>((resolve) => http.close(() => resolve()));
    await vite.close();
  };
  return { origin: { host: "127.0.0.1", port }, close };
}

/** A running server of `kind` for each setup, started before the block's tests and closed after. */
function servers<K extends string>(kind: Kind, setups: Record<K, Setup>): Record<K, Origin> {
  const origins = {} as Record<K, Origin>;
  const closers: Array<() => Promise<void>> = [];
  beforeAll(async () => {
    for (const [name, setup] of Object.entries(setups) as Array<[K, Setup]>) {
      const { origin, close } = await serve(kind, setup);
      origins[name] = origin;
      closers.push(close);
    }
  }, 60_000);
  afterAll(async () => {
    await Promise.all(closers.map((close) => close()));
  }, 60_000);
  return origins;
}

/** Requests `path` as written: no client in between gets to encode or reject it. */
function fetchRaw(
  { host, port }: Origin,
  path: string,
  { method = "GET", accept }: { method?: string; accept?: string | null } = {},
): Promise<Reply> {
  const headers = accept === null ? {} : { accept: accept ?? "text/html" };
  return new Promise((resolve, reject) => {
    const req = request({ host, port, path, method, headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        body += chunk;
      });
      res.on("end", () => {
        const which = body.match(/<div id="(entry|other)">/)?.[1] as Reply["page"];
        const echoed = body.match(/<p data-url="([^"]*)">/)?.[1];
        resolve({
          status: res.statusCode ?? 0,
          ...(which ? { page: which } : {}),
          ...(echoed ? { echoed } : {}),
        });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

const UNDECODABLE = [
  { name: "a stray `%`", path: "/items/100%" },
  { name: "a `%` before non-hex digits", path: "/items/%zz" },
  { name: "a truncated escape", path: "/items/%E0%A4%A" },
  { name: "bytes that are not UTF-8", path: "/items/%FF" },
  { name: "an incomplete UTF-8 sequence", path: "/items/%E0%A4" },
  { name: "a stray `%` before a query", path: "/items/100%?tab=1" },
];

const PAGE_LOADS = [
  { name: "no `Accept`", accept: null },
  { name: "`Accept: */*`", accept: "*/*" },
  {
    name: "a browser's `Accept`",
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  },
];

const AS_VITE_ANSWERS = [
  {
    name: "a request that does not accept HTML",
    init: { accept: "application/json" },
    alone: "spaAlone",
    withPlugin: "spa",
  },
  { name: "a POST", init: { method: "POST" }, alone: "spaAlone", withPlugin: "spa" },
  { name: "a multi-page app's page load", init: {}, alone: "mpaAlone", withPlugin: "mpa" },
] as const;

describe.each(["dev", "preview"] as const)("the %s server", (kind) => {
  const at = servers(kind, {
    spa: { plugins: [kumiki()] },
    spaBase: { base: "/app/", plugins: [kumiki()] },
    spaAlone: { plugins: [] },
    mpa: { appType: "mpa", plugins: [kumiki()] },
    mpaAlone: { appType: "mpa", plugins: [] },
    custom: { appType: "custom", plugins: [kumiki(), echoUrl] },
    customAlone: { appType: "custom", plugins: [echoUrl] },
    throwing: { plugins: [throwsOnUndecodable, kumiki()] },
    throwingAlone: { plugins: [throwsOnUndecodable] },
  });

  describe("of a single-page app", () => {
    it.each(UNDECODABLE)("serves the entry for a path with $name", async ({ path }) => {
      expect(await fetchRaw(at.spa, path)).toEqual({ status: 200, page: "entry" });
    });

    it.each(PAGE_LOADS)("serves the entry for a page load with $name", async ({ accept }) => {
      expect(await fetchRaw(at.spa, "/items/100%", { accept })).toEqual({
        status: 200,
        page: "entry",
      });
    });

    it("serves the entry for such a path under a `base`", async () => {
      expect(await fetchRaw(at.spaBase, "/app/items/100%")).toEqual({
        status: 200,
        page: "entry",
      });
    });

    it("answers a HEAD for such a path as it answers the GET", async () => {
      expect((await fetchRaw(at.spa, "/items/100%", { method: "HEAD" })).status).toBe(200);
    });

    it("serves the entry for a path that decodes, as Vite does", async () => {
      expect(await fetchRaw(at.spa, "/items/100%25")).toEqual({ status: 200, page: "entry" });
    });

    it("leaves a page that Vite's fallback found to that page", async () => {
      expect(await fetchRaw(at.spa, "/other")).toEqual({ status: 200, page: "other" });
    });
  });

  it.each(
    AS_VITE_ANSWERS,
  )("answers $name for an undecodable path exactly as Vite does without the plugin", async ({
    init,
    alone,
    withPlugin,
  }) => {
    const expected = await fetchRaw(at[alone], "/items/100%", init);
    expect(expected.page).toBeUndefined();
    expect(await fetchRaw(at[withPlugin], "/items/100%", init)).toEqual(expected);
  });

  it("passes a custom app's undecodable path on as it came", async () => {
    const expected = await fetchRaw(at.customAlone, "/items/100%");
    expect(expected).toEqual({ status: 200, echoed: "/items/100%" });
    expect(await fetchRaw(at.custom, "/items/100%")).toEqual(expected);
  });

  describe("behind a middleware that throws on a path that does not decode", () => {
    it.each(UNDECODABLE)("serves the entry for a path with $name", async ({ path }) => {
      expect((await fetchRaw(at.throwingAlone, path)).page).toBeUndefined();
      expect(await fetchRaw(at.throwing, path)).toEqual({ status: 200, page: "entry" });
    });

    it.each([
      {
        name: "the error of a request that does not accept HTML",
        path: "/items/100%",
        init: { accept: "application/json" },
      },
      { name: "an error that is not a decoding error", path: "/items/boom%", init: {} },
    ])("leaves $name on its path", async ({ path, init }) => {
      const expected = await fetchRaw(at.throwingAlone, path, init);
      expect(expected.page).toBeUndefined();
      expect(await fetchRaw(at.throwing, path, init)).toEqual(expected);
    });
  });
});
