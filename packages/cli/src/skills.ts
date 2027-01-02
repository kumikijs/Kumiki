import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type DocRoots, docRoots } from "./docs-roots.ts";

// The skills the CLI ships with (`kumiki skills`). The MCP server answers with the same functions.

export type Skill = { name: string; description: string };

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

/** Why there are no skills to read, or `null` when there are. */
export function missingSkills(roots: DocRoots = docRoots()): string | null {
  return markdownNames(roots.skills).length > 0 ? null : `found no skills in ${roots.skills}`;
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
    "Also: `kumiki explain E0201` for one diagnostic, `kumiki spec` for the spec.",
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
