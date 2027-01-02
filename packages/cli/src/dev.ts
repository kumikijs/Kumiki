import { appendFileSync, existsSync, readFileSync } from "node:fs";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { type Program, parseSource } from "@kumikijs/compiler";
import {
  type CapabilityLookup,
  readProgram,
  resolveCapabilityManifest,
  resolveProvidersFile,
} from "@kumikijs/compiler/node";
import type { PageMeta } from "@kumikijs/runtime/head-html";
import type { Connect, Plugin, ViteDevServer } from "vite";
import { formatDiagnostic } from "./diagnostic.ts";
import { headLines, htmlTag, metaOf } from "./page-html.ts";
import { providerProblems, providersSource } from "./providers.ts";
import { fileLeftOut, publicDirOf } from "./public-files.ts";
import { messageOf } from "./text.ts";

/** The URL of a file that a module takes by its own, as a build reads it too. */
const URL_BY_MODULE = /\bnew\s+URL\(\s*(["'`])([^"'`]+)\1\s*,\s*import\.meta\.url\s*,?\s*\)/g;

/** Whether the page has the file at `path` by its modules: one is made of it, or has its URL. */
function isOfModules({ environments: { client } }: ViteDevServer, path: string): boolean {
  const { moduleGraph } = client;
  if (moduleGraph.getModulesByFile(path.replaceAll("\\", "/"))) return true;
  return [...moduleGraph.idToModuleMap.values()].some(
    ({ file, transformResult }) =>
      file !== null &&
      [...(transformResult?.code ?? "").matchAll(URL_BY_MODULE)].some(
        ([, , url = ""]) => resolvePath(dirname(file), url) === resolvePath(path),
      ),
  );
}

export type DevCmdOptions = {
  /** TCP port to bind; defaults to Vite's 5173. `0` picks an ephemeral port. */
  port?: number;
  /** The path to serve the app under, with a slash at both ends. Default: the root of the origin. */
  base?: string;
  /**
   * Absolute path to append every Episode to, one JSON per line, in the order their triggers began,
   * as `kumiki run` does; an episode begun after one that still waits is appended once that one is.
   */
  episodeLog?: string;
  /** Promote a11y warnings (E07xx) to compile errors via @kumikijs/vite. */
  strictA11y?: boolean;
  /** Whether the page has the panel. Default: it has. The overlay of errors is there either way. */
  panel?: boolean;
};

const VIRTUAL_CLIENT_ID = "/@kumiki-dev/client.ts";
const VIRTUAL_PANEL_ID = "/@kumiki-dev/panel.ts";
const VIRTUAL_POST_ID = "/@kumiki-dev/episode-post.ts";
const VIRTUAL_SWAP_ID = "/@kumiki-dev/hot-swap.ts";
const VIRTUAL_PROVIDERS_ID = "/@kumiki-dev/providers.ts";
const EPISODE_ENDPOINT = "__kumiki/episode";

export async function startDevServer(
  kumikiPath: string,
  opts: DevCmdOptions = {},
): Promise<{ server: ViteDevServer; url: string }> {
  const targetAbs = resolvePath(process.cwd(), kumikiPath);
  const root = dirname(targetAbs);
  const providersFile = resolveProvidersFile(targetAbs);
  const port = opts.port ?? 5173;
  const base = opts.base ?? "/";

  // Loaded here, so what imports the CLI's index for anything but a dev server never loads Vite.
  const [{ createServer }, { kumiki: kumikiVitePlugin }] = await Promise.all([
    import("vite"),
    import("@kumikijs/vite"),
  ]);
  const server = await createServer({
    root,
    base,
    publicDir: publicDirOf(targetAbs),
    appType: "custom",
    server: {
      port,
      strictPort: port !== 0,
      // Without it a save is not seen that comes within 50 ms of another, as the edits of a tool do.
      watch: { awaitWriteFinish: { stabilityThreshold: 20, pollInterval: 5 } },
      fs: {
        allow: [
          root,
          findMonorepoRoot(root),
          ...(providersFile === null ? [] : [dirname(providersFile)]),
        ],
      },
    },
    plugins: [
      kumikiVitePlugin({
        bundle: false,
        slotTypeKeys: true,
        base,
        ...(opts.strictA11y ? { strictA11y: true } : {}),
      }),
      kumikiDevPlugin({
        targetAbs,
        panel: opts.panel ?? true,
        ...(opts.episodeLog !== undefined ? { episodeLog: opts.episodeLog } : {}),
      }),
    ],
    // Suppress Vite's own banner — devCmd prints its own.
    logLevel: "warn",
  });

  await server.listen();

  const address = server.httpServer?.address();
  const boundPort = address && typeof address === "object" ? address.port : port;
  const url = `http://localhost:${boundPort}${base}`;
  return { server, url };
}

export async function devCmd(kumikiPath: string, opts: DevCmdOptions = {}): Promise<void> {
  const { server, url } = await startDevServer(kumikiPath, opts);
  console.log(`kumiki dev — ${url}`);
  if (opts.episodeLog) console.log(`  recording episodes to ${opts.episodeLog}`);
  if (opts.strictA11y) console.log("  strict a11y on");

  await new Promise<void>((resolveDone) => {
    const stop = async () => {
      try {
        await server.close();
      } finally {
        resolveDone();
      }
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}

type InternalOptions = {
  targetAbs: string;
  panel: boolean;
  episodeLog?: string;
};

/**
 * Whether a page of another site sent the request, which a browser lets any page do to `localhost`.
 * `Sec-Fetch-Site` holds behind a proxy that rewrites `Host`; a browser leaves it out on plain HTTP
 * to another machine, where `Origin` says it. A client that is no browser sends neither.
 */
function isCrossSite(headers: IncomingHttpHeaders): boolean {
  const site = headers["sec-fetch-site"];
  if (site !== undefined) return site !== "same-origin";
  const { origin, host } = headers;
  if (origin === undefined) return false;
  return !URL.canParse(origin) || new URL(origin).host !== host;
}

function kumikiDevPlugin(opts: InternalOptions): Plugin {
  const devSrcDir = dirname(fileURLToPath(import.meta.url));
  const clientTemplate = readFileSync(join(devSrcDir, "dev", "client.ts"), "utf8");
  const panelSource = readFileSync(join(devSrcDir, "dev", "panel.ts"), "utf8");
  const postSource = readFileSync(join(devSrcDir, "dev", "episode-post.ts"), "utf8");
  const swapSource = readFileSync(join(devSrcDir, "dev", "hot-swap.ts"), "utf8");

  const targetUrl = opts.targetAbs.replace(/\\/g, "/");
  // A replacer, so a `$$` or `$&` in the path is inserted as written rather than read as a pattern.
  const clientSource = clientTemplate
    .replaceAll("__KUMIKI_PANEL__", opts.panel ? "on" : "off")
    .replaceAll("__KUMIKI_TARGET__", () => targetUrl);

  return {
    name: "kumiki-dev-internal",
    enforce: "post",

    configureServer(server) {
      const isPageLoad = (req: IncomingMessage) =>
        req.headers.accept?.includes("text/html") ?? false;
      const sendPage: Connect.NextHandleFunction = async (req, res, next) => {
        try {
          for (const line of await providerWarnings(opts.targetAbs)) {
            server.config.logger.warnOnce(line);
          }
          const page = await server.transformIndexHtml(
            "/index.html",
            INDEX_HTML,
            req.originalUrl ?? req.url,
          );
          // Put in once Vite is done: it writes its base into a URL that it finds in the page,
          // and a build leaves the program's as they are.
          const meta = metaNow(opts.targetAbs);
          const html = page
            .replace(HTML_TAG, () => htmlTag(meta))
            .replace(TITLE_TAG, () => headLines(meta, UNTITLED));
          res.setHeader("Content-Type", "text/html");
          res.statusCode = 200;
          res.end(html);
        } catch (e) {
          next(e as Error);
        }
      };

      // The page is made with the providers or without them, so it is loaded again when one of the
      // files that may hold them comes or goes. Vite follows the text of the one there is.
      let providersFile = resolveProvidersFile(opts.targetAbs);
      const reloadForProviders = () => {
        const file = resolveProvidersFile(opts.targetAbs);
        if (file === providersFile) return;
        providersFile = file;
        const { client } = server.environments;
        const module = client.moduleGraph.getModuleById(VIRTUAL_PROVIDERS_ID);
        if (module) client.moduleGraph.invalidateModule(module);
        client.hot.send({ type: "full-reload" });
      };
      server.watcher.on("add", reloadForProviders).on("unlink", reloadForProviders);

      // Ahead of Vite, which serves every file under its root.
      server.middlewares.use((req, res, next) => {
        const root = dirname(opts.targetAbs);
        const name = fileLeftOut(req.url ?? "/", root, server.config.base);
        if (name === null || isOfModules(server, join(root, name))) return next();
        if (isPageLoad(req)) return sendPage(req, res, next);
        server.config.logger.warnOnce(
          `[kumiki dev] /${name} is not in public/, so the page does not get it, as it does not from a build`,
        );
        res.statusCode = 404;
        res.end();
      });

      // Ahead of the middleware by which Vite takes the base off a request.
      server.middlewares.use(`${server.config.base}${EPISODE_ENDPOINT}`, (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end();
          return;
        }
        if (isCrossSite(req.headers)) {
          res.statusCode = 403;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        const fail = (status: number, message: string) => {
          server.config.logger.error(`[kumiki dev] ${message}`);
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: message }));
        };
        req.on("error", (e) => fail(400, `request stream error: ${e.message}`));
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8").trim();
          if (body.length === 0) {
            res.statusCode = 204;
            res.end();
            return;
          }
          let episode: unknown;
          try {
            episode = JSON.parse(body);
          } catch (e) {
            fail(400, `invalid episode JSON: ${messageOf(e)}`);
            return;
          }
          if (opts.episodeLog) {
            try {
              appendFileSync(opts.episodeLog, `${JSON.stringify(episode)}\n`);
            } catch (e) {
              fail(500, `failed to append episode log: ${messageOf(e)}`);
              return;
            }
          }
          res.statusCode = 204;
          res.end();
        });
      });

      return () => {
        server.middlewares.use((req, res, next) => {
          if (req.method !== "GET") return next();
          const url = req.url ?? "/";
          // A page load at any other path is one of the app's routes, or its `/404` page.
          if (url !== "/" && url !== "/index.html" && !isPageLoad(req)) return next();
          return sendPage(req, res, next);
        });
      };
    },

    // Not answered here: @kumikijs/vite dedupes `@kumikijs/runtime`, so Vite
    // resolves it from the root — the `.kumiki` file's directory — for any
    // importer, and the plugin answers the client's import as it answers the app's.
    resolveId(id) {
      const served = [
        VIRTUAL_CLIENT_ID,
        VIRTUAL_PANEL_ID,
        VIRTUAL_POST_ID,
        VIRTUAL_SWAP_ID,
        VIRTUAL_PROVIDERS_ID,
      ];
      return served.includes(id) ? id : null;
    },

    load(id) {
      if (id === VIRTUAL_CLIENT_ID) return clientSource;
      if (id === VIRTUAL_PANEL_ID) return panelSource;
      if (id === VIRTUAL_POST_ID) return postSource;
      if (id === VIRTUAL_SWAP_ID) return swapSource;
      if (id === VIRTUAL_PROVIDERS_ID) return providersSource(resolveProvidersFile(opts.targetAbs));
      return null;
    },

    transformIndexHtml(_html, { server }) {
      const base = server?.config.base ?? "/";
      return [
        { tag: "base", attrs: { href: base }, injectTo: "head-prepend" },
        {
          tag: "script",
          attrs: { type: "module", src: `${base}${VIRTUAL_CLIENT_ID.slice(1)}` },
          injectTo: "body",
        },
      ];
    },
  };
}

/** What is to be said of the providers of the program at `path`, once it and its manifest are read. */
async function providerWarnings(path: string): Promise<string[]> {
  let program: Program;
  let registered: CapabilityLookup;
  try {
    ({ program } = parseSource(readProgram(path)));
    registered = resolveCapabilityManifest(path);
  } catch {
    return [];
  }
  const problems = await providerProblems(program, path, registered, { isPage: true });
  return problems.map(formatDiagnostic);
}

/** What the program at `path` says of its page as it is now, which is nothing while it does not parse. */
function metaNow(path: string): PageMeta {
  try {
    return metaOf(parseSource(readProgram(path)).program);
  } catch {
    return {};
  }
}

const UNTITLED = "kumiki dev";
const HTML_TAG = htmlTag({});
const TITLE_TAG = headLines({}, UNTITLED);

const INDEX_HTML = `<!doctype html>
${HTML_TAG}
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    ${TITLE_TAG}
  </head>
  <body>
    <div id="app"></div>
  </body>
</html>
`;

function findMonorepoRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return start;
    dir = parent;
  }
  return start;
}
