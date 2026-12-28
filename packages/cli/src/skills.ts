import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// What an agent reads to learn Kumiki from the toolchain it is about to use: the skills
// (`kumiki skills`), one diagnostic's entry in the error catalog (`kumiki explain`), and the spec
// (`kumiki spec`). The MCP server answers with the same functions.

export type DocRoots = { skills: string; spec: string };

export type Skill = { name: string; description: string };

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Where the skills and the spec are read from. The build copies both beside the bundled CLI, so an
 * installed `kumiki` answers from the spec of its own version; run from source, they are the
 * repository's. `KUMIKI_SPEC_DIR` points at another spec; an empty one, which an MCP
 * client's `"env": {"KUMIKI_SPEC_DIR": ""}` or an unset CI variable expands to, counts as unset.
 */
export function docRoots(): DocRoots {
  const bundled = join(here, "spec");
  const spec =
    process.env.KUMIKI_SPEC_DIR ||
    (existsSync(bundled) ? bundled : join(here, "..", "..", "..", "docs", "spec"));
  return { skills: join(here, "skills"), spec };
}

/** The names of the `.md` files directly in `dir`, without the extension, sorted. */
function markdownNames(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => f.slice(0, -".md".length))
    .sort();
}

/** The `key: value` lines of a skill file's frontmatter, the block between its first two `---`. */
function frontmatter(text: string): Record<string, string> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!m?.[1]) return {};
  const fields: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at > 0) fields[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return fields;
}

/** Every skill, named by its file and described by its frontmatter's `description`. */
export function listSkills(roots: DocRoots = docRoots()): Skill[] {
  return markdownNames(roots.skills).map((name) => ({
    name,
    description:
      frontmatter(readFileSync(join(roots.skills, `${name}.md`), "utf8")).description ?? "",
  }));
}

// A directory that is not there reads as one with nothing in it. These say so instead, so that a
// mistyped KUMIKI_SPEC_DIR or a build without its copies is not answered as "no such entry".

/** Why there are no skills to read, or `null` when there are. */
export function missingSkills(roots: DocRoots = docRoots()): string | null {
  return markdownNames(roots.skills).length > 0 ? null : `found no skills in ${roots.skills}`;
}

/** Why there is no spec to read, or `null` when there is. */
export function missingSpec(roots: DocRoots = docRoots()): string | null {
  return specDocs(roots).length > 0 ? null : `found no spec documents in ${roots.spec}`;
}

/** Why there is no error catalog to read, or `null` when there is. */
export function missingCatalog(roots: DocRoots = docRoots()): string | null {
  return (
    missingSpec(roots) ??
    (existsSync(join(roots.spec, "errors.md")) ? null : `found no errors.md in ${roots.spec}`)
  );
}

/** What `kumiki skills` prints. */
export function skillsListing(roots: DocRoots = docRoots()): string {
  const skills = listSkills(roots);
  const width = Math.max(0, ...skills.map((s) => s.name.length));
  return [
    "Skills for writing Kumiki, shipped with this CLI. Read one with `kumiki skills get <name>`;",
    "start with `author`.",
    "",
    ...skills.map((s) => `  ${s.name.padEnd(width)}  ${s.description}`),
    "",
    "Also: `kumiki explain E0201` for one diagnostic, `kumiki spec` for the spec documents.",
    "",
  ].join("\n");
}

/** A skill's full text, frontmatter included, or `null` when no skill has that name. */
export function readSkill(name: string, roots: DocRoots = docRoots()): string | null {
  if (!markdownNames(roots.skills).includes(name)) return null;
  return readFileSync(join(roots.skills, `${name}.md`), "utf8");
}

export function unknownSkill(name: string, roots: DocRoots = docRoots()): string {
  const names = markdownNames(roots.skills).join(", ");
  return `no skill named "${name}". Skills: ${names}.`;
}

const CODE = /^[EW]\d{4}$/i;

/**
 * The error catalog's entry for `code`, in either case: its heading through the line before the
 * next entry or band, so the entry's own subsections come with it. `null` when it has none.
 */
export function explain(code: string, roots: DocRoots = docRoots()): string | null {
  if (!CODE.test(code)) return null;
  const path = join(roots.spec, "errors.md");
  if (!existsSync(path)) return null;
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`### ${code.toUpperCase()} `));
  if (start === -1) return null;
  const next = lines.findIndex((l, i) => i > start && /^#{1,3} /.test(l));
  const body = lines.slice(start, next === -1 ? lines.length : next);
  return `${body.join("\n").trimEnd()}\n`;
}

/** Why `explain` has nothing for `code`. */
export function unexplained(code: string): string {
  return CODE.test(code)
    ? `no entry for ${code.toUpperCase()} in the error catalog`
    : `"${code}" is not a diagnostic code such as E0201 or W0212`;
}

export function specDocs(roots: DocRoots = docRoots()): string[] {
  return markdownNames(roots.spec);
}

/** A document's first top-level heading, or `""` when it opens with none. */
function titleOf(text: string): string {
  return /^# +(.+?) *$/m.exec(text)?.[1] ?? "";
}

/**
 * What `kumiki spec` prints. The size and the directory are for a reader that pays for every line
 * it reads: they say which documents not to print whole, and where to read part of one instead.
 */
export function specListing(roots: DocRoots = docRoots()): string {
  const docs = specDocs(roots).map((name) => {
    const text = readFileSync(join(roots.spec, `${name}.md`));
    return {
      name,
      size: `${Math.ceil(text.byteLength / 1024)} KB`,
      title: titleOf(text.toString("utf8")),
    };
  });
  const name = Math.max(0, ...docs.map((d) => d.name.length));
  const size = Math.max(0, ...docs.map((d) => d.size.length));
  return [
    "The Kumiki spec this CLI ships with. `kumiki spec <doc>` prints a document; `language` is the",
    "one to read before writing Kumiki.",
    "",
    ...docs.map((d) => `  ${d.name.padEnd(name)}  ${d.size.padStart(size)}  ${d.title}`.trimEnd()),
    "",
    "They are the Markdown files in:",
    `  ${roots.spec}`,
    "Most are long: search them there, or read the part you need, rather than printing one whole.",
    "`kumiki explain E0201` prints one diagnostic's entry of `errors`.",
    "",
  ].join("\n");
}

/** A spec document, named with or without `.md`, or `null` when there is none. */
export function readSpec(doc: string, roots: DocRoots = docRoots()): string | null {
  const name = doc.endsWith(".md") ? doc.slice(0, -".md".length) : doc;
  if (!specDocs(roots).includes(name)) return null;
  return readFileSync(join(roots.spec, `${name}.md`), "utf8");
}

export function unknownSpecDoc(doc: string, roots: DocRoots = docRoots()): string {
  return `no spec document named "${doc}". Documents: ${specDocs(roots).join(", ")}.`;
}
