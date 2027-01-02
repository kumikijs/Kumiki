import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import type { Rolldown } from "vite";

const require = createRequire(import.meta.url);

/**
 * Loads a module of the `rolldown` that Vite links with. Vite exposes no `rolldown()`, and a
 * `rolldown` dependency of the CLI would be a second native copy wherever the two ranges part.
 */
function load(specifier: string): Promise<unknown> {
  const fromVite = createRequire(require.resolve("vite/package.json"));
  return import(pathToFileURL(fromVite.resolve(specifier)).href);
}

export const vitesRolldown = async (): Promise<typeof Rolldown> =>
  (await load("rolldown")) as typeof Rolldown;

/** A node of the syntax tree of a script, as far as one is read that may be any. */
export type SyntaxNode = { readonly type: string; readonly start: number } & {
  readonly [field: string]: unknown;
};

/** The statements of the script `source` at `path`, which its name says the language of. */
export async function statementsOf(path: string, source: string): Promise<readonly SyntaxNode[]> {
  const { parseSync } = (await load("rolldown/utils")) as {
    parseSync: (path: string, source: string) => { program: { body: readonly SyntaxNode[] } };
  };
  return parseSync(path, source).program.body;
}
