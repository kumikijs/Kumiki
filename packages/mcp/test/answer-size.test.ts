import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { replaceDef, specDocs } from "@kumikijs/cli";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callOnce, errorMessage, type ToolResult, useWorkdir } from "./helpers/client.ts";

/** The most characters that the specification lets an answer about a program have. */
const LIMIT = 32_000;
const SIZE = 900;

const numbers = Array.from({ length: SIZE }, (_, i) => i);

/** A slot, and its name with two letters in the other's place, which `fix` takes for it. */
const slot = (i: number): string => `count${i}`;
const misspelt = (i: number): string => `cuont${i}`;

/** About 4,000 lines: as many slots, functions, reducers, tiles and tests, `SIZE` in all. */
function largeProgram({ read = slot }: { read?: (i: number) => string } = {}): string {
  const n = SIZE / 5;
  const each = (written: (i: number) => string): string =>
    numbers.slice(0, n).map(written).join("\n");
  return [
    each((i) => `slot ${slot(i)} : Int = 0\n`),
    each((i) => `fn f${i}(x: Int) -> Int =\n    x\n    + ${i === 0 ? "1" : `f${i - 1}(x)`}\n`),
    each((i) => `reducer r${i}\n    on=ui.click(B${i})\n    do= ${slot(i)} := ${read(i)} + 1\n`),
    each(
      (i) =>
        `tile B${i} = button(\n    text="Add one to the number that stands beside this button, which is number ${i}"\n)\n`,
    ),
    each(
      (i) =>
        `test t${i} =\n    reducer-test r${i}\n        given  = {slots: {${slot(i)}: 1}, event: {type: ui.click, target: B${i}}}\n        expect = {slots: {${slot(i)}: 2}, effects: []}\n`,
    ),
    `tile App = column(\n${each((i) => `    B${i},\n    text(f${n - 1}(${slot(i)}).show),`)}\n)\n`,
    'app Large\n    caps   = []\n    routes = {"/" -> App, "/404" -> App}\n    init   = []\n',
  ].join("\n");
}

const sizeOf = ({ items }: ToolResult): number => items.reduce((sum, item) => sum + item.length, 0);

