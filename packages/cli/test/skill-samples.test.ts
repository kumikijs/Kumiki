import { writeFileSync } from "node:fs";
import { validateScenario } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { httpFixturePath, readHttpFixture } from "../src/harness.ts";
import { listSkills, readSkill } from "../src/skills.ts";
import { smokeSource } from "../src/smoke.ts";
import { seed } from "./helpers/files.ts";

// An agent copies what a skill shows, so a sample that the toolchain refuses teaches a mistake.
// Each sample is given to the part of the toolchain that would read it.

const FENCE = /^[ \t]*```(\w+)\r?\n([\s\S]*?)^[ \t]*```/gm;

/** Every fenced block of `language` in the skills this CLI ships, with the skill it is in. */
function samples(language: string): Array<[skill: string, text: string]> {
  return listSkills().flatMap(({ name }) =>
    [...(readSkill(name) ?? "").matchAll(FENCE)]
      .filter((block) => block[1] === language)
      .map((block): [string, string] => [name, block[2] ?? ""]),
  );
}

const json = samples("json").map(([skill, text]): [string, object] => [skill, JSON.parse(text)]);
const isScenario = (doc: object): boolean => "steps" in doc;

describe("the samples in the skills this CLI ships", () => {
  it.each(
    samples("kumiki").filter(([, source]) => /^app /m.test(source)),
  )("the program in `%s` compiles without a warning and survives smoke", async (_, source) => {
    const report = await smokeSource(source);
    expect({ ok: report.ok, issues: report.issues, warnings: report.warnings }).toEqual({
      ok: true,
      issues: [],
      warnings: [],
    });
  });

  it.each(json.filter(([, doc]) => isScenario(doc)))("the scenario in `%s` is one", (_, doc) => {
    expect(validateScenario(doc)).toEqual([]);
  });

  it.each(
    json.filter(([, doc]) => !isScenario(doc)),
  )("the HTTP fixture in `%s` is one", (_, doc) => {
    const source = seed("");
    writeFileSync(httpFixturePath(source), JSON.stringify(doc));
    expect(readHttpFixture(source)).toEqual(doc);
  });

  it("are of each kind", () => {
    expect({
      programs: samples("kumiki").some(([, source]) => /^app /m.test(source)),
      scenarios: json.some(([, doc]) => isScenario(doc)),
      fixtures: json.some(([, doc]) => !isScenario(doc)),
    }).toEqual({ programs: true, scenarios: true, fixtures: true });
  });
});
