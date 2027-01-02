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
  for (const chapter of ["language", "errors"]) mkdirSync(join(spec, chapter), { recursive: true });
  writeFileSync(
    join(spec, "errors", "types.md"),
    "# 2.1 Types\n\n## E0201 `type-mismatch` {#e0201}\n\nA value has the wrong type.\n",
  );
  writeFileSync(
    join(spec, "language", "reducers.md"),
    "# 1.1 Reducers {#reducer}\n\nA reducer subscribes to an event.\n\n## 1.1.1 Scope {#scope}\n\nA name.\n",
  );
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
  it("answers a code with its entry in the spec KUMIKI_SPEC_DIR names", async () => {
    const got = await callOnce("kumiki_explain", { code: "e0201" });
    expect(got.isError).toBe(false);
    expect(got.body).toBe("## E0201 `type-mismatch` {#e0201}\n\nA value has the wrong type.\n");
  });

  it.each([
    ["E9999", "no entry for E9999 in the spec"],
    ["language", '"language" is not a diagnostic code such as E0201 or W0212'],
  ])("flags %s", async (code, why) => {
    const got = await callOnce("kumiki_explain", { code });
    expect(got.isError).toBe(true);
    expect(errorMessage(got.body)).toBe(why);
  });
});

describe("kumiki_spec_list / kumiki_spec_get / kumiki_spec_search", () => {
  it("lists the pages, one per line with its size and title", async () => {
    const got = await callOnce("kumiki_spec_list", {});
    expect(got).toMatchObject({
      isError: false,
      body: "language/reducers  95 B  1.1 Reducers\nerrors/types       76 B  2.1 Types",
    });
  });

  it.each([
    { doc: "language/reducers", section: "scope" },
    { doc: "language/reducers", section: "1.1.1" },
    { doc: "language/reducers#scope" },
  ])("returns the section that %j names", async (args) => {
    const got = await callOnce("kumiki_spec_get", args);
    expect(got).toMatchObject({ isError: false, body: "## 1.1.1 Scope {#scope}\n\nA name.\n" });
  });

  it("returns a page whole without a section", async () => {
    const got = await callOnce("kumiki_spec_get", { doc: "language/reducers" });
    expect(got.isError).toBe(false);
    expect(got.body).toMatch(/^# 1\.1 Reducers \{#reducer\}\n[\s\S]*\nA name\.\n$/);
  });

  it("flags a page it does not have", async () => {
    const got = await callOnce("kumiki_spec_get", { doc: "langauge" });
    expect(got.isError).toBe(true);
    expect(errorMessage(got.body)).toMatch(/^no spec page named "langauge"\./);
  });

  it("finds the sections that have every word, in either case and any order", async () => {
    const got = await callOnce("kumiki_spec_search", { query: "event SUBSCRIBES" });
    expect(got).toMatchObject({
      isError: false,
      body: "language/reducers#reducer  1.1 Reducers\n    A reducer subscribes to an event.\n",
    });
  });
});

describe("a spec that is not there", () => {
  it.each([
    ["kumiki_explain", { code: "E0201" }],
    ["kumiki_spec_list", {}],
    ["kumiki_spec_get", { doc: "language/reducers" }],
    ["kumiki_spec_search", { query: "reducer" }],
  ])("%s says where it looked", async (tool, args) => {
    const missing = join(workdir.path, "no-spec");
    vi.stubEnv("KUMIKI_SPEC_DIR", missing);
    const got = await callOnce(tool, args);
    expect(got.isError).toBe(true);
    expect(errorMessage(got.body)).toBe(`found no spec pages in ${missing}`);
  });
});