describe("the answers about a large program", { timeout: 60_000 }, () => {
  const workdir = useWorkdir();
  let file = "";
  beforeEach(() => {
    file = join(workdir.path, "large.kumiki");
  });
  const write = (source: string): void => writeFileSync(file, source);

  it("list the definitions in parts, each of which says where the next one starts", async () => {
    write(largeProgram());
    const names: string[] = [];
    for (let from: number | undefined = 1; from !== undefined; ) {
      const res: ToolResult = await callOnce("kumiki_list", { path: file, from });
      expect(sizeOf(res)).toBeLessThanOrEqual(LIMIT);
      const [rows = "", leftOut] = res.items;
      names.push(...rows.split("\n").map((row) => row.split("  ")[0] ?? ""));
      const next: string | undefined =
        /^left out: \d+ of 902 definitions\. Call again with from: (\d+), or for one layer\.$/.exec(
          leftOut ?? "",
        )?.[1];
      from = next === undefined ? undefined : Number(next);
    }
    expect(names).toHaveLength(902);
    expect(new Set(names).size).toBe(902);
  });

  it("show a definition with the nearest of its dependencies, and name what is left out", async () => {
    write(largeProgram());
    const res = await callOnce("kumiki_view", { path: file, name: "tile.App", withDeps: true });
    expect(sizeOf(res)).toBeLessThanOrEqual(LIMIT);
    const [shown = "", leftOut] = res.items;
    expect(shown.split("\n\n").at(-1)).toMatch(/^tile App = column\(/);
    expect(shown).toContain("tile B179 =");
    expect(shown).toContain("fn f179(");
    expect(leftOut).toMatch(
      /^left out: \d+ of 541 definitions\. View them by name: fn\.f\d+, .*, and \d+ more that these lead to\.$/,
    );
  });

  it("show a definition alone as it is, and a few dependencies with nothing left out", async () => {
    write(largeProgram());
    expect((await callOnce("kumiki_view", { path: file, name: "slot.count1" })).items).toEqual([
      "slot count1 : Int = 0",
    ]);
    const res = await callOnce("kumiki_view", { path: file, name: "reducer.r1", withDeps: true });
    expect(res.items).toHaveLength(1);
  });

  it("tell of one repair in a few lines", async () => {
    write(largeProgram({ read: (i) => (i === 3 ? misspelt(i) : slot(i)) }));
    const plan = await callOnce("kumiki_fix", { path: file });
    const res = await callOnce("kumiki_fix", { path: file, apply: true });
    expect([sizeOf(plan), sizeOf(res)].every((size) => size < 1_000)).toBe(true);
    expect(JSON.parse(res.body)).toMatchObject({ applied: 1, remaining: [] });
  });

  it("count the repairs and the errors that they leave out", async () => {
    write(largeProgram({ read: (i) => (i % 2 === 0 ? misspelt(i) : `nowhere-${i}`) }));
    const plan = await callOnce("kumiki_fix", { path: file });
    expect(sizeOf(plan)).toBeLessThanOrEqual(LIMIT);

    const res = await callOnce("kumiki_fix", { path: file, apply: true });
    expect(sizeOf(res)).toBeLessThanOrEqual(LIMIT);
    const { applied, patches, remaining, leftOut } = JSON.parse(res.body);
    expect(applied).toBe(90);
    expect(patches.length + (leftOut.patches ?? 0)).toBe(90);
    expect(remaining.length + (leftOut.remaining ?? 0)).toBe(90);
    expect(Object.values(leftOut).every((n) => Number(n) > 0)).toBe(true);
  });

  it("put the errors of a check before its warnings, and count what they leave out", async () => {
    write(largeProgram({ read: (i) => `nowhere-to-be-found-${i} + nobody-knows-it-${i}` }));
    const res = await callOnce("kumiki_check", { path: file });
    expect(res.isError).toBe(true);
    expect(sizeOf(res)).toBeLessThanOrEqual(LIMIT);
    const [list = "", leftOut] = res.items;
    const shown = JSON.parse(list) as { severity: string }[];
    expect(shown.every((d) => d.severity === "error")).toBe(true);
    expect(leftOut).toMatch(
      /^left out: \d+ of \d+ diagnostics, \d+ of them errors\. Repair some of the others, then call again\.$/,
    );
  });

  it("repair a test without the text of the program", async () => {
    write(largeProgram().replace("count7 := count7 + 1", "count7 := count7 + 3"));
    const args = { path: file, testName: "t7", apply: true };
    const before = readFileSync(file, "utf8");
    const res = await callOnce("kumiki_auto_patch", { ...args, includeSource: true });
    expect(JSON.parse(res.body)).toMatchObject({
      status: "applied",
      before,
      after: readFileSync(file, "utf8"),
    });

    write(before);
    const short = await callOnce("kumiki_auto_patch", args);
    expect(JSON.parse(short.body)).toMatchObject({ status: "applied" });
    expect(sizeOf(short)).toBeLessThan(1_500);
  });

  it("put the failing tests first", async () => {
    write(largeProgram().replace("count170 := count170 + 1", "count170 := count170 + 3"));
    const res = await callOnce("kumiki_test", { path: file });
    expect(sizeOf(res)).toBeLessThanOrEqual(LIMIT);
    expect(JSON.parse(res.body)).toMatchObject({
      total: 180,
      failed: 1,
      results: { 0: { name: "t170" } },
    });
  });

  it("name the edit, and the first of the errors that were there before it", async () => {
    const read = (i: number): string => `reducer r${i} on=ui.click(B) do= n := missing${i}\n`;
    write(`slot n : Int = 0\n${Array.from({ length: 600 }, (_, i) => read(i)).join("")}`);
    const res = await callOnce("kumiki_add", {
      path: file,
      layer: "slot",
      name: "other",
      body: "Int = 1",
    });
    expect(res.isError).toBe(false);
    expect(sizeOf(res)).toBeLessThanOrEqual(LIMIT);
    expect(res.body).toMatch(/^added slot\.other {2}\(op_/);
    expect(res.body).toMatch(/\nleft out: \d+ of \d+ lines\.$/);
  });

  it("give the latest edits of a definition", async () => {
    write('slot count : Text = ""\n');
    const ids = numbers
      .slice(0, 12)
      .map((i) => replaceDef(file, "slot.count", `Text = "${"x".repeat(4_000)}${i}"`).opId);
    const res = await callOnce("kumiki_history", { path: file, name: "slot.count" });
    expect(sizeOf(res)).toBeLessThanOrEqual(LIMIT);
    expect(JSON.parse(res.items[0] ?? "").at(-1)["op-id"]).toBe(ids.at(-1));
    expect(res.items[1]).toMatch(
      /^left out: the \d+ oldest of 12 edits\. .*large\.kumiki\.kumiki-ops\.jsonl has them\.$/,
    );
  });

  it("list the errors a run stops at up to the limit", async () => {
    write(largeProgram({ read: (i) => `nowhere-to-be-found-${i} + nobody-knows-it-${i}` }));
    const res = await callOnce("kumiki_test", { path: file });
    expect(sizeOf(res)).toBeLessThanOrEqual(LIMIT);
    expect(errorMessage(res.body)).toMatch(/\nleft out: \d+ of \d+ lines\.$/);
  });
});

describe("kumiki_spec_get", () => {
  const workdir = useWorkdir();

  it("answers every page of the specification within the limit", async () => {
    for (const doc of specDocs()) {
      const res = await callOnce("kumiki_spec_get", { doc });
      expect([doc, sizeOf(res) <= LIMIT]).toEqual([doc, true]);
    }
  });

  it("answers a page too long for one answer with its outline, and then a section of it", async () => {
    const long = "A long line of the text of this section.\n".repeat(500);
    writeFileSync(
      join(workdir.path, "long.md"),
      `# 1.1 Long {#long}\n\n## 1.1.1 First {#first}\n\n${long}\n### Below {#below}\n\n${long}\n## 1.1.2 Second {#second}\n\nShort.\n`,
    );
    vi.stubEnv("KUMIKI_SPEC_DIR", workdir.path);

    const outline = ["  1.1.1 First   #first   40.1 KB", "    Below       #below   20.0 KB"];
    const why =
      "This is the outline of long, whose 40.1 KB are too long for one answer. Read a section of it, by its number, its heading or its id.";
    expect((await callOnce("kumiki_spec_get", { doc: "long" })).body.split("\n")).toEqual([
      why,
      "",
      "1.1 Long        #long    40.1 KB",
      ...outline,
      "  1.1.2 Second  #second  34 B",
      "",
    ]);
    expect((await callOnce("kumiki_spec_get", { doc: "long", section: "first" })).body).toContain(
      "Below",
    );
    expect((await callOnce("kumiki_spec_get", { doc: "long#second" })).body).toBe(
      "## 1.1.2 Second {#second}\n\nShort.\n",
    );
    vi.unstubAllEnvs();
  });

  it("answers with the outline of a page that is asked for", async () => {
    const res = await callOnce("kumiki_spec_get", { doc: "language/types", outline: true });
    expect(res.body).toMatch(/^1\.3 The type Layer +#\S+ +[\d.]+ KB\n {2}1\.3\.1 /);
  });
});
