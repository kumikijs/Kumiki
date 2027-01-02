import { appendFileSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CASCADE_HELP, lockDef, readOpLog } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  COUNTER,
  call,
  callOnce,
  callTool,
  errorMessage,
  FIX_COUNTER_TESTS,
  FIX_COUNTER_TYPO,
  FIX_COUNTER_TYPO_WITH_TEST,
  FIX_FAILING_SINGLE,
  listTools,
  useWorkdir,
  withClient,
} from "./helpers/client.ts";

const OP_ID = /\(op_[0-9A-HJKMNP-TV-Z]+\)/;

describe("kumiki_view / kumiki_refs", () => {
  it.each([
    { tool: "kumiki_refs", extra: {} },
    { tool: "kumiki_view", extra: {} },
    { tool: "kumiki_view", extra: { withDeps: true } },
  ])("$tool $extra gives the same error for a name that is not defined", async ({
    tool,
    extra,
  }) => {
    const res = await callOnce(tool, { path: FIX_COUNTER_TESTS, name: "slot.nope", ...extra });
    expect(res.isError).toBe(true);
    expect(errorMessage(res.body)).toBe('Definition "slot.nope" not found');
  });

  it("view with withDeps returns a defined name after its dependencies", async () => {
    const res = await callOnce("kumiki_view", {
      path: FIX_COUNTER_TESTS,
      name: "reducer.inc",
      withDeps: true,
    });
    expect(res.isError).toBe(false);
    expect(res.body).toBe(
      [
        "slot count : Int = 0",
        'tile IncBtn = button(text="+1", onClick=inc)',
        "reducer inc on=ui.click(IncBtn) do= count := count + 1",
      ].join("\n\n"),
    );
  });
});

describe("layer filters", () => {
  it("kumiki_add accepts every layer kumiki_list filters by, including test and motion", async () => {
    const tools = await listTools();
    const layerEnum = (name: string): string[] | undefined =>
      (
        tools.find((t) => t.name === name)?.inputSchema.properties as
          | { layer?: { enum?: string[] } }
          | undefined
      )?.layer?.enum;
    expect(layerEnum("kumiki_list")).toEqual(expect.arrayContaining(["slot", "test", "motion"]));
    expect(layerEnum("kumiki_add")).toEqual(layerEnum("kumiki_list"));
  });
});

