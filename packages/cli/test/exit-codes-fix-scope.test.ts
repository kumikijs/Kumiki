import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runCli, SPAWN } from "./helpers/cli.ts";
import { WARN_AND_FIXABLE, write } from "./helpers/sources.ts";

describe("kumiki fix", () => {
  // `idx` is one edit from the slot `id`, and the read renamed to `id`
  // type-checks: a rename would leave a clean file that reads another slot.
  const OUT_OF_SCOPE = `slot id    : Int = 0
slot total : Int = 0
slot count : Int = 0
reducer tally on=ui.click(Btn)
    do= for idx in [1] { () }
        total := idx
tile Btn = button(text="go")
tile App = column(Btn, heading("Total: " + total.show))
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

  it("exits 1 proposing nothing for a read after the body that declared it", SPAWN, () => {
    const { stdout, code } = runCli(["fix", write("scope-dry.kumiki", OUT_OF_SCOPE)]);
    expect(stdout).toBe("(no auto-patches available)\n");
    expect(code).toBe(1);
  });

  it("exits 1 under --apply with that read left as written", SPAWN, () => {
    const file = write("scope-apply.kumiki", OUT_OF_SCOPE);
    const { stdout, stderr, code } = runCli(["fix", file, "--apply"]);
    expect(readFileSync(file, "utf8")).toBe(OUT_OF_SCOPE);
    expect(stdout).toBe("(no auto-patches available)\n");
    expect(stderr).toContain('error E0103 undef-ref at 6:18: Reference to undefined name "idx" — ');
    expect(code).toBe(1);
  });

  it("still repairs a misspelling beside that read under --apply", SPAWN, () => {
    const src = OUT_OF_SCOPE.replace("total := idx", "total := idx\n        count := cont");
    const file = write("scope-misspelling.kumiki", src);
    const { stdout, code } = runCli(["fix", file, "--apply"]);
    expect(stdout).toContain("applied 1 fix(es) — 1 error(s) remain");
    expect(readFileSync(file, "utf8")).toBe(src.replace("count := cont", "count := count"));
    expect(code).toBe(1);
  });

  // The read is before the scope this time: the first `text` reads the `for`'s
  // variable ahead of the `for`, and renamed to `id` it would read the slot.
  const BEFORE_SCOPE = `slot id : Int = 0
slot xs : List(Int) = [1, 2]
tile App = column(text(idx.show), for idx in xs text(idx.show))
app M caps=[] routes={"/" -> App, "/404" -> App} init=[]
`;

  it("exits 1 proposing nothing for a read before the scope that declares it", SPAWN, () => {
    const { stdout, code } = runCli(["fix", write("before-dry.kumiki", BEFORE_SCOPE)]);
    expect(stdout).toBe("(no auto-patches available)\n");
    expect(code).toBe(1);
  });

  it("exits 1 under --apply with a read before the scope left as written", SPAWN, () => {
    const file = write("before-apply.kumiki", BEFORE_SCOPE);
    const { stdout, stderr, code } = runCli(["fix", file, "--apply"]);
    expect(readFileSync(file, "utf8")).toBe(BEFORE_SCOPE);
    expect(stdout).toBe("(no auto-patches available)\n");
    expect(stderr).toContain('error E0103 undef-ref at 3:24: Reference to undefined name "idx" — ');
    expect(code).toBe(1);
  });

  // `$1` is one edit from the slot `s1`, and the read renamed to `s1` type-checks:
  // a rename would leave a clean file that reads the slot.
  const POSITIONAL = `slot s1    : Text = "draft"
slot after : Text = ""
slot count : Int = 0
reducer go on=ui.click(Btn)
    do= s1 := ["a"].map($1).head.get-or("")
        after := $1
tile Btn = button(text="go")
tile App = column(Btn, text(s1 + after + count.show))
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

  it("exits 1 proposing nothing for a `$1` after the fragment that bound it", SPAWN, () => {
    const { stdout, code } = runCli(["fix", write("positional-dry.kumiki", POSITIONAL)]);
    expect(stdout).toBe("(no auto-patches available)\n");
    expect(code).toBe(1);
  });

  it("exits 1 under --apply with that `$1` left as written", SPAWN, () => {
    const file = write("positional-apply.kumiki", POSITIONAL);
    const { stdout, stderr, code } = runCli(["fix", file, "--apply"]);
    expect(readFileSync(file, "utf8")).toBe(POSITIONAL);
    expect(stdout).toBe("(no auto-patches available)\n");
    expect(stderr).toContain('error E0103 undef-ref at 6:18: Reference to undefined name "$1"');
    expect(code).toBe(1);
  });

  it("still repairs a misspelling beside that `$1` under --apply", SPAWN, () => {
    const src = POSITIONAL.replace("after := $1", "after := $1\n        count := cont");
    const file = write("positional-misspelling.kumiki", src);
    const { stdout, code } = runCli(["fix", file, "--apply"]);
    expect(stdout).toContain("applied 1 fix(es) — 1 error(s) remain");
    expect(readFileSync(file, "utf8")).toBe(src.replace("count := cont", "count := count"));
    expect(code).toBe(1);
  });

  it("applies a patch to a file that also has a warning", SPAWN, () => {
    const { stdout, code } = runCli([
      "fix",
      write("fix-warn-apply.kumiki", WARN_AND_FIXABLE),
      "--apply",
    ]);
    expect(stdout).toContain("file now clean");
    expect(code).toBe(0);
  });
});
