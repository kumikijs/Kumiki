import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type DocRoots,
  explain,
  listSkills,
  readSkill,
  readSpec,
  specDocs,
  unexplained,
  unknownSkill,
  unknownSpecDoc,
} from "../src/skills.ts";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";

const skillFile = (name: string, description: string): string =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`;

/** Two skills and a spec of a few lines each, in a directory removed when the test finishes. */
function fixtureRoots(root = tempDir()): DocRoots {
  const skills = join(root, "skills");
  const spec = join(root, "spec");
  mkdirSync(skills);
  mkdirSync(spec);
  writeFileSync(join(skills, "write.md"), skillFile("write", "Write a program: the layers."));
  writeFileSync(join(skills, "check.md"), skillFile("check", "Check one."));
  writeFileSync(
    join(spec, "errors.md"),
    [
      "# Error Code Specification",
      "",
      "## E00xx — Structure",
      "",
      "### E0001 `missing-404`",
      "",
      "The first entry.",
      "",
      "## E02xx — Types",
      "",
      "### E0201 `type-mismatch`",
      "",
      "A value does not have the type its position requires.",
      "",
      "#### Fix",
      "",
      "Correct the value.",
      "",
      "### E0202 `emit-arg`",
      "",
      "The next entry.",
      "",
    ].join("\n"),
  );
  writeFileSync(join(spec, "language.md"), "# Language Core\n");
  return { skills, spec };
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

describe("explain", () => {
  let roots: DocRoots;
  beforeEach(() => {
    roots = fixtureRoots();
  });

  it("prints one diagnostic's entry from the error catalog, through its subsections", () => {
    expect(explain("E0201", roots)).toBe(
      [
        "### E0201 `type-mismatch`",
        "",
        "A value does not have the type its position requires.",
        "",
        "#### Fix",
        "",
        "Correct the value.",
        "",
      ].join("\n"),
    );
  });

  it("stops an entry at the next band heading as well as at the next entry", () => {
    expect(explain("E0001", roots)).toBe("### E0001 `missing-404`\n\nThe first entry.\n");
  });

  it("reads a code in either case", () => {
    expect(explain("e0201", roots)).toBe(explain("E0201", roots));
  });

  it.each(["E9999", "W0000", "language", "Fix"])("has nothing for %s", (code) => {
    expect(explain(code, roots)).toBeNull();
  });

  it.each([
    ["e9999", "no entry for E9999 in the error catalog"],
    ["language", '"language" is not a diagnostic code such as E0201 or W0212'],
  ])("says why it has nothing for %s", (code, why) => {
    expect(unexplained(code)).toBe(why);
  });
});

describe("spec", () => {
  let roots: DocRoots;
  beforeEach(() => {
    roots = fixtureRoots();
  });

  it("lists the documents by name", () => {
    expect(specDocs(roots)).toEqual(["errors", "language"]);
  });

  it("prints a document by its name, with or without .md", () => {
    expect(readSpec("language", roots)).toBe("# Language Core\n");
    expect(readSpec("language.md", roots)).toBe("# Language Core\n");
  });

  it.each(["nonsense", "E0201", "../skills/write"])("has no document named %s", (doc) => {
    expect(readSpec(doc, roots)).toBeNull();
  });

  it("names the documents there are when asked for one that is not", () => {
    expect(unknownSpecDoc("langauge", roots)).toBe(
      'no spec document named "langauge". Documents: errors, language.',
    );
  });
});

describe("the skills the CLI ships", () => {
  const shipped = join(import.meta.dirname, "..", "src", "skills");

  it.each(
    readdirSync(shipped).filter((f) => f.endsWith(".md")),
  )("%s names itself and says what it is for", (file) => {
    const name = file.slice(0, -".md".length);
    const skill = listSkills({ skills: shipped, spec: "" }).find((s) => s.name === name);
    expect(skill?.description).not.toBe("");
    expect(readSkill(name, { skills: shipped, spec: "" })).toMatch(
      new RegExp(`^---\r?\nname: ${name}\r?\n`),
    );
  });
});

describe("kumiki skills / explain / spec", () => {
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

  it("explain prints a diagnostic's entry from the spec this CLI ships with", SPAWN, () => {
    const { stdout, code } = runCli(["explain", "E0103"]);
    expect(code).toBe(0);
    expect(stdout.startsWith("### E0103 ")).toBe(true);
    expect(stdout).not.toContain("### E0104 ");
  });

  it("spec lists the documents, and prints one", SPAWN, () => {
    const listed = runCli(["spec"]);
    expect(listed.code).toBe(0);
    expect(listed.stdout).toContain("  language\n");
    expect(runCli(["spec", "language"]).stdout).toBe(readSpec("language"));
  });

  it.each([
    [["skills", "get", "nonsense"], "kumiki skills: no skill named"],
    [["explain", "E9999"], "kumiki explain: no entry for E9999 in the error catalog"],
    [["spec", "nonsense"], 'kumiki spec: no spec document named "nonsense"'],
  ])("%j exits 2, saying what there is", SPAWN, (args, message) => {
    const { stderr, code } = runCli(args);
    expect(code).toBe(2);
    expect(stderr).toContain(message);
  });

  it("reads the spec KUMIKI_SPEC_DIR names", SPAWN, () => {
    const { spec } = fixtureRoots();
    const { stdout, code } = runCli(["explain", "E0201"], { env: { KUMIKI_SPEC_DIR: spec } });
    expect(code).toBe(0);
    expect(stdout).toContain("A value does not have the type its position requires.");
  });

  it("reads the spec it ships with when KUMIKI_SPEC_DIR is set but empty", SPAWN, () => {
    const { stdout, code } = runCli(["explain", "E0201"], { env: { KUMIKI_SPEC_DIR: "" } });
    expect(code).toBe(0);
    expect(stdout).toBe(runCli(["explain", "E0201"]).stdout);
  });
});
