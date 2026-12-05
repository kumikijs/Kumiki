import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN, spawns } from "./helpers/cli.ts";
import { asAgent } from "./helpers/op-log.ts";
import {
  CLEAN,
  FIXABLE,
  lockedByA,
  UNFIXABLE,
  WARN_ONLY,
  WITH_TESTS,
  write,
} from "./helpers/sources.ts";
import { tiedCounts } from "./helpers/tie.ts";

describe("kumiki fix", () => {
  it("exits 1 in dry-run while the errors are still on disk", SPAWN, () => {
    const { stdout, code } = runCli(["fix", write("fix-dry.kumiki", FIXABLE)]);
    expect(stdout).toContain('replace "cnt" with "count"');
    expect(code).toBe(1);
  });

  it("exits 1 when nothing is repairable", SPAWN, () => {
    const { stdout, code } = runCli(["fix", write("fix-none.kumiki", UNFIXABLE)]);
    expect(stdout).toContain("(no auto-patches available)");
    expect(code).toBe(1);
  });

  it("exits 0 when --apply leaves the file clean", SPAWN, () => {
    const { stdout, code } = runCli(["fix", write("fix-apply.kumiki", FIXABLE), "--apply"]);
    expect(stdout).toContain("file now clean");
    expect(code).toBe(0);
  });

  // Writing either name would leave a file `check` calls clean: exit 0 on a coin flip, which
  // `fix --apply && next-step` walks straight past.
  describe.each([
    ["countA", "countB"],
    ["countB", "countA"],
  ])("with %s declared before %s, two names equally close", (first, second) => {
    it("proposes neither and exits 1", SPAWN, () => {
      const { stdout, stderr, code } = runCli([
        "fix",
        write(`tie-${first}.kumiki`, tiedCounts(first, second)),
      ]);
      expect(stdout).not.toContain('replace "count"');
      expect(stdout).toContain("(no auto-patches available)");
      expect(stderr).toContain(
        'error E0103 undef-ref at 7:49: Reference to undefined name "count"',
      );
      expect(code).toBe(1);
    });

    it("writes neither with --apply and exits 1", SPAWN, () => {
      const source = tiedCounts(first, second);
      const file = write(`tie-apply-${first}.kumiki`, source);
      const { stdout, code } = runCli(["fix", file, "--apply"]);
      expect(stdout).not.toContain("file now clean");
      expect(readFileSync(file, "utf8")).toBe(source);
      expect(code).toBe(1);
    });
  });

  it("exits 1 when --apply leaves errors behind", SPAWN, () => {
    const file = write("fix-apply-partial.kumiki", `${FIXABLE}tile Orphan = column(zzz.show)\n`);
    const { stdout, code } = runCli(["fix", file, "--apply"]);
    expect(stdout).toContain("error(s) remain");
    expect(code).toBe(1);
  });

  it("writes the repair beside a tie with --apply, leaves the tie, and exits 1", SPAWN, () => {
    // `countAA` is one edit from `countA` and two from `countB`, so it has one repair.
    const source = tiedCounts("countA", "countB").replace(
      "countA := countA + 1",
      "countA := countAA + 1",
    );
    const file = write("fix-apply-beside-tie.kumiki", source);
    const { stdout, stderr, code } = runCli(["fix", file, "--apply"]);
    expect(readFileSync(file, "utf8")).toBe(tiedCounts("countA", "countB"));
    expect(stdout).toContain("error(s) remain");
    expect(stderr).toContain('error E0103 undef-ref at 7:49: Reference to undefined name "count"');
    expect(code).toBe(1);
  });

  it("exits 0 on a clean file", SPAWN, () => {
    const { stdout, code } = runCli(["fix", write("fix-clean.kumiki", CLEAN)]);
    expect(stdout).toBe("no errors\n");
    expect(code).toBe(0);
  });

  it("reports a warning-only file as clean rather than unrepairable", SPAWN, () => {
    const { stdout, code } = runCli(["fix", write("fix-warn.kumiki", WARN_ONLY)]);
    expect(stdout).toBe("no errors (1 warning)\n");
    expect(code).toBe(0);
  });

  it("keeps a repair that clears an error and reveals a warning", spawns(2), () => {
    const src = `slot count : Int = 0
reducer bump on=ui.focus(Crd) do= count := count + 1
tile Card = box(heading("Count: " + count.show))
tile App = column(Card)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
    const file = write("fix-reveals-warning.kumiki", src);
    const { stdout, stderr, code } = runCli(["fix", file, "--apply"]);
    expect(stdout).toContain("file now clean (1 warning)");
    expect(stderr).toContain("W0212");
    expect(readFileSync(file, "utf8")).toContain("ui.focus(Card)");
    expect(code).toBe(0);
    // …and `check` says the same thing about the same file.
    const after = runCli(["check", file]);
    expect(after.stderr).toContain("W0212");
    expect(after.code).toBe(0);
  });

  it("exits 0 when the missing-404 patch repairs a routes map with a `}` in a route", SPAWN, () => {
    const src = `slot count : Int = 0
tile App = column(heading("Count: " + count.show))
app Demo
    caps   = []
    routes = {"/a}b" -> App}
    init   = []
`;
    const file = write("fix-brace-in-route.kumiki", src);
    const { stdout, code } = runCli(["fix", file, "--apply"]);
    expect(stdout).toContain("file now clean");
    expect(readFileSync(file, "utf8")).toContain('routes = {"/a}b" -> App, "/404" -> NotFound}');
    expect(code).toBe(0);
  });

  it("holds --auto-patch to the same rule as the diagnostic path", spawns(2), () => {
    const blocked = `slot count : Int = 0
reducer inc on=ui.click(IncBtn) do= conut := count + 1
tile IncBtn = button(text="+1", onClick=inc)
tile App = column(heading("Count: " + count.show), IncBtn)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
test inc-works =
    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: 1}, effects: []}
`;
    const dry = runCli(["fix", write("auto-dry.kumiki", blocked), "--auto-patch", "inc-works"]);
    expect(dry.stdout).toContain('replace "conut" with "count"');
    expect(dry.code).toBe(1);

    const passing = runCli([
      "fix",
      write("auto-ok.kumiki", WITH_TESTS),
      "--auto-patch",
      "inc-works",
    ]);
    expect(passing.code).toBe(0);
  });

  describe("--apply under an ownership lock", () => {
    /** `cout` is a typo for `count`, so the one repair rewrites `reducer.inc`. */
    const TYPO_IN_REDUCER = `slot count : Int = 0
reducer inc on=ui.click(Btn) do= count := cout + 1
tile Btn = button(text="+", onClick=inc)
tile App = column(Btn, text(count.show))
app C
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

    /** The test wants "planet"; the one repair is to the literal in `reducer.greet`. */
    const FAILING_GREET = `slot greeting : Text = "hi"
reducer greet on=ui.click(Btn) do= greeting := "world"
tile Btn = button(text="click", onClick=greet)
tile App = column(heading(greeting), Btn)
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
test greet-says-planet =
    reducer-test greet
        given  = {slots: {greeting: "hi"}, event: {type: ui.click, target: Btn}}
        expect = {slots: {greeting: "planet"}, effects: []}
`;

    /** The write verbs' refusal for `qname`, held by agent:a through `pattern`. */
    const refusal = (qname: string, pattern: string): string =>
      `lock violation: ${qname} is locked by agent:a (pattern "${pattern}"). Set KUMIKI_AUTHOR=agent:a to edit.`;

    it(
      "exits 1 and writes nothing when the repair changes another agent's definition",
      SPAWN,
      () => {
        const file = write("fix-locked.kumiki", TYPO_IN_REDUCER);
        lockedByA(file, "*");
        asAgent("agent:b");
        const { stdout, stderr, code } = runCli(["fix", file, "--apply"]);
        expect(stdout).toBe(
          "(auto-patch rolled back — a definition it changes is locked by another agent)\n",
        );
        // On stderr, as the write verbs print it, then the error the repair was for.
        expect(stderr).toBe(
          `${refusal("reducer.inc", "*")}\nerror E0103 undef-ref at 2:43: Reference to undefined name "cout"\n`,
        );
        expect(readFileSync(file, "utf8")).toBe(TYPO_IN_REDUCER);
        expect(code).toBe(1);
      },
    );

    it.each([
      ["for the lock's owner", { agent: "agent:a", pattern: "*" }],
      ["when it changes no locked definition", { agent: "agent:b", pattern: "slot.*" }],
    ])("applies the repair %s", SPAWN, (_, { agent, pattern }) => {
      const file = write(`fix-locked-${agent.slice(-1)}.kumiki`, TYPO_IN_REDUCER);
      lockedByA(file, pattern);
      asAgent(agent);
      const { stdout, code } = runCli(["fix", file, "--apply"]);
      expect(stdout).toBe("applied 1 fix(es) — file now clean\n");
      expect(readFileSync(file, "utf8")).toBe(TYPO_IN_REDUCER.replace("cout", "count"));
      expect(code).toBe(0);
    });

    it(
      "--auto-patch exits 1 and writes nothing when the patch changes another agent's definition",
      SPAWN,
      () => {
        const file = write("auto-locked.kumiki", FAILING_GREET);
        lockedByA(file, "reducer.*");
        asAgent("agent:b");
        const { stdout, stderr, code } = runCli([
          "fix",
          file,
          "--auto-patch",
          "greet-says-planet",
          "--apply",
        ]);
        expect(stdout).toBe(
          [
            'refused fix for "greet-says-planet" — file left unchanged:',
            '  replace "world" with "planet" (from failing test "greet-says-planet" @ slots.greeting)',
            "  reason: locked",
            "",
          ].join("\n"),
        );
        expect(stderr).toBe(`  ${refusal("reducer.greet", "reducer.*")}\n`);
        expect(readFileSync(file, "utf8")).toBe(FAILING_GREET);
        expect(code).toBe(1);
      },
    );
  });
});