describe("what an edit tool reports about the edit it made", () => {
  const workdir = useWorkdir();
  let file: string;
  beforeEach(() => {
    file = join(workdir.path, "counter.kumiki");
    copyFileSync(COUNTER, file);
  });

  const CASCADED = "  cascaded ";
  const cascaded = (out: string): string[] =>
    out
      .split("\n")
      .filter((l) => l.startsWith(CASCADED))
      .map((l) => l.slice(CASCADED.length));

  it("names every definition a cascading remove deleted, the requested one as the headline", async () => {
    const out = (await callOnce("kumiki_remove", { path: file, name: "slot.count", cascade: true }))
      .body;
    expect(out).toContain("removed slot.count");
    expect(cascaded(out)).toEqual([
      "app.Counter",
      "reducer.dec",
      "reducer.inc",
      "reducer.reset",
      "tile.App",
    ]);
    expect(out).toMatch(OP_ID);
  });

  it("takes several definitions as one op", async () => {
    const name = ["app.Counter", "tile.App", "reducer.dec"];
    const out = (await callOnce("kumiki_remove", { path: file, name })).body;
    expect(out).toMatch(/^removed app\.Counter, tile\.App, reducer\.dec {2}\(op_\w+\)$/);
    expect(readOpLog(file)).toMatchObject([{ op: "remove", removed: name }]);
  });

  it("describes the cascade as taking the target's dependents", async () => {
    const remove = (await listTools()).find((t) => t.name === "kumiki_remove");
    const description = (remove?.description ?? "").replace(/\s+/g, " ");
    expect(description).toContain(CASCADE_HELP);
    expect(description).toContain("every definition that references it");
  });

  it("says nothing about a cascade when there was none", async () => {
    const out = (await callOnce("kumiki_remove", { path: file, name: "app.Counter" })).body;
    expect(out).toContain("removed app.Counter");
    expect(cascaded(out)).toEqual([]);
    expect(out).toMatch(OP_ID);
  });

  it("carries the op-id out of every edit, and the id is the one the history records", async () => {
    await withClient(async (client) => {
      const edits: Array<[string, Record<string, unknown>, string]> = [
        ["kumiki_add", { layer: "slot", name: "step", body: "Int = 1" }, "added slot.step"],
        ["kumiki_replace", { name: "slot.step", body: "Int = 2" }, "replaced slot.step"],
        ["kumiki_rename", { name: "slot.step", newName: "stride" }, "renamed slot.step -> stride"],
        [
          "kumiki_edit",
          { name: "slot.stride", patch: { find: "2", replace: "3" } },
          "edited slot.stride",
        ],
      ];
      const ids: string[] = [];
      for (const [tool, args, headline] of edits) {
        const out = await callTool(client, tool, { path: file, ...args });
        expect(out).toContain(headline);
        const id = OP_ID.exec(out)?.[0].slice(1, -1);
        expect(id, tool).toBeDefined();
        ids.push(id ?? "");
      }
      const history = await callTool(client, "kumiki_history", { path: file, name: "slot.stride" });
      for (const id of ids) expect(history).toContain(id);
    });
  });

  it("names what a replace dropped from the definition's header", async () => {
    await withClient(async (client) => {
      await callTool(client, "kumiki_add", {
        path: file,
        layer: "type",
        name: "Box",
        body: "(T) = {v: T}",
      });
      const replaced = await callTool(client, "kumiki_replace", {
        path: file,
        name: "type.Box",
        body: "= {v: Int}",
      });
      expect(replaced.split("\n").slice(1)).toEqual(["  dropped parameter T"]);
    });
  });

  it("flags a per-line edit whose text is not on that line, and writes nothing", async () => {
    const source = readFileSync(file, "utf8");
    // `count` is on line 2 of tile.App, not on line 3, which the patch names.
    const res = await callOnce("kumiki_edit", {
      path: file,
      name: "tile.App",
      patch: { "body:3": "replace 'count' -> 'total'" },
    });
    expect(res.isError).toBe(true);
    expect(errorMessage(res.body)).toBe(
      'edit rejected: "count" not present on body line 3 of tile.App',
    );
    expect(readFileSync(file, "utf8")).toBe(source);
    expect(existsSync(`${file}.kumiki-ops.jsonl`)).toBe(false);

    const onTheLine = await callOnce("kumiki_edit", {
      path: file,
      name: "tile.App",
      patch: { "body:2": "replace 'Count: ' -> 'Total: '" },
    });
    expect(onTheLine.isError).toBe(false);
  });
});

