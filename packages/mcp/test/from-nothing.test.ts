import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { describe, expect, it } from "vitest";
import { call, callOnce, errorMessage, useWorkdir, withClient } from "./helpers/client.ts";

const APP = '\n    caps   = []\n    routes = {"/" -> App, "/404" -> App}\n    init   = []';

/** The text a call that succeeds answers with. */
async function done(client: Client, tool: string, args: Record<string, unknown>): Promise<string> {
  const res = await call(client, tool, args);
  expect(res).toMatchObject({ isError: false });
  return res.body;
}

describe("an agent with the tools alone", { timeout: 60_000 }, () => {
  const workdir = useWorkdir();

  it("writes a program from nothing, breaks it, takes the edit back and builds it", async () => {
    await withClient(async (client) => {
      const path = join(workdir.path, "app.kumiki");
      const outDir = join(workdir.path, "out");
      const add = (layer: string, name: string, body: string): Promise<string> =>
        done(client, "kumiki_add", { path, layer, name, body });

      expect(await add("slot", "count", "Int = 0")).toContain(`began the program ${path}`);
      await add("tile", "Inc", 'button(text="+1")');
      await add("tile", "App", "column(text(count.show), Inc)");
      await add("reducer", "inc", "on=ui.click(Inc) do= count := count + 1");
      await add("app", "Counter", APP);
      expect(await done(client, "kumiki_check", { path })).toMatch(/^ok/);

      const working = readFileSync(path, "utf8");
      const broken = await done(client, "kumiki_replace", {
        path,
        name: "reducer.inc",
        body: "on=ui.click(Inc) do= count := count - 1",
      });
      const steps = [{ do: { clickText: "+1" }, expect: { state: { count: 1 } } }];
      const scenario = { path, scenario: { steps } };
      expect((await call(client, "kumiki_run_scenario", scenario)).isError).toBe(true);

      const opId = /op_\w+/.exec(broken)?.[0];
      expect(await done(client, "kumiki_revert", { path, opId })).toMatch(`reverted ${opId}`);
      expect(readFileSync(path, "utf8")).toBe(working);
      await done(client, "kumiki_run_scenario", scenario);

      expect(await done(client, "kumiki_build", { path, outDir })).toMatch(
        /^Wrote \S+\/out\/index\.html, app\.js, runtime\/ \(core, /,
      );
      expect(readdirSync(outDir).sort()).toEqual(["app.js", "index.html", "runtime"]);
      expect(readFileSync(join(outDir, "index.html"), "utf8")).toContain("app.js");
    });
  });

  it("takes a lock that the other agents are held to, and releases it", async () => {
    await withClient(async (client) => {
      const path = join(workdir.path, "app.kumiki");
      await done(client, "kumiki_add", { path, layer: "slot", name: "count", body: "Int = 0" });
      const edit = { path, name: "slot.count", body: "Int = 1" };

      expect(await done(client, "kumiki_lock", { path, agent: "a", pattern: "slot.*" })).toBe(
        "locked slot.* for a",
      );
      const other = await call(client, "kumiki_replace", { ...edit, author: "b" });
      expect(errorMessage(other.body)).toMatch(/is locked by a \(pattern "slot\.\*"\)/);
      const taken = await call(client, "kumiki_lock", { path, agent: "b", pattern: "slot.count" });
      expect(errorMessage(taken.body)).toMatch(/^lock conflict: /);

      expect(await done(client, "kumiki_unlock", { path, agent: "a" })).toBe("unlocked a");
      await done(client, "kumiki_replace", { ...edit, author: "b" });
    });
  });

  it("undoes several edits as one", async () => {
    await withClient(async (client) => {
      const path = join(workdir.path, "app.kumiki");
      const ids: (string | undefined)[] = [];
      for (const name of ["a", "b", "c"]) {
        const said = await done(client, "kumiki_add", {
          path,
          layer: "slot",
          name,
          body: "Int = 0",
        });
        ids.push(/op_\w+/.exec(said)?.[0]);
      }
      const said = await done(client, "kumiki_revert", { path, opId: ids.slice(1), author: "b" });
      expect(said.split("\n")).toHaveLength(2);
      expect(readFileSync(path, "utf8")).toBe("slot a : Int = 0\n");
    });
  });
});

describe("kumiki_build with an outDir", { timeout: 60_000 }, () => {
  const workdir = useWorkdir();
  const program = async (source = "slot count : Int = 0"): Promise<string> => {
    const path = join(workdir.path, "app.kumiki");
    const ops = [
      { op: "add", layer: "slot", name: "count", body: source },
      { op: "add", layer: "tile", name: "App", body: "text(count.show)" },
      { op: "add", layer: "app", name: "Counter", body: APP },
    ];
    expect(await callOnce("kumiki_patch_apply", { path, ops })).toMatchObject({ isError: false });
    return path;
  };

  it("takes the options of `kumiki build`", async () => {
    const path = await program();
    const outDir = join(workdir.path, "out");
    const res = await callOnce("kumiki_build", {
      path,
      outDir,
      bundle: true,
      hash: false,
      fallback: "404.html",
      base: "/my-app",
    });
    expect(res.body).toMatch(
      /^Wrote \S+\/out\/index\.html, 404\.html, app\.js \(bundled, minified/,
    );
    expect(readdirSync(outDir).sort()).toEqual(["404.html", "app.js", "index.html"]);
    expect(readFileSync(join(outDir, "index.html"), "utf8")).toContain('src="/my-app/app.js"');
  });

  it.each([
    [
      "a source",
      { path: undefined, source: "slot n : Int = 0", outDir: "out" },
      "a build is written from a `path`, not from a `source`",
    ],
    [
      "the JavaScript asked for too",
      { outDir: "out", includeJs: true },
      "`includeJs` and `outDir` exclude each other",
    ],
    [
      "a base that is no path",
      { outDir: "out", base: "https://a.example/" },
      '`base` is "https://a.example/", and not a path such as /my-app/',
    ],
    [
      "a fallback of no page",
      { outDir: "out", fallback: "404" },
      'a fallback is a page beside index.html, such as 404.html, and not "404"',
    ],
    [
      "an option of a written build and no outDir",
      { minify: true },
      "`minify` is for a build that is written: give an `outDir`",
    ],
  ])("is refused for %s", async (_, args, message) => {
    const path = await program();
    const outDir = "outDir" in args ? { outDir: join(workdir.path, args.outDir) } : {};
    const res = await callOnce("kumiki_build", { path, ...args, ...outDir });
    expect(errorMessage(res.body)).toBe(message);
    expect(existsSync(join(workdir.path, "out"))).toBe(false);
  });

  it("needs no outDir for options that ask for nothing", async () => {
    const path = await program();
    const off = { includeJs: false, module: false, minify: false, bundle: false, hash: false };
    expect((await callOnce("kumiki_build", { path, ...off, base: "/" })).body).toMatch(/^build ok/);
  });

  it("writes nothing for a program with an error", async () => {
    const path = join(workdir.path, "app.kumiki");
    mkdirSync(path);
    const outDir = join(workdir.path, "out");
    const res = await callOnce("kumiki_build", { path, outDir });
    expect(res.isError).toBe(true);
    expect(res.body).toMatch(/^build failed:\n\[/);
    expect(existsSync(outDir)).toBe(false);
  });
});
