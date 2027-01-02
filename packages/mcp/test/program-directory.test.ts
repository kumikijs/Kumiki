import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  call,
  callOnce,
  errorMessage,
  listTools,
  useWorkdir,
  withClient,
} from "./helpers/client.ts";

const FILES = {
  "app.kumiki":
    'app A\n    caps   = []\n    routes = {"/" -> App, "/404" -> App}\n    init   = []\n',
  "count/slots.kumiki": "slot count : Int = 0\n",
  "count/tiles.kumiki":
    'tile Inc = button(text="+1")\ntile App = column(Inc, text(count))\n\nreducer inc on=ui.click(Inc) do= count := count + 1\n',
};

/** `count/tiles.kumiki`, reading a slot by a name none has. */
const TYPO = FILES["count/tiles.kumiki"].replace("text(count)", "text(coutn)");

describe("a program in several files", () => {
  const workdir = useWorkdir();

  function program(files: Record<string, string> = {}): string {
    const dir = join(workdir.path, "app.kumiki");
    for (const [path, text] of Object.entries({ ...FILES, ...files })) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return dir;
  }

  const read = (dir: string, file: string): string => readFileSync(join(dir, file), "utf8");

  it.each([
    "kumiki_check",
    "kumiki_build",
    "kumiki_smoke",
  ])("%s takes its directory", async (tool) => {
    const res = await callOnce(tool, { path: program() });
    expect(res).toMatchObject({ isError: false, body: expect.stringMatching(/^(build )?ok\b/) });
  });

  it("is refused by every tool that is given one file of it", async () => {
    const dir = program();
    const path = join(dir, "count/slots.kumiki");
    /** What each tool needs besides the path. */
    const rest: Record<string, Record<string, unknown>> = {
      kumiki_run_scenario: { scenario: { steps: [] } },
      kumiki_auto_patch: { testName: "t" },
      kumiki_view: { name: "slot.count" },
      kumiki_refs: { name: "slot.count" },
      kumiki_add: { layer: "slot", name: "step", body: "Int = 1" },
      kumiki_replace: { name: "slot.count", body: "Int = 1" },
      kumiki_edit: { name: "slot.count", patch: { find: "0", replace: "1" } },
      kumiki_rename: { name: "slot.count", newName: "total" },
      kumiki_remove: { name: "slot.count" },
      kumiki_patch_apply: { ops: [{ op: "remove", layer: "slot", name: "count" }] },
      kumiki_history: { name: "slot.count" },
      kumiki_revert: { opId: "op-1" },
      kumiki_lock: { agent: "agent-1", pattern: "slot.*" },
      kumiki_unlock: { agent: "agent-1" },
      kumiki_episode: { episodeId: "e-1" },
    };
    const tools = (await listTools()).filter((t) => t.inputSchema.properties?.path !== undefined);

    const refusals = await withClient(async (client) => {
      const out: [string, string][] = [];
      for (const { name } of tools) {
        const res = await call(client, name, { path, ...rest[name] });
        out.push([name, res.isError ? errorMessage(res.body) : "accepted"]);
      }
      return out;
    });

    expect(refusals).toEqual(
      tools.map(({ name }) => [
        name,
        expect.stringContaining(
          `"${path}" is one file of the program "${dir}": name that directory in its place`,
        ),
      ]),
    );
    expect(read(dir, "count/slots.kumiki")).toBe(FILES["count/slots.kumiki"]);
  });

  it("lists each definition at its lines of its file", async () => {
    const res = await callOnce("kumiki_list", { path: program() });
    expect(res.body.split("\n")).toEqual([
      "app.A  (app.kumiki lines 1-4)",
      "slot.count  (count/slots.kumiki lines 1-1)",
      "tile.Inc  (count/tiles.kumiki lines 1-1)",
      "tile.App  (count/tiles.kumiki lines 2-2)",
      "reducer.inc  (count/tiles.kumiki lines 4-4)",
    ]);
  });

  it("says which line of which file refers to a definition", async () => {
    const res = await callOnce("kumiki_refs", { path: program(), name: "slot.count" });
    expect(res.body.split("\n")).toEqual([
      "tile.App @ count/tiles.kumiki line 2",
      "reducer.inc @ count/tiles.kumiki line 4",
    ]);
  });

  it("adds a definition to the file it is given", async () => {
    const dir = program();
    const res = await callOnce("kumiki_add", {
      path: dir,
      layer: "slot",
      name: "step",
      file: "count/slots.kumiki",
      body: "Int = 1",
    });
    expect(res).toMatchObject({ isError: false, body: expect.stringMatching(/^added slot.step/) });
    expect(read(dir, "count/slots.kumiki")).toBe("slot count : Int = 0\n\nslot step : Int = 1\n");
  });

  it("reports a diagnostic with its file, and the line there", async () => {
    const res = await callOnce("kumiki_check", { path: program({ "count/tiles.kumiki": TYPO }) });
    expect(res.isError).toBe(true);
    expect(JSON.parse(res.body)).toEqual([
      expect.objectContaining({ code: "E0103", file: "count/tiles.kumiki", line: 2, col: 29 }),
    ]);
  });

  it("gives the text of each file before and after a repair", async () => {
    const dir = program({ "count/tiles.kumiki": TYPO });
    const res = await callOnce("kumiki_fix", { path: dir, apply: true, includeSource: true });
    expect(JSON.parse(res.body)).toMatchObject({
      applied: 1,
      before: { ...FILES, "count/tiles.kumiki": TYPO },
      after: FILES,
    });
    expect(read(dir, "count/tiles.kumiki")).toBe(FILES["count/tiles.kumiki"]);
  });
});
