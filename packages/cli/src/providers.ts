import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type KumikiError,
  nearestName,
  onlyHostAnswers,
  type Pos,
  type Program,
  type RegisteredCapabilities,
  registeredNames,
  STANDARD_CAPABILITIES,
} from "@kumikijs/compiler";
import { PROVIDERS_FILE, resolveProvidersFile } from "@kumikijs/compiler/node";
import type { CapabilityProvider } from "@kumikijs/runtime";
import type { Rolldown } from "vite";
import { removeModuleDir } from "./module-dir.ts";
import { messageOf } from "./text.ts";
import { type SyntaxNode, statementsOf } from "./vites-rolldown.ts";

export type Providers = Readonly<Record<string, CapabilityProvider>>;

const withoutDefault = (file: string): string =>
  `${file} has no default export: export the providers by it, each under the name of its capability`;

/**
 * A module that exports the `providers` in `file`, or none where that is `null`, and what is the
 * `problem` with them.
 */
export function providersSource(file: string | null): string {
  if (file === null) return "export const providers = {}, problem = null;";
  return `import * as written from ${JSON.stringify(file.replaceAll("\\", "/"))};
export const providers = written["default"] ?? {};
export const problem = "default" in written ? null : ${JSON.stringify(withoutDefault(file))};`;
}

/**
 * Bundles the file of providers at `file` into one module whose default export is theirs, as the dev
 * server of a program in `root` serves it: with the `vite.config.ts` and the `.env` files there.
 */
export async function bundleProviders(file: string, root: string, mode: string): Promise<string> {
  const { build } = await import("vite");
  const built = await build({
    root,
    mode,
    logLevel: "silent",
    publicDir: false,
    define: { "process.env.NODE_ENV": JSON.stringify(mode) },
    build: {
      write: false,
      minify: false,
      lib: { entry: file, formats: ["es"], cssFileName: "providers" },
      rolldownOptions: { input: file, output: { codeSplitting: false } },
    },
  });
  const [result] = [built].flat() as Rolldown.RolldownOutput[];
  const output: readonly (Rolldown.OutputChunk | Rolldown.OutputAsset)[] = result?.output ?? [];
  const script = output.find((part): part is Rolldown.OutputChunk => part.type === "chunk");
  const other = output.find((part) => part !== script);
  if (other !== undefined) {
    throw new Error(`${file}: a build has no place for ${other.fileName}, which this makes`);
  }
  if (!script?.exports.includes("default")) {
    throw new Error(withoutDefault(file));
  }
  return script.code;
}

/** Runs the file of providers of the program at `path`, and answers them; `undefined` without one. */
export async function loadProviders(path: string): Promise<Providers | undefined> {
  const file = resolveProvidersFile(path);
  if (file === null) return undefined;
  const code = await bundleProviders(file, dirname(resolve(path)), "development");
  const dir = mkdtempSync(join(tmpdir(), "kumiki-providers-"));
  const module = join(dir, "providers.mjs");
  writeFileSync(module, code);
  try {
    return ((await import(pathToFileURL(module).href)) as { default: Providers }).default;
  } catch (e) {
    throw new Error(`${file} threw as it loaded: ${messageOf(e)}`, { cause: e });
  } finally {
    removeModuleDir(dir);
  }
}

/** The names that a file of providers is seen to give, and whether those are all. */
type Written = { readonly names: readonly { name: string; at: number }[]; readonly isAll: boolean };

const isNode = (value: unknown): value is SyntaxNode =>
  typeof value === "object" && value !== null && "type" in value;
const nodesOf = (value: unknown): readonly SyntaxNode[] =>
  Array.isArray(value) ? value.filter(isNode) : [];

/** What only says the type of the expression in it. */
const TYPED = new Set([
  "TSSatisfiesExpression",
  "TSAsExpression",
  "TSTypeAssertion",
  "TSNonNullExpression",
  "ParenthesizedExpression",
]);

/** How many times `nodes` name `name`. */
const timesNamed = (nodes: readonly SyntaxNode[], name: unknown): number =>
  nodes.reduce(
    (times, node) =>
      times +
      (node.type === "Identifier" && node.name === name ? 1 : 0) +
      Object.values(node).reduce<number>(
        (within, part) => within + timesNamed(isNode(part) ? [part] : nodesOf(part), name),
        0,
      ),
    0,
  );

/**
 * The object that the default export of `statements` is, where they write it out, and whether it is
 * `filled` in elsewhere too: a constant that they name again may be given more.
 */
