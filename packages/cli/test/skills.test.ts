import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { DocRoots } from "../src/docs-roots.ts";
import { listSkills, missingSkills, readSkill, unknownSkill } from "../src/skills.ts";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";

const skillFile = (name: string, description: string): string =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`;

/** Two skills of a few lines each, in a directory removed when the test finishes. */
function fixtureRoots(root = tempDir()): DocRoots {
  const skills = join(root, "skills");
  mkdirSync(skills);
  writeFileSync(join(skills, "write.md"), skillFile("write", "Write a program: the layers."));
  writeFileSync(join(skills, "check.md"), skillFile("check", "Check one."));
  return { skills, spec: "" };
}

describe("skills", () => {
  let roots: DocRoots;
  beforeEach(() => {
    roots = fixtureRoots();
  });

  it("lists each skill by its file, with its frontmatter's description, sorted", () => {
    expect(listSkills(roots)).toEqual([
      { name: "check", description: "Check one." },
      { name: "write", description: "Write a program: the layers." },
    ]);
  });

  it("prints a skill whole, frontmatter included", () => {
    expect(readSkill("write", roots)).toBe(skillFile("write", "Write a program: the layers."));
  });

  it.each(["nonsense", "../spec/language", "write.md"])("has no skill named %s", (name) => {
    expect(readSkill(name, roots)).toBeNull();
  });

  it("names the skills there are when asked for one that is not", () => {
    expect(unknownSkill("nonsense", roots)).toBe(
      'no skill named "nonsense". Skills: check, write.',
    );
  });
});

describe("missingSkills", () => {
  it("names the directory that has none", () => {
    const roots = { skills: join(tempDir(), "no-skills"), spec: "" };
    expect(missingSkills(roots)).toBe(`found no skills in ${roots.skills}`);
  });

  it("says nothing when there are some", () => {
    expect(missingSkills(fixtureRoots())).toBeNull();
  });
});

describe("the skills the CLI ships", () => {
  const shipped: DocRoots = { skills: join(import.meta.dirname, "..", "src", "skills"), spec: "" };

  it("are there, each saying what it is for", () => {
    const skills = listSkills(shipped);
    expect(skills.map((s) => s.name)).toEqual(
      expect.arrayContaining(["author", "debug", "embed", "iterate"]),
    );
    for (const s of skills) expect(s.description, s.name).not.toBe("");
  });
});

describe("kumiki skills", () => {
  it("skills, with no subcommand, lists the skills as `skills list` does", SPAWN, () => {
    const bare = runCli(["skills"]);
    expect(bare.code).toBe(0);
    expect(bare.stdout).toBe(runCli(["skills", "list"]).stdout);
    const lines = bare.stdout.split("\n");
    for (const s of listSkills()) {
      const line = lines.find((l) => l.trimStart().startsWith(`${s.name} `));
      expect(line, s.name).toContain(s.description);
    }
  });

  it("skills get prints a skill", SPAWN, () => {
    const { stdout, code } = runCli(["skills", "get", "author"]);
    expect(code).toBe(0);
    expect(stdout).toBe(readSkill("author"));
  });

  it("skills get exits 2 for a skill there is not, saying which there are", SPAWN, () => {
    const { stderr, code } = runCli(["skills", "get", "nonsense"]);
    expect(code).toBe(2);
    expect(stderr).toContain(`kumiki skills: ${unknownSkill("nonsense")}`);
  });
});
