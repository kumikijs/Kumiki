import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  docRoots,
  explain,
  listSkills,
  readSkill,
  readSpec,
  specDocs,
  unexplained,
  unknownSkill,
  unknownSpecDoc,
} from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { callOnce, errorMessage } from "./helpers/client.ts";

// Each tool answers with what the CLI verb of the same name prints.

describe("kumiki_skills_list", () => {
  it("lists every skill with its description", async () => {
    const got = await callOnce("kumiki_skills_list", {});
    expect(got.isError).toBe(false);
    expect(got.body.split("\n")).toEqual(listSkills().map((s) => `${s.name}  ${s.description}`));
    expect(got.body).toMatch(/^author {2}/m);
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
  it("answers a code with its entry in the error catalog", async () => {
    const got = await callOnce("kumiki_explain", { code: "E0201" });
    expect(got.isError).toBe(false);
    expect(got.body).toBe(explain("E0201"));
  });

  it.each(["E9999", "language"])("flags %s", async (code) => {
    const got = await callOnce("kumiki_explain", { code });
    expect(got.isError).toBe(true);
    expect(errorMessage(got.body)).toBe(unexplained(code));
  });
});

describe("kumiki_spec_list", () => {
  it("lists the documents of the spec the CLI ships with", async () => {
    const got = await callOnce("kumiki_spec_list", {});
    expect(got.isError).toBe(false);
    expect(got.body.split("\n")).toEqual(specDocs());
    expect(got.body.split("\n")).toContain("language");
  });
});

describe("kumiki_spec_get", () => {
  it("returns a document by bare name and flags a name that matches none", async () => {
    const hit = await callOnce("kumiki_spec_get", { doc: "language" });
    expect(hit.isError).toBe(false);
    expect(hit.body).toBe(readSpec("language"));
    const miss = await callOnce("kumiki_spec_get", { doc: "langauge" });
    expect(miss.isError).toBe(true);
    expect(errorMessage(miss.body)).toBe(unknownSpecDoc("langauge"));
  });
});

describe("kumiki_spec_search", () => {
  it("finds a line by its text, naming the document and the line number", async () => {
    const sentence = "Multiple subscriptions to the same event are allowed.";
    const lines = readFileSync(join(docRoots().spec, "language.md"), "utf8").split(/\r?\n/);
    const line = lines.findIndex((l) => l.includes(sentence)) + 1;
    expect(line).toBeGreaterThan(0);
    const got = await callOnce("kumiki_spec_search", { query: sentence.toLowerCase() });
    expect(got.isError).toBe(false);
    expect(got.body).toContain(`language.md:${line}  `);
  });
});