function defaultObject(
  statements: readonly SyntaxNode[],
): { object: SyntaxNode; filled: boolean } | undefined {
  const declared = new Map<unknown, unknown>(
    statements
      .map((s) => (isNode(s.declaration) ? s.declaration : s))
      .filter((s) => s.type === "VariableDeclaration" && s.kind === "const")
      .flatMap((s) => nodesOf(s.declarations))
      .map((d) => [isNode(d.id) ? d.id.name : undefined, d.init]),
  );
  const constants: unknown[] = [];
  const written = (value: unknown): SyntaxNode | undefined => {
    if (!isNode(value) || constants.length > declared.size) return undefined;
    if (TYPED.has(value.type)) return written(value.expression);
    if (value.type !== "Identifier") return value.type === "ObjectExpression" ? value : undefined;
    constants.push(value.name);
    return written(declared.get(value.name));
  };
  const exported = statements.find((s) => s.type === "ExportDefaultDeclaration");
  const object = written(exported?.declaration);
  // Where it is declared, and where it is exported.
  const filled = constants.some((name) => timesNamed(statements, name) > 2);
  return object && { object, filled };
}

/** The names of the providers in `source`, read without running it. */
async function writtenProviders(file: string, source: string): Promise<Written> {
  const exported = defaultObject(await statementsOf(file, source));
  const names: { name: string; at: number }[] = [];
  let isAll = exported?.filled === false;
  for (const { type, key, computed } of nodesOf(exported?.object.properties)) {
    const name =
      type === "Property" && isNode(key) && (!computed || key.type === "Literal")
        ? key.type === "Identifier"
          ? key.name
          : key.value
        : undefined;
    if (typeof name === "string" && isNode(key)) names.push({ name, at: key.start });
    else isAll = false;
  }
  return { names, isAll };
}

/** Where the character `at` of the file at `path` is, for a diagnostic of a program it goes with. */
function posIn(path: string, source: string, at: number): Pos {
  const before = source.slice(0, at).split("\n");
  const col = (before.at(-1)?.length ?? 0) + 1;
  // At no line of the program, whose definitions are found by it.
  return { line: 0, col, file: { path: basename(path), line: before.length } };
}

/**
 * Warns of each provider, in the file of them that goes with the program at `path`, of a capability
 * that is not `registered` (W0245), and of each effect on a registered one that the file has no
 * provider for (W0230). Where there is no such file, whoever shows the app may have the providers,
 * unless `isPage` says that it is a page the CLI makes.
 */
export async function providerProblems(
  program: Program,
  path: string,
  registered: RegisteredCapabilities,
  { isPage = false }: { isPage?: boolean } = {},
): Promise<KumikiError[]> {
  const file = resolveProvidersFile(path);
  const known = registeredNames(registered);
  const answers = (names: readonly { name: string }[], why: string): KumikiError[] => {
    const given = new Set(names.map(({ name }) => name));
    const app = program.defs.find((def) => def.kind === "AppDef");
    return program.defs.flatMap((def): KumikiError[] => {
      if (def.kind !== "EffectDef" || !onlyHostAnswers(def.cap)) return [];
      if (!known.has(def.cap) || given.has(def.cap)) return [];
      if (def.cap === "analytics.send" && app?.analytics !== undefined) return [];
      const message = `effect "${def.name}" fails on every call: ${why} for "${def.cap}"`;
      return [
        {
          code: "W0230",
          kind: "capability-without-provider",
          severity: "warning",
          message,
          pos: def.capPos,
        },
      ];
    });
  };
  if (file === null) {
    return isPage ? answers([], `no ${PROVIDERS_FILE} gives the page a provider`) : [];
  }
  const source = readFileSync(file, "utf8");
  const { names, isAll } = await writtenProviders(file, source);
  const unregistered = names.flatMap(({ name, at }): KumikiError[] => {
    if (known.has(name) || STANDARD_CAPABILITIES.has(name)) return [];
    const meant = nearestName(name, known);
    const hint = meant === null ? "" : ` — did you mean "${meant}"?`;
    const message = `no effect can use the provider of "${name}", which no kumiki.caps.json registers${hint}`;
    return [
      {
        code: "W0245",
        kind: "unregistered-provider",
        severity: "warning",
        message,
        pos: posIn(file, source, at),
      },
    ];
  });
  return [...unregistered, ...(isAll ? answers(names, `${basename(file)} has no provider`) : [])];
}
