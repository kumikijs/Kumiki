import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { once } from "node:events";
import { get } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createLogger, createServer, type PluginOption } from "vite";

/**
 * node:http rather than fetch: the test setup replaces fetch with a fixture-only double. The server
 * listened on the first address its host name resolves to, and the request goes to that address
 * alone: it answers however long a loaded machine takes, where trying each address the name has in
 * turn gives the first only 250ms.
 */
export async function httpGet(url: URL): Promise<{ status: number; body: string }> {
  const { address } = await lookup(url.hostname);
  const target = {
    host: address,
    port: url.port,
    path: `${url.pathname}${url.search}`,
    headers: { host: url.host },
  };
  return new Promise((resolveGet, reject) => {
    get(target, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (chunk: string) => {
        body += chunk;
      });
      res.on("end", () => resolveGet({ status: res.statusCode ?? 0, body }));
    }).on("error", reject);
  });
}

function listeningUrl(child: ReturnType<typeof spawn>): Promise<string> {
  return new Promise((resolveUrl, reject) => {
    let out = "";
    let err = "";
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
      out += chunk;
      const m = /kumiki dev — (http:\/\/\S+)/.exec(out);
      if (m?.[1]) resolveUrl(m[1]);
    });
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
      err += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      reject(new Error(`kumiki dev exited ${code} before listening:\n${out}${err}`));
    });
  });
}

/** Runs `kumiki dev` on `source` with the CLI at `bin`, and stops it once `use` is done. */
export async function withDevServer(
  bin: string,
  source: string,
  use: (url: string) => Promise<void>,
): Promise<void> {
  const child = spawn(process.execPath, [bin, "dev", source, "--port", "0"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    await use(await listeningUrl(child));
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, "exit");
    }
  }
}

/**
 * The modules the page of the project at `root` loads from a cold `vite` dev server, starting at
 * `entry`, with the plugin the project has installed. `warn` is told what the server warns of.
 */
export async function servedModules(
  root: string,
  entry: string,
  warn: (message: string) => void,
): Promise<{ url: string; code: string }[]> {
  const installed = join(root, "node_modules", "@kumikijs", "vite", "dist", "index.js");
  const { kumiki }: { kumiki: () => PluginOption } = await import(pathToFileURL(installed).href);
  const logger = createLogger("silent");
  logger.warn = warn;
  const server = await createServer({
    root,
    configFile: false,
    customLogger: logger,
    plugins: [kumiki()],
    server: { port: 0 },
  });
  try {
    await server.listen();
    const { client } = server.environments;
    const loaded = new Map<string, string>();
    const load = async (url: string): Promise<void> => {
      if (loaded.has(url)) return;
      loaded.set(url, (await client.transformRequest(url))?.code ?? "");
      const module = await client.moduleGraph.getModuleByUrl(url);
      for (const imported of module?.importedModules ?? []) await load(imported.url);
    };
    await load(entry);
    return Array.from(loaded, ([url, code]) => ({ url, code }));
  } finally {
    await server.close();
  }
}
