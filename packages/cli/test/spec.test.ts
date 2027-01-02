import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { type DocRoots, docRoots } from "../src/docs-roots.ts";
import {
  explain,
  missingCatalog,
  missingSpec,
  readSpec,
  searchSpec,
  specDocs,
  specListing,
  specPages,
  unexplained,
} from "../src/spec.ts";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { tempDir } from "./helpers/files.ts";

const TYPES = `# 1.2 The \`type\` Layer {#type}

A \`type\` names a set of values.

## 1.2.1 Refinements {#refinement}

\`where\` adds a condition.

\`\`\`kumiki fragment
# A comment, not a heading
type Age = Int where between(0, 120)
\`\`\`

### Ranges {#ranges}

Both ends are included.

## 1.2.2 Names That Cannot Be Defined {#reserved-names}

\`Text\` is one.
`;

const PAGES = {
  "language/program": "# 1.1 Program Structure {#program}\n\nA program is a set of definitions.\n",
  "language/types": TYPES,
  "language/app": "# 1.10 `app` {#app}\n\nThe root of a program. Its routes lead to tiles.\n",
  "routing/routes":
    "# 3.1 Routes {#routes}\n\nA route shows a tile.\n\n## 3.1.1 Order {#order}\n\nThe first match wins.\n",
  "errors/types":
    "# 11.1 Types {#types}\n\nErrors about a type and its refinement.\n\n## E0201 `type-mismatch` {#e0201}\n\nWrong type.\n\n### Cases {#cases}\n\nTwo.\n\n## W0212 `never-fires` {#w0212}\n\nA warning.\n",
};

