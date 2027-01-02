import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundlePath, readProgram, resolveCapabilities } from "@kumikijs/compiler/node";
import { ALL_ICONS } from "@kumikijs/icons";
import type * as Runtime from "@kumikijs/runtime";
import type { AppShape, EpisodeStep, RenderedSnapshot } from "@kumikijs/runtime";
import { type FetchLike, type FixtureCursors, fixtureFetch, type HttpFixture } from "./fixture";

/** The showcase apps the docs build serves as a server render, which their previews hydrate. */
export const SERVED_APPS = ["08-ssr-hydration"];

/** A server render, and how far it read each queue of the app's fixture. */
export type ServedPage = { html: string; snapshot: RenderedSnapshot; cursors: FixtureCursors };

const appsDir = join(dirname(fileURLToPath(import.meta.url)), "../../../packages/examples/apps");

const fetchScope = new AsyncLocalStorage<FetchLike>();

/**
 * Run `render` with `fetch` answering from `answer`. The runtime's `httpFetch` calls the global
 * `fetch`, and the scope keeps every other caller in this process on the real one.
 */
async function withFetch<T>(answer: FetchLike, render: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = (input, init) => (fetchScope.getStore() ?? real)(input, init);
  try {
    return await fetchScope.run(answer, render);
  } finally {
    globalThis.fetch = real;
  }
}

const failed = (step: EpisodeStep): boolean =>
  (step.kind === "effect-end" && step.result === "err") || step.kind === "panic";

/** The compiled app and the runtime module it imports, which `renderToString` must come from. */
async function load(path: string): Promise<{ app: AppShape; runtime: typeof Runtime }> {
  const runtimeUrl = pathToFileURL(nodeRuntimeBundlePath()).href;
  const result = compile(readProgram(path), {
    runtimeSpecifier: runtimeUrl,
    exportApp: true,
    capabilities: resolveCapabilities(path),
    icons: ALL_ICONS,
  });
  if (result.kind !== "ok") {
    throw new Error(`${path}: ${result.errors.map((e) => `${e.code} ${e.message}`).join("; ")}`);
  }
  const dir = mkdtempSync(join(tmpdir(), "kumiki-showcase-"));
  try {
    const file = join(dir, "app.mjs");
    writeFileSync(file, result.js);
    const app: AppShape = (await import(pathToFileURL(file).href)).default;
    return { app, runtime: await import(runtimeUrl) };
  } finally {
    // A file lock that outlasts the retries leaves the directory behind, rather than replacing
    // an error the compile or the import threw.
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // The loaded module does not read the file again.
    }
  }
}

/**
 * Render one app with `renderToString`, its requests answered from `fixture` through the
 * runtime's own `httpFetch`, so the server reads a fixture as the client does.
 */
export async function serveApp(
  name: string,
  fixture: HttpFixture = JSON.parse(readFileSync(join(appsDir, name, "app.http.json"), "utf8")),
): Promise<ServedPage> {
  const { app, runtime } = await load(join(appsDir, name, "app.kumiki"));
  const cursors: FixtureCursors = {};
  const { html, snapshot } = await withFetch(fixtureFetch(fixture, 0, cursors), () =>
    runtime.renderToString(app, { origin: "http://localhost" }),
  );
  // A request the fixture cannot answer is a broken fixture, not a server's reply, and hydration
  // never asks again: the build fails instead of shipping the page the failure rendered.
  const step = [snapshot.bootstrap, ...snapshot.entered].flatMap((ep) => ep.steps).find(failed);
  if (step) throw new Error(`${name}: the server render recorded ${JSON.stringify(step)}`);
  return { html, snapshot, cursors };
}

/** Every served app, rendered one after another so each finds the real `fetch` to restore. */
export async function serveShowcase(): Promise<Record<string, ServedPage>> {
  const served: Record<string, ServedPage> = {};
  for (const name of SERVED_APPS) served[name] = await serveApp(name);
  return served;
}
