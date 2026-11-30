import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listSkills, readSkill, unknownSkill } from "@kumikijs/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOnce, errorMessage, useWorkdir } from "./helpers/client.ts";

// The spec tools read the spec KUMIKI_SPEC_DIR names, so each test points it at a fixture spec
// of its own; the skills are the ones the CLI ships.

const workdir = useWorkdir();
let spec = "";

beforeEach(() => {
  spec = join(workdir.path, "spec");
  mkdirSync(spec);
  writeFileSync(
    join(spec, "errors.md"),
    "# Errors\n\n## E02xx — Types\n\n### E0201 `type-mismatch`\n\nA value has the wrong type.\n",
  );
  writeFileSync(join(spec, "language.md"), "# Language\n\nA reducer subscribes to an event.\n");
  vi.stubEnv("KUMIKI_SPEC_DIR", spec);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("kumiki_skills_list", () => {
  it("lists every skill, one per line with its description", async () => {
    const got = await callOnce("kumiki_skills_list", {});
    expect(got.isError).toBe(false);
    expect(got.body.split("\n")).toEqual(listSkills().map((s) => `${s.name}  ${s.description}`));
    expect(got.body).toMatch(/^author {2}\S/m);
  });
});

describe("kumiki_skills_get", () => {
  it.each(
    listSkills().map((s) => s.name),
  )("answers %s as `kumiki skills get` does", async (name) => {
    const got = await callOnce("kumiki_skills_get", { name });
    expect(got.isError).toBe(false);
    expect(got.body).toBe(readSkill(name));
  });

  it("flags a skill it does not have", async () => {
    const got = await callOnce("kumiki_skills_get", { name: "nonsense" });
    expect(got.isError).toBe(true);
    expect(errorMessage(got.body)).toBe(unknownSkill("nonsense"));
  });
});

describe("kumiki_explain", () => {
  it("answers a code with its entry in the catalog KUMIKI_SPEC_DIR names", async () => {
    const got = await callOnce("kumiki_explain", { code: "e0201" });
    expect(got.isError).toBe(false);
    expect(got.body).toBe("### E0201 `type-mismatch`\n\nA value has the wrong type.\n");
  });

  it.each([
    ["E9999", "no entry for E9999 in the error catalog"],
    ["language", '"language" is not a diagnostic code such as E0201 or W0212'],
  ])("flags %s", async (code, why) => {
    const got = await callOnce("kumiki_explain", { code });
    expect(got.isError).toBe(true);
    expect(errorMessage(got.body)).toBe(why);
  });
});

describe("kumiki_spec_list / kumiki_spec_get / kumiki_spec_search", () => {
  it("lists the documents by name, one per line", async () => {
    const got = await callOnce("kumiki_spec_list", {});
    expect(got).toMatchObject({ isError: false, body: "errors\nlanguage" });
  });

  it("returns a document by its name, with or without .md", async () => {
    for (const doc of ["language", "language.md"]) {
      const got = await callOnce("kumiki_spec_get", { doc });
      expect(got).toMatchObject({
        isError: false,
        body: "# Language\n\nA reducer subscribes to an event.\n",
      });
    }
  });

  it("flags a document it does not have, naming the ones there are", async () => {
    const got = await callOnce("kumiki_spec_get", { doc: "langauge" });
    expect(got.isError).toBe(true);
    expect(errorMessage(got.body)).toBe(
      'no spec document named "langauge". Documents: errors, language.',
    );
  });

  it("finds a line by its text, in either case, naming the document and the line", async () => {
    const got = await callOnce("kumiki_spec_search", { query: "SUBSCRIBES" });
    expect(got).toMatchObject({
      isError: false,
      body: "language.md:3  A reducer subscribes to an event.",
    });
  });
});

describe("a spec that is not there", () => {
  it.each([
    ["kumiki_explain", { code: "E0201" }],
    ["kumiki_spec_list", {}],
    ["kumiki_spec_get", { doc: "language" }],
    ["kumiki_spec_search", { query: "reducer" }],
  ])("%s says where it looked", async (tool, args) => {
    const missing = join(workdir.path, "no-spec");
    vi.stubEnv("KUMIKI_SPEC_DIR", missing);
    const got = await callOnce(tool, args);
    expect(got.isError).toBe(true);
    expect(errorMessage(got.body)).toBe(`found no spec documents in ${missing}`);
  });
});