describe("ownership locks", () => {
  const workdir = useWorkdir();
  let prevAuthor: string | undefined;
  beforeEach(() => {
    prevAuthor = process.env.KUMIKI_AUTHOR;
  });
  afterEach(() => {
    if (prevAuthor === undefined) delete process.env.KUMIKI_AUTHOR;
    else process.env.KUMIKI_AUTHOR = prevAuthor;
  });

  it("kumiki_replace is refused when its body creates a locked definition", async () => {
    const file = join(workdir.path, "c.kumiki");
    copyFileSync(COUNTER, file);
    lockDef(file, "agent:a", "slot.todos*,reducer.*");
    const source = readFileSync(file, "utf8");
    process.env.KUMIKI_AUTHOR = "agent:b";
    const res = await withClient((client) =>
      call(client, "kumiki_replace", {
        path: file,
        name: "slot.count",
        body: "N = 0\n\nslot todosX : Int = 0",
      }),
    );
    expect(res.isError).toBe(true);
    expect(res.body).toMatch(/lock violation: slot\.todosX is locked by agent:a/);
    expect(readFileSync(file, "utf8")).toBe(source);
    expect(existsSync(`${file}.kumiki-ops.jsonl`)).toBe(false);
  });

  it.each<[string, Record<string, unknown>]>([
    ["kumiki_add", { layer: "slot", name: "total", body: "Int = 0" }],
    ["kumiki_replace", { name: "slot.count", body: "Int = 1" }],
    ["kumiki_edit", { name: "slot.count", patch: { find: "0", replace: "1" } }],
    ["kumiki_rename", { name: "slot.count", newName: "total" }],
    ["kumiki_remove", { name: ["tile.App", "app.Counter"] }],
    [
      "kumiki_patch_apply",
      { ops: [{ op: "rename", layer: "slot", name: "count", newName: "total" }] },
    ],
  ])("%s edits as its author, whatever the server was started as", async (tool, args) => {
    const file = join(workdir.path, "c.kumiki");
    copyFileSync(COUNTER, file);
    lockDef(file, "agent:a", "*");
    process.env.KUMIKI_AUTHOR = "agent:b";

    const other = await callOnce(tool, { path: file, ...args });
    expect(other.isError).toBe(true);
    expect(errorMessage(other.body)).toMatch(/is locked by agent:a \(pattern "\*"\)\. Ask agent:a/);

    const owner = await callOnce(tool, { path: file, ...args, author: "agent:a" });
    expect(owner).toMatchObject({ isError: false });
    expect(readOpLog(file).map((op) => op.author)).toEqual(["agent:a"]);
  });

  // The repair tools are held to the same check before they write.
  const lockedBy = (qname: string): Record<string, string> => ({
    reason: "locked",
    message: `lock violation: ${qname} is locked by agent:a (pattern "reducer.*"). Ask agent:a to unlock it, or edit another definition.`,
  });

  /** A copy of `fixture` with `pattern` locked by agent:a, run as `agent`, and the copy's source. */
  const lockedCopy = (
    fixture: string,
    name: string,
    { pattern = "reducer.*", agent = "agent:b" } = {},
  ): { file: string; source: string } => {
    const file = join(workdir.path, name);
    copyFileSync(fixture, file);
    lockDef(file, "agent:a", pattern);
    process.env.KUMIKI_AUTHOR = agent;
    return { file, source: readFileSync(file, "utf8") };
  };

  it("kumiki_fix with apply is refused when the repair changes a locked definition", async () => {
    const { file, source } = lockedCopy(FIX_COUNTER_TYPO, "typo.kumiki");
    const res = await callOnce("kumiki_fix", { path: file, apply: true });
    expect(res.isError).toBe(true);
    const parsed = JSON.parse(res.body) as {
      applied: number;
      remaining: { code: string }[];
      blocked?: unknown;
    };
    expect(parsed.applied).toBe(0);
    expect(parsed.blocked).toEqual(lockedBy("reducer.inc"));
    expect(parsed.remaining.map((d) => d.code)).toEqual(["E0103"]);
    expect(readFileSync(file, "utf8")).toBe(source);
  });

  it("kumiki_auto_patch with apply is refused when the repair changes a locked definition", {
    timeout: 30000,
  }, async () => {
    const { file, source } = lockedCopy(FIX_COUNTER_TYPO_WITH_TEST, "typo-with-test.kumiki");
    const res = await callOnce("kumiki_auto_patch", {
      path: file,
      testName: "inc-works",
      apply: true,
    });
    expect(res.isError).toBe(true);
    const parsed = JSON.parse(res.body) as {
      status: string;
      compileErrors?: { code: string }[];
      blocked?: unknown;
    };
    expect(parsed.status).toBe("compile-blocked");
    expect(parsed.blocked).toEqual(lockedBy("reducer.inc"));
    expect(parsed.compileErrors?.map((d) => d.code)).toEqual(["E0103"]);
    expect(readFileSync(file, "utf8")).toBe(source);
  });

  it("kumiki_auto_patch with apply refuses a behavioural patch to a locked definition", {
    timeout: 30000,
  }, async () => {
    const { file, source } = lockedCopy(FIX_FAILING_SINGLE, "failing.kumiki");
    const res = await callOnce("kumiki_auto_patch", {
      path: file,
      testName: "greet-should-say-planet",
      apply: true,
    });
    expect(res.isError).toBe(true);
    const parsed = JSON.parse(res.body) as { status: string; blocked?: unknown };
    expect(parsed.status).toBe("test-blocked");
    expect(parsed.blocked).toEqual(lockedBy("reducer.greet"));
    expect(readFileSync(file, "utf8")).toBe(source);
  });

  // A lock refuses only what another agent holds: these are written as with no lock at all.
  const NOT_REFUSED: [string, { pattern: string; agent: string }][] = [
    ["for the lock's owner", { pattern: "reducer.*", agent: "agent:a" }],
    ["under a lock on no definition the repair changes", { pattern: "slot.*", agent: "agent:b" }],
  ];

  it.each(NOT_REFUSED)("kumiki_fix with apply writes the repair %s", async (_, {
    pattern,
    agent,
  }) => {
    const { file, source } = lockedCopy(FIX_COUNTER_TYPO, "typo.kumiki", { pattern, agent });
    const res = await callOnce("kumiki_fix", { path: file, apply: true });
    expect(res.isError).toBe(false);
    const parsed = JSON.parse(res.body) as { applied: number; blocked?: unknown };
    expect(parsed).toMatchObject({ applied: 1 });
    expect(parsed.blocked).toBeUndefined();
    expect(readFileSync(file, "utf8")).toBe(source.replace("conut", "count"));
  });

  it.each(NOT_REFUSED)(
    "kumiki_auto_patch with apply writes the behavioural patch %s",
    {
      timeout: 30000,
    },
    async (_, { pattern, agent }) => {
      const { file, source } = lockedCopy(FIX_FAILING_SINGLE, "failing.kumiki", { pattern, agent });
      const res = await callOnce("kumiki_auto_patch", {
        path: file,
        testName: "greet-should-say-planet",
        apply: true,
      });
      expect(res.isError).toBe(false);
      expect(JSON.parse(res.body)).toMatchObject({ ok: true, status: "applied" });
      expect(readFileSync(file, "utf8")).toBe(source.replace(':= "world"', ':= "planet"'));
    },
  );

  it("kumiki_fix says of a repair under another agent's lock that it is not written, on a dry run", async () => {
    const { file } = lockedCopy(FIX_COUNTER_TYPO, "typo.kumiki");

    const other = await callOnce("kumiki_fix", { path: file });
    expect(other.body).toContain(
      `  refused: replace "conut" with "count" at 2:37 in reducer.inc (${lockedBy("reducer.inc").message})`,
    );

    const owner = await callOnce("kumiki_fix", { path: file, author: "agent:a" });
    expect(owner.body).toContain('  fix: replace "conut" with "count" at 2:37 in reducer.inc');
  });

  it("kumiki_auto_patch tells of another agent's lock, and proposes the patch to its owner, on a dry run", {
    timeout: 30000,
  }, async () => {
    const { file, source } = lockedCopy(FIX_FAILING_SINGLE, "failing.kumiki", { pattern: "*" });
    const patch = { path: file, testName: "greet-should-say-planet" };

    const other = await callOnce("kumiki_auto_patch", patch);
    expect(JSON.parse(other.body)).toMatchObject({
      ok: false,
      status: "test-blocked",
      blocked: { reason: "locked" },
    });

    const owner = await callOnce("kumiki_auto_patch", { ...patch, author: "agent:a" });
    expect(JSON.parse(owner.body)).toMatchObject({
      ok: true,
      status: "proposed",
      patch: { description: expect.stringContaining('replace "world" with "planet"') },
    });
    expect(readFileSync(file, "utf8")).toBe(source);
  });

  it("each editing tool refuses a lock file not in the shape `lock` writes, writing nothing", async () => {
    const file = join(workdir.path, "c.kumiki");
    copyFileSync(COUNTER, file);
    const locks = `${file}.kumiki-locks.json`;
    const held = '{"entries":[{"agent":"agent:a","patterns":"slot.*"}]}\n';
    writeFileSync(locks, held);
    const source = readFileSync(file, "utf8");
    const message = `Lock file "${locks}" is unreadable: entries[0].patterns is not a list. Fix it to the shape \`lock\` writes, {"entries": [{"agent": "agent:a", "patterns": ["slot.*"]}]}, or delete it to release every lock.`;
    const calls: ReadonlyArray<readonly [tool: string, args: Record<string, unknown>]> = [
      ["kumiki_add", { path: file, layer: "tile", name: "Spare", body: 'text("s")' }],
      ["kumiki_replace", { path: file, name: "tile.IncBtn", body: 'button(text="++")' }],
      ["kumiki_remove", { path: file, name: "reducer.reset", cascade: true }],
      ["kumiki_rename", { path: file, name: "tile.ResetBtn", newName: "ClearBtn" }],
      ["kumiki_edit", { path: file, name: "tile.IncBtn", patch: { find: '"+"', replace: '"++"' } }],
      [
        "kumiki_patch_apply",
        { path: file, ops: [{ op: "remove", layer: "reducer", name: "reset", cascade: true }] },
      ],
    ];
    await withClient(async (client) => {
      for (const [tool, args] of calls) {
        const res = await call(client, tool, args);
        expect(res.isError, tool).toBe(true);
        expect(errorMessage(res.body), tool).toBe(
          tool === "kumiki_patch_apply" ? `patch apply rejected: ${message}` : message,
        );
        // Its own kind, so a client tells it from a lock violation or a rejected write.
        expect(JSON.parse(res.body).error.kind, tool).toBe("lock-file");
      }
    });
    expect(readFileSync(file, "utf8")).toBe(source);
    expect(readFileSync(locks, "utf8")).toBe(held);
    expect(existsSync(`${file}.kumiki-ops.jsonl`)).toBe(false);
  });

  it.each([
    ["kumiki_fix", FIX_COUNTER_TYPO, { apply: true }],
    ["kumiki_auto_patch", FIX_COUNTER_TYPO_WITH_TEST, { testName: "inc-works", apply: true }],
  ] as const)(
    "%s with apply refuses a lock file not in the shape `lock` writes, writing nothing",
    {
      timeout: 30000,
    },
    async (tool, fixture, args) => {
      const file = join(workdir.path, `${tool}.kumiki`);
      copyFileSync(fixture, file);
      const locks = `${file}.kumiki-locks.json`;
      const held = '{"entries":[{"agent":"agent:a","patterns":"slot.*"}]}\n';
      writeFileSync(locks, held);
      const source = readFileSync(file, "utf8");
      const res = await callOnce(tool, { path: file, ...args });
      expect(res.isError).toBe(true);
      expect(errorMessage(res.body)).toBe(
        `Lock file "${locks}" is unreadable: entries[0].patterns is not a list. Fix it to the shape \`lock\` writes, {"entries": [{"agent": "agent:a", "patterns": ["slot.*"]}]}, or delete it to release every lock.`,
      );
      expect(JSON.parse(res.body).error.kind).toBe("lock-file");
      expect(readFileSync(file, "utf8")).toBe(source);
      expect(readFileSync(locks, "utf8")).toBe(held);
    },
  );
});

