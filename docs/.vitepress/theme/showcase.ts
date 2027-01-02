import { joinFiles, type SourceFile } from "@kumikijs/compiler";
import { type FixtureCursors, fixtureFetch, type HttpFixture } from "./fixture";
import { type ExamplePreview, errorMessage, previewDocument, TELEMETRY_ONLY } from "./preview";
import type { ServedPage } from "./serve";

const raw = (modules: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(modules).map(([path, text]) => [path.split("/").at(-2) ?? path, String(text)]),
  );

const sourceModules = import.meta.glob<string>(
  [
    "../../../packages/examples/apps/*/app.kumiki",
    "../../../packages/examples/apps/*/app.kumiki/**/*.kumiki",
  ],
  { query: "?raw", import: "default", eager: true },
);

/** The files of each app's program: `app.kumiki`, or those of the directory of that name. */
const programs: Record<string, SourceFile[]> = {};
for (const [module, text] of Object.entries(sourceModules)) {
  const [, name, path] = /\/apps\/([^/]+)\/(.+)$/.exec(module) ?? [];
  if (name === undefined || path === undefined) throw new Error(`${module} is no app's source`);
  programs[name] = [...(programs[name] ?? []), { path, text }];
}

/** The text `files` compile as: one file's own, or those of a program directory joined. */
function programText(files: SourceFile[]): string {
  const [only] = files;
  if (only?.path === "app.kumiki") return only.text;
  return joinFiles(
    files.map(({ path, text }) => ({ path: path.slice("app.kumiki/".length), text })),
  );
}

const fixtures = raw(
  import.meta.glob("../../../packages/examples/apps/*/app.http.json", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);
const readmes = {
  en: raw(
    import.meta.glob("../../../packages/examples/apps/*/README.md", {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  ),
  ja: raw(
    import.meta.glob("../../../packages/examples/apps/*/README.ja.md", {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  ),
};

export type Lang = keyof typeof readmes;

export type ShowcaseApp = {
  name: string;
  title: string;
  summary: string;
  learn: string[];
  lines: number;
  files: SourceFile[];
  source: string;
};

const lineCount = (text: string): number => text.trimEnd().split("\n").length;

export function parseReadme(readme: string): Pick<ShowcaseApp, "title" | "summary" | "learn"> {
  const blocks = readme.split(/\n\s*\n/).map((b) => b.trim());
  const heading = blocks.find((b) => b.startsWith("# ")) ?? "";
  const title = heading.replace(/^# /, "").replace(/^\d+\s*—\s*/, "");
  const prose = blocks.filter((b) => !/^[#[\-`|]|^English ·/.test(b));
  const learnAt = blocks.findIndex((b) => /^## (What you'll learn|学べること)/.test(b));
  const learn =
    learnAt === -1
      ? []
      : (blocks[learnAt + 1] ?? "")
          .split("\n")
          .filter((l) => l.startsWith("- "))
          .map((l) => l.slice(2));
  return { title, summary: (prose[0] ?? "").replace(/\s*\n\s*/g, " "), learn };
}

export function showcaseApps(lang: Lang): ShowcaseApp[] {
  return Object.entries(programs)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, files]) => ({
      name,
      ...parseReadme(readmes[lang][name] ?? readmes.en[name] ?? `# ${name}`),
      lines: files.reduce((sum, { text }) => sum + lineCount(text), 0),
      files,
      source: programText(files),
    }));
}

const FETCH_LATENCY_MS = 400;

// Read by a classic script, so a `<` in a value's text must not reach it as `</script>`.
const scriptJson = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");

/** Answer the page's requests from `fixture`, carrying each queue on from `cursors`. */
export function fixturePreamble(
  fixture: HttpFixture | undefined,
  cursors: FixtureCursors = {},
): string {
  if (!fixture) return "";
  return `globalThis.fetch = (${fixtureFetch.toString()})(${scriptJson(fixture)}, ${FETCH_LATENCY_MS}, ${scriptJson(cursors)});`;
}

/**
 * The mount options that make the bundle hydrate `page` instead of mounting into an empty root.
 * The snapshot's version is not checked: the docs build rendered it with the runtime the preview
 * inlines.
 */
export function hydratePreamble(page: ServedPage): string {
  return `globalThis.__kumikiMount = { ...globalThis.__kumikiMount, hydrate: true, ssrSnapshot: ${scriptJson(page.snapshot.slots)}, bootstrapEpisode: ${scriptJson(page.snapshot.bootstrap)}, enteredEpisodes: ${scriptJson(page.snapshot.entered)} };`;
}

export function previewSource(
  source: string,
  fixture: string | undefined,
  served?: ServedPage,
): ExamplePreview {
  let parsed: HttpFixture | undefined;
  try {
    parsed = fixture === undefined ? undefined : (JSON.parse(fixture) as HttpFixture);
  } catch (e) {
    return { kind: "err", message: `app.http.json: ${errorMessage(e)}` };
  }
  const seams = `${TELEMETRY_ONLY}\n${fixturePreamble(parsed, served?.cursors)}`;
  if (!served) return previewDocument(source, seams);
  return previewDocument(source, `${seams}\n${hydratePreamble(served)}`, served.html);
}

/**
 * `served` is every page the docs build rendered, by app: an app it rendered previews as that
 * page, hydrated, and any other app mounts as a client app.
 */
export function previewApp(name: string, served: Record<string, ServedPage> = {}): ExamplePreview {
  const files = programs[name];
  if (files === undefined) return { kind: "err", message: `unknown app: ${name}` };
  return previewSource(programText(files), fixtures[name], served[name]);
}
