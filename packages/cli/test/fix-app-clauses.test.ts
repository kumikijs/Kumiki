import { readFileSync } from "node:fs";
import { applyFixPlan, fixCmd, planFix, planFixesExplained } from "@kumikijs/cli";
import { type AppDef, check, lex, type Program, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { storeOf, seed as writeSource } from "./helpers/files.ts";

/** Run `kumiki fix <file> --apply` on `source`; the exit code and the file it left. */
function fixApply(source: string): { code: number; after: string; program: Program } {
  const file = writeSource(source);
  const code = fixCmd(file, true);
  const after = readFileSync(file, "utf8");
  return { code, after, program: parse(lex(after)) };
}

function planFor(source: string, code: string): { patched: boolean; reasons: string[] } {
  const plan = planFix(writeSource(source), undefined);
  return {
    patched: plan.patches.some((p) => p.code === code),
    reasons: plan.skipped.filter((s) => s.code === code).map((s) => s.reason),
  };
}

function appOf(program: Program): AppDef {
  const app = program.defs.find((d): d is AppDef => d.kind === "AppDef");
  if (!app) throw new Error("no app");
  return app;
}

/** Everything but the app: a reducer that emits an effect needing `storage.write`. */
const SAVES = `slot n : Int = 0

effect save cap=storage.write in=Int out=Result(Unit, Text) map-request={key: "k", value: $1}

reducer bump on=ui.click(Btn) do= emit save(n)

tile Btn = button(text="save")
tile App = column(Btn)
`;

describe("E0301: the capability is a new item of app.caps", () => {
  it("as the only item of an empty caps list", () => {
    const { code, program } = fixApply(`${SAVES}
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`);
    expect(code).toBe(0);
    expect(appOf(program).caps).toEqual(["storage.write"]);
  });

  it("of an app followed by other definitions, whose clauses are not the app's", () => {
    // A test named `caps` reads `caps =` at bracket depth 0, the way an app clause does. The app's
    // clauses end at the definition after it.
    const { code, after, program } = fixApply(`${SAVES}
app A
    caps   = [nav.push]
    routes = {"/a}b" -> App}
    init   = []

test caps =
    tile-test Btn
        given  = {slots: {}}
        expect = button(text="save")
`);
    expect(code).toBe(0);
    expect(appOf(program).caps).toEqual(["nav.push", "storage.write"]);
    expect(after).toContain("test caps =\n    tile-test Btn\n");
  });

  it("in a CRLF file, whose lines keep CRLF", () => {
    const lines = [
      ...SAVES.split("\n"),
      "app A",
      "    caps   = [",
      "        nav.push    # links",
      "    ]",
      '    routes = {"/" -> App}',
      "    init   = []",
      "",
    ];
    const { code, after } = fixApply(lines.join("\r\n"));
    expect(code).toBe(0);
    expect(after.split("\r\n")).toEqual(
      lines.map((l) => (l.includes("# links") ? "        nav.push, storage.write    # links" : l)),
    );
  });

  it("not a second time when the cap is already listed", () => {
    const file = writeSource(`${SAVES}
app A
    caps   = [storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`);
    expect(applyFixPlan(file, "E0301")).toMatchObject({ applied: 0, remaining: [] });
  });

  it("after the comma the last cap has, with one of its own", () => {
    const { after, program } = fixApply(`${SAVES}
app A
    caps   = [
        nav.push,
    ]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`);
    expect(appOf(program).caps).toEqual(["nav.push", "storage.write"]);
    expect(after).toContain("        nav.push, storage.write,\n    ]");
  });

  it("ahead of a comment after the last cap, which stays a comment", () => {
    const { code, after, program } = fixApply(`${SAVES}
app A
    caps   = [
        nav.push    # links
    ]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`);
    expect(code).toBe(0);
    expect(appOf(program).caps).toEqual(["nav.push", "storage.write"]);
    expect(after).toContain("nav.push, storage.write    # links\n    ]");
  });

  it("in the caps clause the parser keeps, when the clause is written twice", () => {
    const { code, after, program } = fixApply(`${SAVES}
app A
    caps   = [nav.push]
    routes = {"/" -> App, "/404" -> App}
    caps   = []
    init   = []
`);
    expect(code).toBe(1);
    expect(appOf(program).caps).toEqual(["storage.write"]);
    expect(after).toContain("caps   = [nav.push]\n");
  });

  it("is not offered when the app has no caps clause, and the plan says why", () => {
    const source = `${SAVES}
app A
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;
    expect(planFor(source, "E0301")).toEqual({
      patched: false,
      reasons: ["e0301-cap-already-present-or-no-caps-field"],
    });
  });
});

describe("two capabilities missing in one --apply", () => {
  const TWO = `effect load cap=storage.read in=Text out=Result(Option(Text), Text) map-request={key: $1}

reducer start on=ui.click(App) do= emit load("k")

${SAVES}
app A
    caps   = []
    routes = {"/" -> App}
    init   = []
`;

  it("both land in the app's own clause", () => {
    const { code, program } = fixApply(TWO);
    expect(code).toBe(0);
    expect([...appOf(program).caps].sort()).toEqual(["storage.read", "storage.write"]);
  });

  it("compose in either order the diagnostics arrive in", () => {
    // Each lengthens the caps clause, which moves every offset after it.
    const store = storeOf(TWO);
    const errors = check(store.program);
    expect(errors.map((e) => e.code)).toEqual(["E0301", "E0301"]);
    for (const arrived of [errors, [...errors].reverse()]) {
      const { patches } = planFixesExplained(store, arrived);
      expect(patches.map((p) => p.anchor.kind)).toEqual(["region", "region"]);
      const composed = patches.reduce((text, p) => p.apply(text), store.source);
      expect(check(parse(lex(composed)))).toEqual([]);
    }
  });
});

describe("E0001 is the author's to repair", () => {
  it.each([
    ["no routes at all", "{}"],
    ["a redirect at /404", '{"/" -> App, "/404" ->> "/"}'],
  ])("with %s", (_what, routes) => {
    const source = `tile App = page(heading("Landing"))
app A caps=[] routes=${routes} init=[]
`;
    expect(planFor(source, "E0001")).toEqual({ patched: false, reasons: ["no-repair-branch"] });
  });
});