describe("a tile's name written as a child, beside a slot of the same name", () => {
  // `badge` is a slot and a tile: `Shelf` writes it as a child, where it is the tile, and `Notes`
  // reads it where a value belongs, where it is the slot.
  const workdir = useWorkdir();
  let file: string;
  beforeEach(() => {
    file = join(workdir.path, "app.kumiki");
    copyFileSync(regression("tile-name-as-child"), file);
  });
  const lineOf = (start: string): number =>
    readFileSync(file, "utf8")
      .split("\n")
      .findIndex((line) => line.startsWith(start)) + 1;

  it("is a reference to the tile for kumiki_refs and kumiki_remove", async () => {
    const shelf = `tile.Shelf @ line ${lineOf("tile Shelf ")}`;
    const notes = `tile.Notes @ line ${lineOf("tile Notes ")}`;
    await withClient(async (client) => {
      expect(await callTool(client, "kumiki_refs", { path: file, name: "tile.badge" })).toBe(shelf);
      expect(await callTool(client, "kumiki_refs", { path: file, name: "slot.badge" })).toBe(notes);
      const out = await callTool(client, "kumiki_remove", {
        path: file,
        name: "slot.badge",
        cascade: true,
      });
      expect(out).toContain("removed slot.badge");
      expect(out).toContain("tile.Notes");
      expect(out).not.toContain("tile.Shelf");
    });
  });

  it("is renamed with the tile by kumiki_rename, and the slot's read is not", async () => {
    await withClient(async (client) => {
      await callTool(client, "kumiki_rename", { path: file, name: "tile.badge", newName: "twig" });
      const out = readFileSync(file, "utf8");
      expect(out).toContain("tile Shelf = column(plain, twig, stamp)");
      expect(out).toContain(`text("slot: " + badge)`);
    });
  });
});

