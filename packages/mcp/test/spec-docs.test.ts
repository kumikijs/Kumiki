import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUIDES, guideRoots, readGuide, specDocs, unknownTopic } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { callOnce, errorMessage } from "./helpers/client.ts";

describe("kumiki_guide", () => {
  it.each([
    ...GUIDES.map((g) => g.name),
    "E0201",
    "language",
  ])("answers %s with what `kumiki guide` prints", async (topic) => {
    const got = await callOnce("kumiki_guide", { topic });
    expect(got.isError).toBe(false);
    expect(got.body).toBe(readGuide(topic)?.text);
  });

  it("lists the topics when given none", async () => {
    const got = await callOnce("kumiki_guide", {});
    expect(got.isError).toBe(false);
    for (const g of GUIDES) expect(got.body).toContain(g.name);
  });

  it("flags a topic it does not have", async () => {
    const got = await callOnce("kumiki_guide", { topic: "nonsense" });
    expect(got.isError).toBe(true);
    expect(errorMessage(got.body)).toBe(unknownTopic("nonsense"));
  });
});

describe("kumiki_spec_list", () => {
  it("lists the documents of the spec the CLI ships with", async () => {
    const got = await callOnce("kumiki_spec_list", {});
    expect(got.isError).toBe(false);
    expect(got.body.split("\n")).toEqual(specDocs().map((d) => `${d}.md`));
    expect(got.body.split("\n")).toContain("language.md");
  });
});

describe("kumiki_spec_search", () => {
  it("finds a line by its text, naming the document and the line number", async () => {
    const sentence = "Multiple subscriptions to the same event are allowed.";
    const lines = readFileSync(join(guideRoots().spec, "language.md"), "utf8").split(/\r?\n/);
    const line = lines.findIndex((l) => l.includes(sentence)) + 1;
    expect(line).toBeGreaterThan(0);
    const got = await callOnce("kumiki_spec_search", { query: sentence.toLowerCase() });
    expect(got.isError).toBe(false);
    expect(got.body).toContain(`language.md:${line}  `);
  });
});

describe("kumiki_spec_get", () => {
  it("returns a document by bare name and flags a name that matches none", async () => {
    const hit = await callOnce("kumiki_spec_get", { doc: "language" });
    expect(hit.isError).toBe(false);
    expect(hit.body).toBe(readGuide("language")?.text);
    const miss = await callOnce("kumiki_spec_get", { doc: "langauge" });
    expect(miss.isError).toBe(true);
    expect(miss.body).toContain('no spec document named \\"langauge\\"');
  });
});
