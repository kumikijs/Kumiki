import * as fs from "node:fs";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  callOnce,
  FIX_COUNTER_TYPO,
  FIX_MIXED,
  FIX_PROPOSAL_BESIDE_SKIP,
  FIX_REPAIR_INTRODUCES,
  FIX_WARNING_ONLY,
  flag,
  useWorkdir,
} from "./helpers/client.ts";

// A plain-object namespace, so `vi.spyOn(fs, ...)` can replace an export.
vi.mock("node:fs", async (importOriginal) => ({ ...(await importOriginal<typeof fs>()) }));

type Applied = {
  applied: number;
  remaining: unknown[];
  warnings: { code: string }[];
  writeError?: string;
  regressionBlocked?: boolean;
  parseError?: string;
};

describe("kumiki_fix", () => {
  const workdir = useWorkdir();
  const typoCopy = (): string => {
    const file = join(workdir.path, "typo.kumiki");
    copyFileSync(FIX_COUNTER_TYPO, file);
    return file;
  };

  it("names a repair that would add an error, and the error, whether it applies or not", async () => {
    const file = join(workdir.path, "introduces.kumiki");
    copyFileSync(FIX_REPAIR_INTRODUCES, file);

    const dry = await callOnce("kumiki_fix", { path: file });
    const applied = await callOnce("kumiki_fix", { path: file, apply: true });

    expect(dry.body.split("\n")).toEqual([
      'error E0103 undef-ref at 3:40: Reference to undefined name "cnt"',
      '  refused: replace "cnt" with "cn" at 3:40 in reducer.bump (it would add 1 error)',
      "    new: error E0201 type-mismatch at 3:40: Expected Int but got Text",
    ]);
    expect(JSON.parse(applied.body)).toMatchObject({
      applied: 0,
      refused: [
        {
          description: 'replace "cnt" with "cn" at 3:40',
          changes: [{ line: 3, definitions: ["reducer.bump"] }],
          blocked: { reason: "introduced", introduced: [{ code: "E0201" }] },
        },
      ],
    });
  });

  it("in dry-run proposes the patch, flags the file as still broken, and writes nothing", async () => {
    const file = typoCopy();
    const original = readFileSync(file, "utf8");
    const res = await callOnce("kumiki_fix", { path: file });
    expect(res.isError).toBe(true);
    expect(res.body).toContain("E0103");
    expect(res.body).toContain("conut");
    expect(readFileSync(file, "utf8")).toBe(original);
  });

  it.each([
    {
      // `idx` is one edit from the slot `id`; renamed, the first `text` would read the slot.
      name: "a read before the scope that declares the name",
      source: [
        "slot id : Int = 0",
        "slot xs : List(Int) = [1, 2]",
        "tile App = column(text(idx.show), for idx in xs text(idx.show))",
      ],
      error: /^error E0103 undef-ref at 3:24: Reference to undefined name "idx" — /,
    },
    {
      // `$1` is one edit from the slot `s1`; renamed, the second `text` would read the slot.
      name: "a `$1` in a tile that declares no `in=`",
      source: ['slot s1 : Text = "draft"', "tile App = column(text(s1), text($1))"],
      error: /^error E0103 undef-ref at 2:34: "\$1" is undefined here — /,
    },
  ])("proposes no rename for $name", async ({ source, error }) => {
    const file = join(workdir.path, "unrenamed.kumiki");
    const text = [...source, 'app M caps=[] routes={"/" -> App, "/404" -> App} init=[]', ""].join(
      "\n",
    );
    writeFileSync(file, text);
    const res = await callOnce("kumiki_fix", { path: file });
    expect(res.body.split("\n")).toEqual([
      "(no auto-patches available)",
      expect.stringMatching(error),
    ]);
    expect(readFileSync(file, "utf8")).toBe(text);
  });

  it.each([
    {
      name: "a warning-only file",
      path: FIX_WARNING_ONLY,
      isError: false,
      lines: [
        "no errors (1 warning)",
        expect.stringMatching(/^warning W0212 ui-event-tile-mismatch at 2:17: /),
      ],
    },
    {
      name: "an error it cannot repair beside a warning",
      path: FIX_MIXED,
      isError: true,
      lines: [
        "(no auto-patches available)",
        'error E0103 undef-ref at 4:30: Reference to undefined name "zzz"',
        expect.stringMatching(/^warning W0212 ui-event-tile-mismatch at 2:17: /),
      ],
    },
    {
      name: "a proposal beside an error it cannot repair and a warning",
      path: FIX_PROPOSAL_BESIDE_SKIP,
      isError: true,
      lines: [
        'error E0103 undef-ref at 2:45: Reference to undefined name "conut"',
        '  fix: replace "conut" with "count" at 2:45 in reducer.bump',
        'error E0105 undef-tile at 4:25: Reference to undefined tile "Missing" (no auto-patch)',
        expect.stringMatching(/^warning W0212 ui-event-tile-mismatch at 2:17: /),
      ],
    },
  ])("in dry-run on $name names each diagnostic's severity, as `kumiki check` prints it", async ({
    path,
    isError,
    lines,
  }) => {
    const res = await callOnce("kumiki_fix", { path });
    expect(res.isError).toBe(isError);
    expect(res.body.split("\n")).toEqual(lines);
  });

  it("with apply:true writes the patch, returns the lines it changed, and leaves the file clean", async () => {
    const file = typoCopy();
    const res = await callOnce("kumiki_fix", { path: file, apply: true });
    expect(res.isError).toBe(false);
    expect(JSON.parse(res.body)).toEqual({
      applied: 1,
      patches: [
        {
          code: "E0103",
          description: 'replace "conut" with "count" at 2:37',
          changes: [
            {
              line: 2,
              definitions: ["reducer.inc"],
              before: ["reducer inc on=ui.click(IncBtn) do= conut := count + 1"],
              after: ["reducer inc on=ui.click(IncBtn) do= count := count + 1"],
            },
          ],
        },
      ],
      remaining: [],
      warnings: [],
    });
    expect(readFileSync(file, "utf8")).not.toContain("conut");
    expect(await flag("kumiki_fix", { path: file })).toBe(false);
  });

  it("returns the whole text before and after only when it is asked for", async () => {
    const file = typoCopy();
    const before = readFileSync(file, "utf8");
    const res = await callOnce("kumiki_fix", { path: file, apply: true, includeSource: true });
    expect(JSON.parse(res.body)).toMatchObject({ before, after: readFileSync(file, "utf8") });
  });

  it("flags an apply that leaves errors no rule repairs", async () => {
    const partial = join(workdir.path, "partial.kumiki");
    writeFileSync(
      partial,
      `${readFileSync(FIX_COUNTER_TYPO, "utf8")}\ntile Orphan = column(zzz.show)\n`,
    );
    expect(await flag("kumiki_fix", { path: partial, apply: true })).toBe(true);
  });

  it("`only` narrows planning to a single diagnostic code", async () => {
    const file = typoCopy();
    const filtered = await callOnce("kumiki_fix", { path: file, only: "E9999" });
    expect(filtered.body).toContain("(no auto-patches available)");
    expect(filtered.body).toContain("E0103");
    const targeted = await callOnce("kumiki_fix", { path: file, only: "E0103" });
    expect(targeted.body).toContain("E0103");
    expect(targeted.body).toContain("conut");
  });

  it("puts the warnings on the wire when applying, where `remaining` is empty", async () => {
    const file = join(workdir.path, "reveals-warning.kumiki");
    writeFileSync(
      file,
      [
        "slot count : Int = 0",
        "reducer bump on=ui.focus(Crd) do= count := count + 1",
        'tile Card = box(heading("Count: " + count.show))',
        "tile App = column(Card)",
        "app Demo",
        "    caps   = []",
        '    routes = {"/" -> App, "/404" -> App}',
        "    init   = []",
        "",
      ].join("\n"),
    );
    const parsed = JSON.parse((await callOnce("kumiki_fix", { path: file, apply: true })).body);
    expect(parsed).toMatchObject({ applied: 1, remaining: [] });
    expect((parsed as Applied).warnings.map((w) => w.code)).toEqual(["W0212"]);
  });

  it("apply-mode surfaces writeError on the wire when the on-disk write throws", async () => {
    const file = typoCopy();
    const before = readFileSync(file, "utf8");
    const writeSpy = vi.spyOn(fs, "writeFileSync").mockImplementation(() => {
      throw new Error("EACCES: simulated for kumiki_fix wire");
    });
    try {
      const res = await callOnce("kumiki_fix", { path: file, apply: true });
      const parsed = JSON.parse(res.body) as Applied;
      expect(parsed.applied).toBe(0);
      expect(parsed.writeError).toContain("EACCES");
      expect(parsed.regressionBlocked).toBeUndefined();
      expect(parsed.parseError).toBeUndefined();
    } finally {
      writeSpy.mockRestore();
    }
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("apply-mode reports a regression-gate refusal as `blocked`, its diagnostics on the wire", async () => {
    const file = join(workdir.path, "repair-introduces.kumiki");
    copyFileSync(FIX_REPAIR_INTRODUCES, file);
    const before = readFileSync(file, "utf8");
    const res = await callOnce("kumiki_fix", { path: file, apply: true });
    expect(res.isError).toBe(true);
    const parsed = JSON.parse(res.body) as Applied & {
      blocked: { reason: string; introduced: Array<Record<string, unknown>> };
    };
    expect(parsed.applied).toBe(0);
    expect(parsed.regressionBlocked).toBe(true);
    expect(parsed.blocked.reason).toBe("introduced");
    expect(parsed.blocked.introduced.map((d) => [d.code, d.severity])).toEqual([
      ["E0201", "error"],
    ]);
    expect(Object.keys(parsed.blocked.introduced[0] ?? {}).sort()).toEqual([
      "code",
      "col",
      "kind",
      "line",
      "message",
      "severity",
    ]);
    expect(readFileSync(file, "utf8")).toBe(before);
  });
});
