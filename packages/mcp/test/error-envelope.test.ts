import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { call, useWorkdir, withClient } from "./helpers/client.ts";

/** A value for every required argument of a tool other than `path`. */
const ARGS: Record<string, Record<string, unknown>> = {
  kumiki_add: { layer: "slot", name: "x", body: ": Int = 0" },
  kumiki_replace: { name: "slot.x", body: ": Int = 1" },
  kumiki_remove: { name: "slot.x" },
  kumiki_rename: { name: "slot.x", newName: "y" },
  kumiki_edit: { name: "slot.x", patch: { find: "0", replace: "1" } },
  kumiki_patch_apply: { ops: [{ op: "remove", layer: "slot", name: "x" }] },
  kumiki_view: { name: "slot.x" },
  kumiki_refs: { name: "slot.x" },
  kumiki_history: { name: "slot.x" },
  kumiki_auto_patch: { testName: "t" },
  kumiki_run_scenario: { scenario: { steps: [] } },
  kumiki_episode: { episodeId: "ep_0001" },
  kumiki_revert: { opId: "op_0001" },
  kumiki_lock: { agent: "agent-1", pattern: "slot.*" },
  kumiki_unlock: { agent: "agent-1" },
};

describe("failure reporting", () => {
  const workdir = useWorkdir();

  it.each([
    ["does not exist", "none.kumiki", () => {}, (path: string) => `File "${path}" not found`],
    [
      "is a directory named as no program is",
      "src",
      (path: string) => mkdirSync(path),
      (path: string) =>
        `"${path}" is a directory, and only one whose name ends in ".kumiki" is a program`,
    ],
  ])("every tool that opens a file reports a path that %s in the JSON error envelope, naming it", async (what, name, make, message) => {
    await withClient(async (client) => {
      const { tools } = await client.listTools();
      const withPath = tools.filter(
        (t) =>
          (t.inputSchema.properties as Record<string, unknown> | undefined)?.path !== undefined,
      );
      expect(withPath.map((t) => t.name)).toEqual(
        expect.arrayContaining(["kumiki_check", "kumiki_fix", "kumiki_auto_patch"]),
      );
      expect(withPath.length).toBeGreaterThan(14);
      const target = join(workdir.path, name);
      make(target);
      for (const t of withPath) {
        // It begins a program where there is none.
        if (t.name === "kumiki_add" && name === "none.kumiki") continue;
        const res = await call(client, t.name, {
          path: target,
          ...(ARGS[t.name] ?? {}),
        });
        expect(res.isError, `${t.name} reported a path that ${what} as success`).toBe(true);
        const parsed = JSON.parse(res.body) as { error?: { kind: string; message: string } };
        expect(parsed.error, t.name).toEqual({
          kind: "error",
          message: message(target),
        });
      }
    });
  });
});
