import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundlePath, resolveCapabilities } from "@kumikijs/compiler/node";
import type * as Runtime from "@kumikijs/runtime";
import type { AppShape, CapabilityProvider, RenderedSnapshot } from "@kumikijs/runtime";
import type { HttpFixture } from "./showcase";

/** The showcase apps the docs build serves as a server render, which their previews hydrate. */
const SERVED_APPS = ["08-ssr-hydration"];

export type ServedPage = { html: string; snapshot: RenderedSnapshot };

const appsDir = fileURLToPath(new URL("../../../packages/examples/apps/", import.meta.url));

/**
 * The fixture as the server pass's `http.get`, answering with the decoded value the client's
 * effect would have produced from the same response.
 */
function fixtureProviders(fixture: HttpFixture): Record<string, CapabilityProvider> {
  return {
    "http.get": (input) => {
      const target = new URL(String((input as { url?: unknown }).url ?? ""), "http://localhost/");
      const request = `GET ${target.pathname}${target.search}`;
      const entry = fixture[request] ?? fixture[`GET ${target.pathname}`];
      const found = Array.isArray(entry) ? entry[0] : entry;
      // A throw fails the effect, as a failed response would on the client.
      if (!found || (found.status ?? 200) >= 400) {
        throw new Error(`no demo response for ${request}`);
      }
      return { kind: "ok", value: found.json ?? found.text ?? null };
    },
  };
}

/** Render one app with `renderToString`, its `app.init` answered from its `app.http.json`. */
async function serveApp(name: string): Promise<ServedPage> {
  const path = join(appsDir, name, "app.kumiki");
  // The app and `renderToString` load one runtime module, so they share its state.
  const runtime = pathToFileURL(nodeRuntimeBundlePath()).href;
  const result = compile(readFileSync(path, "utf8"), {
    runtimeSpecifier: runtime,
    exportApp: true,
    capabilities: resolveCapabilities(path),
  });
  if (result.kind !== "ok") {
    throw new Error(`${path}: ${result.errors.map((e) => `${e.code} ${e.message}`).join("; ")}`);
  }
  const fixture: HttpFixture = JSON.parse(
    readFileSync(join(appsDir, name, "app.http.json"), "utf8"),
  );
  const dir = mkdtempSync(join(tmpdir(), "kumiki-showcase-"));
  try {
    const file = join(dir, "app.mjs");
    writeFileSync(file, result.js);
    const app: AppShape = (await import(pathToFileURL(file).href)).default;
    const { renderToString }: typeof Runtime = await import(runtime);
    const { html, snapshot } = await renderToString(app, { providers: fixtureProviders(fixture) });
    return { html, snapshot };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function serveShowcase(): Promise<Record<string, ServedPage>> {
  return Object.fromEntries(
    await Promise.all(SERVED_APPS.map(async (name) => [name, await serveApp(name)] as const)),
  );
}