/** A spec of a few pages, in a directory removed when the test finishes. */
function fixtureRoots(pages: Record<string, string> = PAGES): DocRoots {
  const spec = join(tempDir(), "spec");
  for (const [doc, text] of Object.entries(pages)) {
    const file = join(spec, `${doc}.md`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return { skills: "", spec };
}

let roots: DocRoots;
beforeEach(() => {
  roots = fixtureRoots();
});

const read = (doc: string, options?: Parameters<typeof readSpec>[1]): string => {
  const answer = readSpec(doc, options, roots);
  return "text" in answer ? answer.text : `unknown: ${answer.unknown}`;
};

const REFINEMENTS = TYPES.slice(TYPES.indexOf("## 1.2.1"), TYPES.indexOf("## 1.2.2")).trimEnd();

describe("the pages", () => {
  it("are in the order of their numbers, and one without a number is last", () => {
    writeFileSync(join(roots.spec, "notes.md"), "Nothing heads this one.\n");
    expect(specDocs(roots)).toEqual([
      "language/program",
      "language/types",
      "language/app",
      "routing/routes",
      "errors/types",
      "notes",
    ]);
  });

  it("are listed with their sizes and titles", () => {
    writeFileSync(join(roots.spec, "language", "app.md"), `# 1.10 App\n\n${"x".repeat(2100)}\n`);
    expect(specPages(roots).split("\n")).toEqual([
      "language/program  71 B    1.1 Program Structure",
      "language/types    335 B   1.2 The type Layer",
      "language/app      2.1 KB  1.10 App",
      "routing/routes    94 B    3.1 Routes",
      "errors/types      182 B   11.1 Types",
    ]);
  });

  it("are listed by `kumiki spec` with where their files are", () => {
    const listing = specListing(roots);
    for (const row of specPages(roots).split("\n")) expect(listing).toContain(`\n  ${row}\n`);
    expect(listing).toContain(`\n  ${roots.spec}\n`);
  });
});

describe("readSpec", () => {
  it.each([
    "language/types",
    "language/types.md",
    "Language/Types",
    "docs/spec/language/types.md",
    "docs/ja/spec/language/types.md",
    "./docs/spec/language/types.md",
    "../language/types.md",
  ])("prints the page that %s names", (doc) => {
    expect(read(doc)).toBe(TYPES);
  });

  it("takes the last part of a name that one page has", () => {
    expect(read("routes")).toBe(PAGES["routing/routes"]);
  });

  it("names the pages that share the last part of their names", () => {
    expect(read("types")).toBe(
      'unknown: "types" names no single page. Pages:\n  language/types\n  errors/types',
    );
  });

  it.each([
    "language",
    "docs/spec/language.md",
    "language/",
  ])("lists the pages of the chapter that %s names", (doc) => {
    expect(read(doc).match(/language\/\w+/g)).toEqual([
      "language/program",
      "language/types",
      "language/app",
    ]);
  });

  it.each(["langauge", "E0201", "../skills/write", ""])("has no page named %j", (doc) => {
    expect(read(doc)).toMatch(/^unknown: no spec page named /);
  });

  it.each([
    "1.2.1",
    "§1.2.1",
    "refinement",
    "#refinement",
    "Refinements",
    "refine",
  ])("prints the section %s names, with the sections below it", (section) => {
    expect(read("language/types", { section })).toBe(`${REFINEMENTS}\n`);
  });

  it.each([
    "language/types#refinement",
    "../language/types.md#refinement",
    "./types.md#refinement",
  ])("takes the section of the link %s", (link) => {
    expect(read(link)).toBe(`${REFINEMENTS}\n`);
  });

  it("finds the page of a section between a chapter and the pages of that name", () => {
    writeFileSync(
      join(roots.spec, "errors", "language.md"),
      "# 11.2 Language\n\n## E0103 {#e0103}\n",
    );
    expect(read("./language.md#e0103")).toBe("## E0103 {#e0103}\n");
    expect(read("./language.md#refinement")).toBe(`${REFINEMENTS}\n`);
    expect(read("./language.md#nowhere")).toMatch(/^unknown: "\.\/language\.md#nowhere" names no/);
  });

  it("prints links as names it takes, and leaves those of code and to other sites", () => {
    const page = (...links: string[]) =>
      ["# 1.3 Links {#links}", "", ...links, "", "```md", "[a](./types.md)", "```", ""].join("\n");
    writeFileSync(
      join(roots.spec, "language", "links.md"),
      page(
        "[a](./types.md), [`b`](./types.md#refinement), [c](../errors/types.md#e0201)",
        "[d](#links), [e](https://example.com/a.md#b)",
      ),
    );
    expect(read("language/links")).toBe(
      page(
        "[a](language/types), [`b`](language/types#refinement), [c](errors/types#e0201)",
        "[d](language/links#links), [e](https://example.com/a.md#b)",
      ),
    );
  });

  it("prints the headings outside of code, with the sizes of their sections", () => {
    const outline = [
      "1.2 The type Layer                    #type            335 B",
      "  1.2.1 Refinements                   #refinement      197 B",
      "    Ranges                            #ranges          46 B",
      "  1.2.2 Names That Cannot Be Defined  #reserved-names  72 B",
    ];
    expect(read("language/types", { outline: true }).trimEnd().split("\n")).toEqual(outline);
    expect(read("language/types", { section: "nope" })).toBe(
      `unknown: no section "nope" in language/types. Sections:\n${outline.map((l) => `  ${l}`).join("\n")}`,
    );
  });
});

describe("searchSpec", () => {
  const places = (query: string): string[] =>
    searchSpec(query, roots)
      .split("\n")
      .filter((l) => /^\S+#/.test(l))
      .map((l) => l.split("  ")[0] ?? "");

  it.each([
    ["type", "language/types#type"],
    ["route", "routing/routes#routes"],
    ["ROUTES", "routing/routes#routes"],
    ["app", "language/app#app"],
    ["refinement", "language/types#refinement"],
    ["refinement condition", "language/types#refinement"],
    ["condition refinement", "language/types#refinement"],
  ])("answers %j with %s first", (query, first) => {
    expect(places(query)[0]).toBe(first);
  });

  it("leaves out a section without one of the words", () => {
    expect(places("route tile")).toEqual(["routing/routes#routes", "language/app#app"]);
    expect(searchSpec("route elephant", roots)).toBe(
      "No section has all of these words: route elephant\n",
    );
  });

  it("finds a word at its start alone", () => {
    expect(places("finement")).toEqual([]);
  });

  it("quotes a line that has a word, with links as their text, cut around it when it is long", () => {
    const pad = "word ".repeat(60);
    roots = fixtureRoots({
      a: "# A {#a}\n\nOne.\n\nSee [the needle](./b.md#x) here.\n",
      b: `# B {#b}\n\n${pad}needle ${pad}\n`,
    });
    const [, short, , long = ""] = searchSpec("needle", roots).split("\n");
    expect(short).toBe("    See the needle here.");
    expect(long).toMatch(/^ {4}…(?:word )+needle (?:word )+\w+…$/);
    expect(long.length).toBeLessThan(170);
  });

  it("says how many more sections there are than it shows", () => {
    const many = Array.from({ length: 23 }, (_, i) => `## S${i} {#s${i}}\n\nA needle.\n`);
    roots = fixtureRoots({ a: `# A {#a}\n\n${many.join("\n")}` });
    expect(places("needle")).toHaveLength(20);
    expect(searchSpec("needle", roots)).toMatch(/\n3 more have them: add a word\.\n$/);
  });
});

describe("explain", () => {
  it("prints the entry of a code in either case, with the sections below it", () => {
    const entry =
      "## E0201 `type-mismatch` {#e0201}\n\nWrong type.\n\n### Cases {#cases}\n\nTwo.\n";
    expect(explain("E0201", roots)).toBe(entry);
    expect(explain("e0201", roots)).toBe(entry);
    expect(explain("W0212", roots)).toBe("## W0212 `never-fires` {#w0212}\n\nA warning.\n");
  });

  it.each(["E9999", "W0000", "language", "cases"])("has nothing for %s", (code) => {
    expect(explain(code, roots)).toBeNull();
  });

  it.each([
    ["e9999", "no entry for E9999 in the spec"],
    ["language", '"language" is not a diagnostic code such as E0201 or W0212'],
  ])("says why it has nothing for %s", (code, why) => {
    expect(unexplained(code)).toBe(why);
  });
});

describe("a spec that is not there", () => {
  it("is named by its directory", () => {
    const none = { skills: "", spec: join(tempDir(), "no-spec") };
    expect(missingSpec(none)).toBe(`found no spec pages in ${none.spec}`);
    expect(missingCatalog(none)).toBe(missingSpec(none));
  });

  it("is told apart from one without the errors", () => {
    rmSync(join(roots.spec, "errors"), { recursive: true });
    expect(missingSpec(roots)).toBeNull();
    expect(missingCatalog(roots)).toBe(`found no errors pages in ${roots.spec}`);
  });

  it("has nothing to say when it is there", () => {
    expect([missingSpec(roots), missingCatalog(roots)]).toEqual([null, null]);
  });
});

describe("the spec the CLI ships with", () => {
  it.each([
    ["type", "language/types#type"],
    ["slot", "language/slots#slot"],
    ["effect", "language/effects#effect"],
    ["reducer", "language/reducers#reducer"],
    ["tile", "language/tiles#tile"],
    ["route", "routing/routes#routes"],
    ["http", "http/requests#http"],
    ["form validation", "forms/validation#validation"],
  ])("answers a search for %j with %s first", (query, first) => {
    expect(searchSpec(query, docRoots()).split("  ")[0]).toBe(first);
  });
});

describe("kumiki spec / explain", () => {
  const env = () => ({ env: { KUMIKI_SPEC_DIR: roots.spec } });

  it.each<[string[], () => string]>([
    [["spec"], () => specListing(roots)],
    [["spec", "language/types"], () => TYPES],
    [["spec", "language/types", "refinement"], () => `${REFINEMENTS}\n`],
    [["spec", "language/types", "--outline"], () => read("language/types", { outline: true })],
    [
      ["spec", "--search", "condition", "refinement"],
      () => searchSpec("condition refinement", roots),
    ],
    [["explain", "e0201"], () => explain("E0201", roots) ?? ""],
  ])("%j prints what it names", SPAWN, (args, expected) => {
    const { stdout, code } = runCli(args, env());
    expect(code).toBe(0);
    expect(stdout).toBe(expected());
  });

  it.each([
    [["explain", "E9999"], "kumiki explain: no entry for E9999 in the spec"],
    [["spec", "nonsense"], 'kumiki spec: no spec page named "nonsense"'],
    [
      ["spec", "language/types", "nonsense"],
      'kumiki spec: no section "nonsense" in language/types',
    ],
    [["spec", "--outline"], "kumiki spec: --outline takes a page"],
    [["spec", "language/types", "1.2.1", "--outline"], "kumiki spec: --outline takes a page"],
  ])("%j exits 2, saying why", SPAWN, (args, message) => {
    const { stderr, code } = runCli(args, env());
    expect(code).toBe(2);
    expect(stderr).toContain(message);
  });

  it.each([
    [["explain", "E0201"], "kumiki explain"],
    [["spec", "--search", "type"], "kumiki spec"],
    [["spec", "language/types"], "kumiki spec"],
  ])("%j exits 1 when there is no spec, saying where it looked", SPAWN, (args, verb) => {
    const missing = join(tempDir(), "no-spec");
    const { stderr, code } = runCli(args, { env: { KUMIKI_SPEC_DIR: missing } });
    expect(code).toBe(1);
    expect(stderr).toContain(`${verb}: found no spec pages in ${missing}`);
  });

  it("read the spec the CLI ships with when KUMIKI_SPEC_DIR is empty", SPAWN, () => {
    const { stdout, code } = runCli(["explain", "E0201"], { env: { KUMIKI_SPEC_DIR: "" } });
    expect(code).toBe(0);
    expect(stdout).toBe(explain("E0201"));
  });
});
