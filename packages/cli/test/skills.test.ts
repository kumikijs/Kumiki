import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type DocRoots,
  docRoots,
  explain,
  listSkills,
  missingCatalog,
  missingSkills,
  missingSpec,
  readSkill,
  readSpec,
  specDocs,
  specListing,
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
      "### E0001 `404-is-redirect`",
      "",
      "The first entry.",
      "",
      "## W02xx — Warnings",
      "",
      "### W0212 `handler-never-fires`",
      "",
      "A warning's entry.",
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

  it.each([
    [
      "E0001",
      "stops at the next band heading",
      "### E0001 `404-is-redirect`\n\nThe first entry.\n",
    ],
    ["w0212", "finds a warning", "### W0212 `handler-never-fires`\n\nA warning's entry.\n"],
    [
      "E0202",
      "runs the catalog's last entry to its end",
      "### E0202 `emit-arg`\n\nThe next entry.\n",
    ],
  ])("%s: %s", (code, _what, entry) => {
    expect(explain(code, roots)).toBe(entry);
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

  it("lists each document with its size and its title, and says where the files are", () => {
    writeFileSync(join(roots.spec, "stdlib.md"), `# Standard Library\n\n${"x".repeat(2100)}\n`);
    writeFileSync(join(roots.spec, "untitled.md"), "No heading opens this one.\n");
    expect(specListing(roots)).toBe(
      [
        "The Kumiki spec this CLI ships with. `kumiki spec <doc>` prints a document; `language` is the",
        "one to read before writing Kumiki.",
        "",
        "  errors    1 KB  Error Code Specification",
        "  language  1 KB  Language Core",
        "  stdlib    3 KB  Standard Library",
        "  untitled  1 KB",
        "",
        "They are the Markdown files in:",
        `  ${roots.spec}`,
        "Most are long: search them there, or read the part you need, rather than printing one whole.",
        "`kumiki explain E0201` prints one diagnostic's entry of `errors`.",
        "",
      ].join("\n"),
    );
  });
});

describe("the docs a verb reads are not there", () => {
  it("says so for the skills and the spec, naming the directory it looked in", () => {
    const roots = { skills: join(tempDir(), "no-skills"), spec: join(tempDir(), "no-spec") };
    expect(missingSkills(roots)).toBe(`found no skills in ${roots.skills}`);
    expect(missingSpec(roots)).toBe(`found no spec documents in ${roots.spec}`);
    expect(missingCatalog(roots)).toBe(missingSpec(roots));
  });

  it("says so for a spec without its error catalog", () => {
    const roots = fixtureRoots();
    rmSync(join(roots.spec, "errors.md"));
    expect(missingSpec(roots)).toBeNull();
    expect(missingCatalog(roots)).toBe(`found no errors.md in ${roots.spec}`);
  });

  it("says nothing when they are there", () => {
    const roots = fixtureRoots();
    expect([missingSkills(roots), missingSpec(roots), missingCatalog(roots)]).toEqual([
      null,
      null,
      null,
    ]);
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
    expect(listed.stdout).toBe(specListing());
    expect(listed.stdout).toMatch(/^ {2}language +\d+ KB {2}Language Core Specification$/m);
    expect(listed.stdout).toContain(`\n  ${docRoots().spec}\n`);
    expect(runCli(["spec", "language"]).stdout).toBe(readSpec("language"));
  });

  it("spec says where the documents KUMIKI_SPEC_DIR names are", SPAWN, () => {
    const { spec } = fixtureRoots();
    const { stdout, code } = runCli(["spec"], { env: { KUMIKI_SPEC_DIR: spec } });
    expect(code).toBe(0);
    expect(stdout).toContain(`\n  ${spec}\n`);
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

  it.each([
    [["explain", "E0201"], "kumiki explain"],
    [["spec"], "kumiki spec"],
    [["spec", "language"], "kumiki spec"],
  ])(
    "%j exits 1 when KUMIKI_SPEC_DIR names no spec, saying where it looked",
    SPAWN,
    (args, verb) => {
      const missing = join(tempDir(), "no-spec");
      const { stderr, code } = runCli(args, { env: { KUMIKI_SPEC_DIR: missing } });
      expect(code).toBe(1);
      expect(stderr).toContain(`${verb}: found no spec documents in ${missing}`);
    },
  );

  it("reads the spec it ships with when KUMIKI_SPEC_DIR is set but empty", SPAWN, () => {
    const { stdout, code } = runCli(["explain", "E0201"], { env: { KUMIKI_SPEC_DIR: "" } });
    expect(code).toBe(0);
    expect(stdout).toBe(runCli(["explain", "E0201"]).stdout);
  });
});
