import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { compile } from "@kumikijs/compiler";
import { type AppShape, renderToString } from "@kumikijs/runtime";

/** An empty directory below this package, where a project resolves what the package depends on. */
export function projectDir(): string {
  const under = join(import.meta.dirname, "..", "..", "node_modules", ".tmp");
  mkdirSync(under, { recursive: true });
  return mkdtempSync(join(under, "app-"));
}

/** What a server sends for the app of `source`: the content of the element the app is mounted in. */
export async function renderedBy(source: string): Promise<string> {
  const built = compile(source, {
    runtimeSpecifier: import.meta.resolve("@kumikijs/runtime"),
    exportApp: true,
  });
  if (built.kind === "fail") throw new Error(JSON.stringify(built.errors));
  const dir = projectDir();
  const module = join(dir, "app.mjs");
  writeFileSync(module, built.js);
  const { default: app } = (await import(pathToFileURL(module).href)) as { default: AppShape };
  rmSync(dir, { recursive: true });
  return (await renderToString(app)).html;
}