// A client does not read the server's stderr. The second item is labelled as `withWarnings` labels
// the compile tools' warnings, and holds the episode tools' warning shape.
describe("a tool that reads an op log whose last line is torn", () => {
  const workdir = useWorkdir();
  let file: string;
  let log: string;
  beforeEach(() => {
    file = join(workdir.path, "counter.kumiki");
    log = `${file}.kumiki-ops.jsonl`;
    copyFileSync(COUNTER, file);
  });

  /** The start of an op-log line, cut off mid-key. */
  const TORN = '{"op":"replace","layer":"slot","na';

  /** The warnings of an answer from a log whose line `line` was skipped. */
  const skipped = (line: number) => [
    {
      kind: "malformed-jsonl",
      message: `${log}:${line}: skipped the last line, which is not valid JSON and has no newline after it; the next op logged replaces it`,
    },
  ];

  /** The JSON list a `warnings:` item holds. */
  const warningsIn = (item = ""): unknown => {
    expect(item.startsWith("warnings:\n")).toBe(true);
    return JSON.parse(item.slice("warnings:\n".length));
  };

  /** Log one op, then the start of another cut off. The logged op's id. */
  const seedTorn = async (client: Client): Promise<string> => {
    const out = await callTool(client, "kumiki_replace", {
      path: file,
      name: "slot.count",
      body: "N = 1",
    });
    appendFileSync(log, TORN);
    return /\((op_\w+)\)/.exec(out)?.[1] ?? "(no op-id)";
  };

  it("kumiki_history answers with the complete entries, then the skipped line", async () => {
    await withClient(async (client) => {
      const first = await seedTorn(client);

      const res = await call(client, "kumiki_history", { path: file, name: "slot.count" });

      expect(res.isError).toBe(false);
      expect(res.items).toHaveLength(2);
      const [entries = "", warnings] = res.items;
      const ids = (JSON.parse(entries) as Array<{ "op-id": string }>).map((e) => e["op-id"]);
      expect(ids).toEqual([first]);
      expect(warningsIn(warnings)).toEqual(skipped(2));
    });
  });

  it("kumiki_history of a log that is only the torn line has no history to list", async () => {
    writeFileSync(log, TORN);
    await withClient(async (client) => {
      const res = await call(client, "kumiki_history", { path: file, name: "slot.count" });

      expect(res.isError).toBe(false);
      expect(res.items).toHaveLength(2);
      const [answer, warnings] = res.items;
      expect(answer).toBe("(no history for slot.count)");
      expect(warningsIn(warnings)).toEqual(skipped(1));
    });
  });

  it.each([
    [
      "kumiki_add",
      { layer: "slot", name: "step", body: "Int = 1" },
      /^added slot\.step {2}\(op_\w+\)$/,
    ],
    [
      "kumiki_replace",
      { name: "slot.count", body: "N = 5" },
      /^replaced slot\.count {2}\(op_\w+\)$/,
    ],
    [
      "kumiki_edit",
      { name: "slot.count", patch: { find: "1", replace: "2" } },
      /^edited slot\.count {2}\(op_\w+\)$/,
    ],
    [
      "kumiki_rename",
      { name: "slot.count", newName: "total" },
      /^renamed slot\.count -> total {2}\(op_\w+\)$/,
    ],
    ["kumiki_remove", { name: "app.Counter" }, /^removed app\.Counter {2}\(op_\w+\)$/],
    [
      "kumiki_patch_apply",
      { ops: [{ op: "add", layer: "slot", name: "step", body: "Int = 1" }] },
      /^applied 1 ops: op_\w+$/,
    ],
  ])("%s answers with its edit, then the skipped line", async (tool, args, answer) => {
    await withClient(async (client) => {
      await seedTorn(client);

      const res = await call(client, tool, { path: file, ...args });

      expect(res.isError).toBe(false);
      expect(res.items).toHaveLength(2);
      const [edit, warnings] = res.items;
      expect(edit).toMatch(answer);
      expect(warningsIn(warnings)).toEqual(skipped(2));
    });
  });

  it("answers with the error alone when the tool fails before it reads the log", async () => {
    await withClient(async (client) => {
      await seedTorn(client);

      const res = await call(client, "kumiki_replace", {
        path: file,
        name: "slot.nope",
        body: "N = 5",
      });

      expect(res.isError).toBe(true);
      expect(res.items).toHaveLength(1);
    });
  });
});

