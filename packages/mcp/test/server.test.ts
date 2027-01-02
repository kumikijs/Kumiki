import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { call, callOnce, listTools, useWorkdir, withClient } from "./helpers/client.ts";

const manifest = join(dirname(fileURLToPath(import.meta.url)), "../package.json");

describe("what a client is told of the server", () => {
  it("is the version of its package", async () => {
    const { version } = JSON.parse(readFileSync(manifest, "utf8")) as { version: string };
    expect(await withClient(async (client) => client.getServerVersion())).toEqual({
      name: "kumiki",
      version,
    });
  });

  it("is how to work, by tools that it has", async () => {
    const instructions = (await withClient(async (client) => client.getInstructions())) ?? "";
    const named: string[] = instructions.match(/kumiki_\w+/g) ?? [];

    expect((await listTools()).map((t) => t.name)).toEqual(expect.arrayContaining(named));
    expect(named).toEqual(
      expect.arrayContaining([
        "kumiki_skills_get",
        "kumiki_add",
        "kumiki_replace",
        "kumiki_check",
        "kumiki_smoke",
        "kumiki_run_scenario",
        "kumiki_explain",
      ]),
    );
    expect(named.indexOf("kumiki_skills_get")).toBe(0);
  });

  it("is of each tool whether it only reads, only adds, or changes what is there", async () => {
    const byAccess: Record<string, string[]> = { reads: [], adds: [], changes: [] };
    for (const { name, annotations } of await listTools()) {
      const access = annotations?.readOnlyHint
        ? "reads"
        : annotations?.destructiveHint
          ? "changes"
          : "adds";
      byAccess[access]?.push(name.replace("kumiki_", ""));
    }
    expect(byAccess).toEqual({
      reads: expect.arrayContaining([
        "check",
        "smoke",
        "run_scenario",
        "test",
        "list",
        "view",
        "refs",
        "history",
        "explain",
        "spec_get",
      ]),
      adds: ["add", "lock"],
      changes: [
        "build",
        "replace",
        "remove",
        "rename",
        "edit",
        "patch_apply",
        "revert",
        "unlock",
        "fix",
        "auto_patch",
      ],
    });
  });
});

describe("an argument that a tool does not have", () => {
  const workdir = useWorkdir();

  it.each<[string, Record<string, unknown>, string]>([
    [
      "kumiki_check",
      { source: "", strict_a11y: true },
      'unknown argument "strict_a11y": did you mean "strictA11y"?',
    ],
    ["kumiki_spec_list", { page: 2 }, 'unknown argument "page"; the arguments are: none'],
  ])("%s refuses %j", async (tool, args, message) => {
    const res = await callOnce(tool, args);
    expect(res).toMatchObject({ isError: true, body: expect.stringContaining(message) });
  });

  it("keeps a tool from writing", async () => {
    const path = join(workdir.path, "app.kumiki");
    await withClient(async (client) => {
      await call(client, "kumiki_add", { path, layer: "slot", name: "count", body: "Int = 0" });
      const res = await call(client, "kumiki_remove", { path, name: "slot.count", force: true });
      expect(res).toMatchObject({
        isError: true,
        body: expect.stringContaining(
          'unknown argument "force"; the arguments are: path, name, cascade, author',
        ),
      });
    });
    expect(readFileSync(path, "utf8")).toBe("slot count : Int = 0\n");
  });
});