describe("a tool that reads an op log with nothing to skip answers with the answer alone", () => {
  const workdir = useWorkdir();
  let file: string;
  let log: string;
  beforeEach(() => {
    file = join(workdir.path, "counter.kumiki");
    log = `${file}.kumiki-ops.jsonl`;
    copyFileSync(COUNTER, file);
  });

  /** Lay the log out, before the call, as each case names it. */
  const layouts: Array<[string, () => Promise<void>]> = [
    ["with no log", async () => undefined],
    [
      "with a log of complete entries",
      async () => {
        await callOnce("kumiki_replace", { path: file, name: "slot.count", body: "N = 1" });
      },
    ],
    [
      "with an empty log",
      async () => {
        writeFileSync(log, "");
      },
    ],
  ];

  const tools: Array<[string, Record<string, unknown>, RegExp]> = [
    ["kumiki_history", { name: "slot.count" }, /^(\(no history for slot\.count\)|\[[\s\S]*\])$/],
    [
      "kumiki_add",
      { layer: "slot", name: "step", body: "Int = 1" },
      /^added slot\.step {2}\(op_\w+\)$/,
    ],
    [
      "kumiki_replace",
      { name: "slot.count", body: "N = 5" },
      /^replaced slot\.count {2}\(op_\w+\)$/,
    ],
  ];

  it.each(
    layouts.flatMap(([where, lay]) =>
      tools.map(([tool, args, answer]) => [`${tool} ${where}`, lay, tool, args, answer] as const),
    ),
  )("%s", async (_, lay, tool, args, answer) => {
    await lay();

    const res = await callOnce(tool, { path: file, ...args });

    expect(res.isError).toBe(false);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatch(answer);
  });
});

describe("kumiki_patch_apply", () => {
  const workdir = useWorkdir();
  const PROGRAM = `slot n : Int = 0
slot wrong : Int = "x"
reducer inc on=ui.click(B) do= n := n + 1
tile B = button(text="go")
tile App = column(B, text(n.show), text(wrong.show))
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
  const toBool = { op: "replace", layer: "slot", name: "n", body: "Bool = false" };
  const toggle = {
    op: "replace",
    layer: "reducer",
    name: "inc",
    body: "on=ui.click(B) do= n := not n",
  };
  const LEFT = "  already there: E0201 at 2:20 in slot.wrong: Expected Int but got Text";

  const seeded = (): string => {
    const file = join(workdir.path, "app.kumiki");
    writeFileSync(file, PROGRAM);
    return file;
  };

  it("changes two definitions that have to agree, and lists the error that was there", async () => {
    const path = seeded();
    const res = await callOnce("kumiki_patch_apply", { path, ops: [toBool, toggle] });
    expect(res.isError).toBe(false);
    const ids = readOpLog(path).map((op) => op["op-id"]);
    expect(res.body).toBe(`applied 2 ops: ${ids.join(", ")}\n${LEFT}`);
    expect(readFileSync(path, "utf8")).toBe(
      PROGRAM.replace("Int = 0", "Bool = false").replace("n := n + 1", "n := not n"),
    );
  });

  it("applies the lines of an op log", async () => {
    const path = seeded();
    await callOnce("kumiki_patch_apply", { path, ops: [toBool, toggle] });
    const ops = readOpLog(path);
    const changed = readFileSync(path, "utf8");
    writeFileSync(path, PROGRAM);
    const res = await callOnce("kumiki_patch_apply", { path, ops });
    expect(res.isError).toBe(false);
    expect(readFileSync(path, "utf8")).toBe(changed);
  });

  it.each<[string, string, Record<string, unknown>, string]>([
    [
      "a bundle, naming the op at fault",
      "kumiki_patch_apply",
      { ops: [toBool] },
      "Expected Bool but got Int [op 1 (replace slot.n)]",
    ],
    [
      "a single edit",
      "kumiki_replace",
      { name: "slot.n", body: "Bool = false" },
      "Expected Bool but got Int",
    ],
  ])("refuses %s, with each error's code, place and definition", async (_, tool, args, error) => {
    const path = seeded();
    const res = await callOnce(tool, { path, ...args });
    expect(res.isError).toBe(true);
    const lines = errorMessage(res.body).split("\n");
    expect(lines).toContain(`  new: E0201 at 3:37 in reducer.inc: ${error}`);
    expect(lines.at(-1)).toBe(LEFT);
    expect(readFileSync(path, "utf8")).toBe(PROGRAM);
  });
});
