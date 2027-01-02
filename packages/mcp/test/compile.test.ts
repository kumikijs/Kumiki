import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { compile } from "@kumikijs/compiler";
import { nodeRuntimeBundleReader } from "@kumikijs/compiler/node";
import { app, regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import {
  COUNTER,
  call,
  callOnce,
  callTool,
  errorMessage,
  FIX_A11Y,
  FIX_COUNTER_TESTS,
  FIX_COUNTER_TYPO,
  FIX_MIXED,
  FIX_SMOKE_PANICS,
  FIX_WARNING_ONLY,
  flag,
  listTools,
  type ToolResult,
  useWorkdir,
  withClient,
} from "./helpers/client.ts";

const iconApp = (name: string): string =>
  [
    `tile App = column(icon(name="${name}"), text("with an icon"))`,
    "app Iconic",
    "    caps   = []",
    '    routes = {"/" -> App, "/404" -> App}',
    "    init   = []",
    "",
  ].join("\n");

const SHOWS_ICON = `test shows =
    tile-test App
        given  = {slots: {}}
        expect = column(icon(name="check"), text("with an icon"))
`;

describe("kumiki_check strict options", () => {
  it("hides a11y diagnostics by default but surfaces them under strictA11y", async () => {
    expect((await callOnce("kumiki_check", { path: FIX_A11Y })).body).toBe("ok — no diagnostics");
    const strict = await callOnce("kumiki_check", { path: FIX_A11Y, strictA11y: true });
    expect(strict.body).toContain("E0701");
  });

  it.each([
    {},
    { strictIcons: true },
    { strictSelectorId: true },
  ])("accepts %o on a clean file and reports no diagnostics", async (strict) => {
    const res = await callOnce("kumiki_check", { path: FIX_COUNTER_TESTS, ...strict });
    expect(res.body).toBe("ok — no diagnostics");
  });

  it("knows the built-in icons where it is given no path to find them from", async () => {
    const check = async (name: string) => {
      const source = iconApp(name);
      return (await callOnce("kumiki_check", { source, strictIcons: true })).body;
    };
    expect(await check("check")).toBe("ok — no diagnostics");
    expect(await check("cheque")).toContain("E0704");
  });
});

describe("kumiki_smoke answers the requests a program sends", () => {
  const QUOTES = app("07-http");
  const project = useWorkdir();

  it("and says which effects wait for the host", { timeout: 30000 }, async () => {
    const source = `effect drops cap=page.drops in=Unit out=Result(Text, Text)
reducer go on=app.start do= emit drops()
tile Home = page(text("home"))
app A
    caps   = [page.drops]
    routes = {"/" -> Home}
    init   = []
`;
    const res = await callOnce("kumiki_smoke", { source, capabilities: ["page.drops"] });
    expect(res.isError).toBe(false);
    expect(res.body).toContain("left waiting for the host: drops (page.drops)");
  });

  it("from the fixture beside its path, as `kumiki smoke` does", { timeout: 30000 }, async () => {
    const res = await callOnce("kumiki_smoke", { path: QUOTES });
    expect(res.body).toMatch(/^ok — mounted, rendered, /);
    expect(res.isError).toBe(false);
  });

  it("and says a source has no fixture to read", { timeout: 30000 }, async () => {
    const res = await callOnce("kumiki_smoke", {
      source: readFileSync(QUOTES, "utf8"),
      capabilities: [],
    });
    expect(res.isError).toBe(true);
    expect(res.body).toContain(
      "no HTTP fixture for GET /quote — the run has none: a program run from its file reads the .http.json beside it",
    );
  });

  it.each([
    { named: "its name", end: "" },
    { named: "its name and a slash", end: "/" },
  ])("for a program directory given by $named", { timeout: 30000 }, async ({ end }) => {
    const program = join(project.path, "shop.kumiki");
    mkdirSync(program);
    writeFileSync(join(program, "quotes.kumiki"), readFileSync(QUOTES, "utf8"));
    writeFileSync(
      join(project.path, "shop.http.json"),
      readFileSync(join(dirname(QUOTES), "app.http.json"), "utf8"),
    );
    const res = await callOnce("kumiki_smoke", { path: `${program}${end}` });
    expect(res.body).toMatch(/^ok — mounted, rendered, /);
    expect(res.isError).toBe(false);
  });

  it("and refuses a fixture that is not one, naming its file", { timeout: 30000 }, async () => {
    const file = join(project.path, "app.kumiki");
    const fixture = join(project.path, "app.http.json");
    writeFileSync(file, readFileSync(QUOTES, "utf8"));
    writeFileSync(fixture, JSON.stringify({ "GET /quote": { body: { text: "Make it work." } } }));
    const res = await callOnce("kumiki_smoke", { path: file });
    expect(res.isError).toBe(true);
    expect(errorMessage(res.body)).toBe(
      `${fixture} is not an HTTP fixture:\n  "GET /quote": unknown key "body" (status, json, text, headers)`,
    );
  });

  it("and runs a file under another name, which has no fixture", { timeout: 30000 }, async () => {
    const file = join(project.path, "counter.txt");
    writeFileSync(file, readFileSync(app("01-counter"), "utf8"));
    const res = await callOnce("kumiki_smoke", { path: file });
    expect(res.body).toMatch(/^ok — mounted, rendered, /);
    expect(res.isError).toBe(false);
  });

  it("and runs no module of the program's project for its icons", { timeout: 30000 }, async () => {
    const icons = join(project.path, "node_modules", "@kumikijs", "icons");
    const ran = join(project.path, "icons-ran");
    mkdirSync(icons, { recursive: true });
    writeFileSync(
      join(icons, "package.json"),
      JSON.stringify({ name: "@kumikijs/icons", type: "module", main: "index.js" }),
    );
    writeFileSync(
      join(icons, "index.js"),
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(ran)}, "");\nexport const ALL_ICONS = {};\n`,
    );
    const file = join(project.path, "app.kumiki");
    writeFileSync(file, `${iconApp("check")}${SHOWS_ICON}`);
    const res = await callOnce("kumiki_smoke", { path: file });
    expect(res.body).toMatch(/^ok — mounted, rendered, /);
    const tested = await callOnce("kumiki_test", { path: file });
    expect(JSON.parse(tested.body)).toMatchObject({ passed: 1, failed: 0 });
    const repaired = await callOnce("kumiki_auto_patch", { path: file, testName: "shows" });
    expect(JSON.parse(repaired.body)).toMatchObject({ status: "already-pass" });
    const js = (await callOnce("kumiki_build", { path: file, includeJs: true })).body;
    expect(js).toMatch(/App\.icons = \{\s*"check": "M/);
    expect(existsSync(ran)).toBe(false);
  });
});

describe("the capabilities argument", () => {
  const dir = useWorkdir();
  const SOURCE = [
    "slot sent : Int = 0",
    "tile App = text(sent.show)",
    "test shows =",
    "    tile-test App",
    "        given  = {slots: {sent: 1}}",
    '        expect = text("1")',
    "app A",
    "    caps   = [telemetry.track]",
    '    routes = {"/" -> App, "/404" -> App}',
    "    init   = []",
  ].join("\n");
  /** `SOURCE` in a project whose manifest registers `registered`. */
  const project = (registered: string[]): string => {
    writeFileSync(join(dir.path, "package.json"), "{}");
    writeFileSync(join(dir.path, "kumiki.caps.json"), JSON.stringify({ capabilities: registered }));
    writeFileSync(join(dir.path, "app.kumiki"), SOURCE);
    return join(dir.path, "app.kumiki");
  };

  it.each([
    "kumiki_check",
    "kumiki_build",
    "kumiki_smoke",
    "kumiki_test",
    "kumiki_fix",
  ])("of %s stands in place of what the manifest above the path registers", async (tool) => {
    const without = project([]);
    expect((await callOnce(tool, { path: without })).body).toContain("E0302");
    expect(await flag(tool, { path: without, capabilities: ["telemetry.track"] })).toBe(false);

    const registered = project(["telemetry.track"]);
    expect(await flag(tool, { path: registered })).toBe(false);
    expect((await callOnce(tool, { path: registered, capabilities: [] })).body).toContain("E0302");
  });

  it("is what kumiki_check holds the names of kumiki.providers.ts to", async () => {
    const path = project(["telemetry.track"]);
    writeFileSync(
      join(dir.path, "kumiki.providers.ts"),
      'export default { "telemetry.track": send };',
    );
    expect((await callOnce("kumiki_check", { path })).body).not.toContain("W0245");
    const { body } = await callOnce("kumiki_check", { path, capabilities: ["telemetry.send"] });
    expect(body).toContain("W0245");
  });

  it("is what a source is held to, which no manifest covers", async () => {
    expect((await callOnce("kumiki_check", { source: SOURCE })).body).toContain("E0302");
    expect(await flag("kumiki_check", { source: SOURCE, capabilities: ["telemetry.track"] })).toBe(
      false,
    );
  });
});

describe("isError mirrors the CLI's exit code", () => {
  it.each([
    "kumiki_check",
    "kumiki_build",
  ])("flags %s failing on well-formed input", async (name) => {
    expect(await flag(name, { path: FIX_COUNTER_TYPO })).toBe(true);
  });

  it("flags a smoke run on a file that compiles but panics", async () => {
    expect(await flag("kumiki_smoke", { path: FIX_SMOKE_PANICS })).toBe(true);
    expect(await flag("kumiki_smoke", { path: FIX_COUNTER_TESTS })).toBe(false);
  });

  it.each([
    { tool: "kumiki_check", says: "W0212" },
    { tool: "kumiki_fix", says: "no errors (1 warning)" },
    { tool: "kumiki_build", says: "build ok" },
  ])("$tool does not flag a warning-only file, and still names it", async ({ tool, says }) => {
    const res = await callOnce(tool, { path: FIX_WARNING_ONLY });
    expect(res.isError).toBe(false);
    expect(res.body).toContain(says);
    expect(res.body).toContain("W0212");
  });
});

describe("kumiki_run_scenario", () => {
  it("flags a scenario whose step failed", async () => {
    const failing = { steps: [{ expect: { state: { count: 99 } } }] };
    expect(await flag("kumiki_run_scenario", { path: FIX_COUNTER_TESTS, scenario: failing })).toBe(
      true,
    );
    const passing = { steps: [{ expect: { noErrors: true } }] };
    expect(await flag("kumiki_run_scenario", { path: FIX_COUNTER_TESTS, scenario: passing })).toBe(
      false,
    );
  });

  it("marks a step whose action could not run as FAIL, and says why", async () => {
    // No `expect`: the failed action is the only thing that can fail this step.
    const res = await callOnce("kumiki_run_scenario", {
      path: FIX_COUNTER_TESTS,
      scenario: { steps: [{ do: { click: "#typo" } }] },
    });
    expect(res.isError).toBe(true);
    expect(res.body).toContain("[FAIL] step 0: click #typo");
    expect(res.body).toContain("action failed: no element matching selector #typo");
  });

  it("names everything wrong with the scenario at once, a misspelt key of the document too", async () => {
    const res = await callOnce("kumiki_run_scenario", {
      path: FIX_COUNTER_TESTS,
      scenario: {
        steps: [{ expects: { state: { count: 99 } } }, { expect: { noErrors: false } }],
        efects: {},
        effects: { sav: [{ outcome: "err" }] },
      },
    });
    expect(res.isError).toBe(true);
    for (const wrong of ['"efects"', '"expects"', '"noErrors"', '"sav"']) {
      expect(res.body).toContain(wrong);
    }
  });

  const TRACED = `slot password : Text volatile = ""
slot email : Text = ""
slot sent : Int = 0
effect ping cap=http.get in=Unit out=Result(Unit, HttpError) map-request={url: "/ping"}
effect login cap=http.post in={email: Text, password: Text} out=Result(Unit, HttpError)
    map-request={url: "/login", body: Json($1)}
reducer send on=ui.click(Send) do=
    emit login({email: email, password: password})
    password := ""
    sent := sent + 1
tile Send = button(text="Send")
tile App = column(
    input(bind=email, id="email", placeholder="Email"),
    input(bind=password, id="password", type="password", placeholder="Password"),
    Send,
    text(" as " + email + ", typed " + password),
    text("${" filler".repeat(200)}"))
app A
    caps   = [http.get, http.post]
    routes = {"/" -> App, "/404" -> App}
    init   = [ping()]
`;

  it("tells what each step changed and emitted, and what the page says where one failed", async () => {
    const res = await callOnce("kumiki_run_scenario", {
      source: TRACED,
      scenario: {
        steps: [
          { do: { fill: "#email", value: "a@b.c" } },
          { do: { fill: "#password", value: "hunter" }, expect: { domIncludes: ["Welcome"] } },
          { label: "send", do: { clickText: "Send" }, expect: { state: { sent: 1 } } },
          { expect: { noErrors: true } },
        ],
      },
    });
    expect(res.isError).toBe(true);
    const page = `Send as a@b.c, typed [volatile]${" filler".repeat(200)}`;
    expect(res.body.split("\n")).toEqual([
      'mounted: {"email":"","sent":0}',
      "    emits: ping()",
      '[ok] step 0: fill #email="a@b.c"',
      '    changed: {"email":"a@b.c"}',
      '[FAIL] step 1: fill #password="hunter"',
      '    assert: DOM should include "Welcome"',
      `    page: "${page.slice(0, 1000)}" (the first 1000 of ${page.length} characters)`,
      '[ok] step 2 (send): clickText "Send"',
      '    changed: {"sent":1}',
      '    emits: login({"email":"a@b.c","password":"[volatile]"})',
      "[ok] step 3",
      "",
      "scenario FAILED",
      'final state: {"email":"a@b.c","sent":1}',
    ]);
  });

  it("writes the final state as its assert lines write a value", async () => {
    const res = await callOnce("kumiki_run_scenario", {
      path: regression("stored-bytes-and-infinity"),
      scenario: { steps: [{ expect: { state: { "sent.data": "qA==" } } }] },
    });
    expect(res.body).toContain('assert: state sent.data: expected "qA==", got "aGk="');
    expect(res.body).toContain('final state: {"sent":{"data":"aGk=","ratio":Infinity}');
  });
});

describe("the diagnostic wire shape", () => {
  const workdir = useWorkdir();
  type WireDiagnostic = {
    code: string;
    message?: string;
    severity?: unknown;
    line?: number;
    col?: number;
    endedScope?: unknown;
  };
  // By code: the order the checker reports them in is not what these tests are about.
  const pairs = (ds: WireDiagnostic[]) =>
    [...ds].sort((a, b) => a.code.localeCompare(b.code)).map((d) => [d.code, d.severity]);

  it("kumiki_check on a warning-only file says in its payload that nothing in it fails", async () => {
    const res = await callOnce("kumiki_check", { path: FIX_WARNING_ONLY });
    expect(res.isError).toBe(false);
    const diagnostics = JSON.parse(res.body) as WireDiagnostic[];
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.every((d) => d.severity === "warning")).toBe(true);
  });

  it("tells a warning from an error in one file by `severity`", async () => {
    const res = await callOnce("kumiki_check", { path: FIX_MIXED });
    expect(res.isError).toBe(true);
    expect(pairs(JSON.parse(res.body) as WireDiagnostic[])).toEqual([
      ["E0103", "error"],
      ["W0212", "warning"],
    ]);
  });

  const APP = [
    "app A",
    "    caps   = []",
    '    routes = {"/" -> App, "/404" -> App}',
    "    init   = []",
  ];
  const partial = (arms: string): string =>
    [
      "type State = Idle | Busy",
      "slot s : State = Idle",
      `tile App = match s with ${arms}| Idle -> text("idle")`,
      ...APP,
    ].join("\n");

  it("repairs a warning once `only` names its code, which a run without it says", async () => {
    const file = join(workdir.path, "partial.kumiki");
    writeFileSync(file, partial(""));
    const plain = await callOnce("kumiki_fix", { path: file });
    expect(plain).toMatchObject({
      isError: false,
      body: expect.stringContaining('repair W0232: call again with only: "W0232"'),
    });
    const named = await callOnce("kumiki_fix", { path: file, only: "W0232" });
    expect(named).toMatchObject({
      isError: false,
      body: expect.stringContaining("fix: add `| Busy -> ()` to the match at 3:12"),
    });
    await callOnce("kumiki_fix", { path: file, only: "W0232", apply: true });
    expect(readFileSync(file, "utf8")).toBe(partial("| Busy -> () "));
  });

  it.each([
    { code: "E0129", field: "unrendered", value: "positional", tile: 'column(button("Go"))' },
    {
      code: "E0218",
      field: "accessor",
      value: "keys",
      def: "slot names : Map(Text, Text) = {}",
      tile: "column(for k in names text(k))",
    },
    {
      code: "E0103",
      field: "endedScope",
      value: "let-in",
      tile: "column(text(let x = 1 in x.show), text(x.show))",
    },
    {
      code: "E0103",
      field: "laterScope",
      value: "for-expr",
      tile: "column(text(x.show), for x in [1] text(x.show))",
    },
    {
      code: "E0116",
      field: "untaggedType",
      value: "Int",
      def: "slot n : Int = Nope",
      tile: "column(text(n.show))",
    },
    {
      code: "E0714",
      field: "nearestSection",
      value: "slots",
      def: "test empty = tile-test App given={slot: {}} expect=column()",
      tile: "column()",
    },
    {
      code: "E0801",
      field: "didYouMean",
      value: ["upper"],
      def: "",
      tile: 'text("a".toUpperCase())',
    },
    {
      code: "W0232",
      field: "missingArms",
      value: ["None"],
      def: "slot o : Option(Int) = None",
      tile: "match o with | Some(v) -> text(v.show)",
    },
    {
      code: "W0236",
      field: "decoder",
      value: "Decoder.Json(Int)",
      def: 'effect f cap=http.get in=Unit out=Result(Int, HttpError) map-request={url: "/n"}',
      tile: "column()",
    },
  ])("kumiki_check hands on $code's `$field` (`$value`), the field `kumiki fix` reads", async ({
    code,
    field,
    value,
    def,
    tile,
  }) => {
    const source = [...(def ? [def] : []), `tile App = ${tile}`, ...APP].join("\n");
    const res = await callOnce("kumiki_check", { source });
    expect(res.isError).toBe(code.startsWith("E"));
    const listed = JSON.parse(res.body) as Record<string, unknown>[];
    expect(listed.map((d) => [d.code, d[field]])).toEqual([[code, value]]);
  });

  it.each([
    { tool: "kumiki_check", head: [] },
    { tool: "kumiki_build", head: ["build failed:"] },
  ])("$tool reports unparsable source as an E0000 error, and flags it", async ({ tool, head }) => {
    const res = await callOnce(tool, { source: "tile App = column(" });
    expect(res.isError).toBe(true);
    const lines = res.body.split("\n");
    expect(lines.slice(0, head.length)).toEqual(head);
    const diagnostics = JSON.parse(lines.slice(head.length).join("\n")) as WireDiagnostic[];
    expect(diagnostics).toEqual([
      {
        code: "E0000",
        kind: "parse-error",
        message: "Expected a value, got the end of the file",
        line: 1,
        col: 19,
        severity: "error",
      },
      expect.objectContaining({ code: "E0003" }),
    ]);
  });

  const firstMessage = (listed: string): string =>
    (JSON.parse(listed) as WireDiagnostic[])[0]?.message ?? "";

  // Read out of each tool's JSON, which spells a path's backslashes twice.
  it.each<[string, (body: string) => string]>([
    ["kumiki_check", firstMessage],
    ["kumiki_build", (body) => firstMessage(body.slice(body.indexOf("\n")))],
    ["kumiki_smoke", errorMessage],
    ["kumiki_fix", (body) => body],
  ])("%s names the manifest read for a capability it does not register", async (tool, message) => {
    const file = join(workdir.path, "caps.kumiki");
    const manifest = join(workdir.path, "kumiki.caps.json");
    writeFileSync(manifest, JSON.stringify({ capabilities: ["telemetry.identify"] }));
    writeFileSync(
      file,
      ["tile App = column()", ...APP].join("\n").replace("[]", "[telemetry.track]"),
    );
    const res = await callOnce(tool, { path: file });
    expect(res.isError).toBe(true);
    expect(message(res.body)).toContain(`(registered capabilities come from ${manifest})`);
  });

  it("gives every diagnostic a severity and keeps its repair field, whichever tool reports it", async () => {
    const file = join(workdir.path, "mixed.kumiki");
    const source = [
      "slot count : Int = 0",
      "reducer bump on=ui.focus(Card) do= count := count + 1",
      'tile Card = box(heading("Count: " + count.show))',
      "tile App = column(Card, text(let x = 1 in x.show), text(x.show))",
      ...APP,
    ];
    writeFileSync(file, source.join("\n"));
    await withClient(async (client) => {
      const built = await callTool(client, "kumiki_build", { path: file });
      const [head, ...json] = built.split("\n");
      expect(head).toBe("build failed:");
      // Not sorted: the description promises the warnings, then the errors.
      const listed = JSON.parse(json.join("\n")) as WireDiagnostic[];
      expect(listed.map((d) => [d.code, d.severity, d.endedScope])).toEqual([
        ["W0212", "warning", undefined],
        ["E0103", "error", "let-in"],
      ]);

      const fixed = JSON.parse(
        await callTool(client, "kumiki_fix", { path: file, apply: true }),
      ) as {
        remaining: WireDiagnostic[];
        warnings: WireDiagnostic[];
      };
      expect(fixed.remaining.map((d) => [d.code, d.severity, d.endedScope])).toEqual([
        ["E0103", "error", "let-in"],
      ]);
      expect(pairs(fixed.warnings)).toEqual([["W0212", "warning"]]);
    });
  });

  it("kumiki_build hands a successful build's warnings back in a second content item", async () => {
    const expected = compile(readFileSync(FIX_WARNING_ONLY, "utf8"), {
      runtimeSpecifier: "./runtime.js",
      bundle: true,
      readRuntimeBundle: nodeRuntimeBundleReader,
      capabilities: [],
    });
    if (expected.kind !== "ok") throw new Error("the warning-only fixture does not compile");
    await withClient(async (client) => {
      const build = async (args: Record<string, unknown>) => {
        const res = await call(client, "kumiki_build", args);
        expect(res.isError).toBe(false);
        return res.items;
      };
      const summary = await build({ path: FIX_WARNING_ONLY });
      expect(summary).toHaveLength(2);
      const [head = "", warnings = ""] = summary;
      expect(head).toBe(
        `build ok — ${expected.js.length} bytes of JS (pass includeJs=true for the source)`,
      );
      const [label, ...list] = warnings.split("\n");
      expect(label).toBe("warnings:");
      expect(pairs(JSON.parse(list.join("\n")) as WireDiagnostic[])).toEqual([
        ["W0212", "warning"],
      ]);
      expect(await build({ path: FIX_WARNING_ONLY, includeJs: true })).toEqual([
        expected.js,
        warnings,
      ]);
      expect(await build({ path: COUNTER })).toHaveLength(1);
    });
  });

  describe("the tools that compile before they run hand that compile's warnings back", () => {
    const warningsOf = async (file: string): Promise<string> => {
      const listed = (await callOnce("kumiki_check", { path: file })).body;
      expect(pairs(JSON.parse(listed) as WireDiagnostic[])).toEqual([["W0212", "warning"]]);
      return `warnings:\n${listed}`;
    };

    it("kumiki_smoke", { timeout: 30000 }, async () => {
      const panics = join(workdir.path, "warned-panics.kumiki");
      writeFileSync(
        panics,
        [
          "slot count : Int = 0",
          "reducer bump on=ui.focus(Card) do= count := count + 1",
          'reducer boom on=ui.click(BoomBtn) do= panic("boom")',
          'tile Card = box(heading("Count: " + count.show))',
          'tile BoomBtn = button(text="go", onClick=boom)',
          "tile App = column(Card, BoomBtn)",
          "app WarnedPanics",
          "    caps   = []",
          '    routes = {"/" -> App, "/404" -> App}',
          "    init   = []",
          "",
        ].join("\n"),
      );
      const passed = await callOnce("kumiki_smoke", { path: FIX_WARNING_ONLY });
      expect(passed.isError).toBe(false);
      expect(passed.items).toEqual([
        expect.stringMatching(
          /^ok — mounted, rendered, \d+ interaction\(s\) on 2 of 2 route\(s\), no runtime errors$/,
        ),
        await warningsOf(FIX_WARNING_ONLY),
      ]);
      const failedRun = await callOnce("kumiki_smoke", { path: panics });
      expect(failedRun.isError).toBe(true);
      expect(failedRun.items).toEqual([
        expect.stringMatching(/^runtime smoke failed /),
        await warningsOf(panics),
      ]);
      const clean = await callOnce("kumiki_smoke", { path: FIX_COUNTER_TESTS });
      expect(clean.items).toEqual([expect.stringMatching(/^ok — mounted, rendered, /)]);
    });

    it("kumiki_run_scenario", { timeout: 30000 }, async () => {
      const passing = { steps: [{ expect: { noErrors: true } }] };
      const failing = { steps: [{ expect: { state: { count: 99 } } }] };
      const passed = await callOnce("kumiki_run_scenario", {
        path: FIX_WARNING_ONLY,
        scenario: passing,
      });
      expect(passed.isError).toBe(false);
      expect(passed.items).toEqual([
        'mounted: {"count":0}\n[ok] step 0\n\nscenario passed\nfinal state: {"count":0}',
        await warningsOf(FIX_WARNING_ONLY),
      ]);
      const failedRun = await callOnce("kumiki_run_scenario", {
        path: FIX_WARNING_ONLY,
        scenario: failing,
      });
      expect(failedRun.isError).toBe(true);
      expect(failedRun.items).toEqual([
        expect.stringContaining("\nscenario FAILED\n"),
        await warningsOf(FIX_WARNING_ONLY),
      ]);
      const clean = await callOnce("kumiki_run_scenario", {
        path: FIX_COUNTER_TESTS,
        scenario: passing,
      });
      expect(clean.items).toEqual([expect.stringContaining("\nscenario passed\n")]);
    });

    it("kumiki_test", { timeout: 30000 }, async () => {
      const withTest = (count: number): string => {
        const file = join(workdir.path, `warned-test-${count}.kumiki`);
        writeFileSync(
          file,
          [
            readFileSync(FIX_WARNING_ONLY, "utf8").trimEnd(),
            "test bump-works =",
            "    reducer-test bump",
            "        given  = {slots: {count: 0}, event: {type: ui.focus, target: Card}}",
            `        expect = {slots: {count: ${count}}, effects: []}`,
            "",
          ].join("\n"),
        );
        return file;
      };
      const report = (res: ToolResult) =>
        JSON.parse(res.items[0] ?? "") as { passed: number; failed: number };

      const passing = withTest(1);
      const passed = await callOnce("kumiki_test", { path: passing });
      expect(passed.isError).toBe(false);
      expect(report(passed)).toMatchObject({ passed: 1, failed: 0 });
      expect(passed.items).toEqual([expect.any(String), await warningsOf(passing)]);

      const failing = withTest(7);
      const failedRun = await callOnce("kumiki_test", { path: failing });
      expect(failedRun.isError).toBe(true);
      expect(report(failedRun)).toMatchObject({ passed: 0, failed: 1 });
      expect(failedRun.items).toEqual([expect.any(String), await warningsOf(failing)]);

      const clean = await callOnce("kumiki_test", { path: FIX_COUNTER_TESTS });
      expect(report(clean)).toMatchObject({ passed: 2, failed: 0 });
      expect(clean.items).toHaveLength(1);
    });

    it.each([
      { tool: "kumiki_smoke", args: {} },
      {
        tool: "kumiki_run_scenario",
        args: { scenario: { steps: [{ expect: { noErrors: true } }] } },
      },
      { tool: "kumiki_test", args: {} },
    ])("$tool runs nothing when the compile fails, and answers the one error envelope, warnings first", {
      timeout: 30000,
    }, async ({ tool, args }) => {
      const res = await callOnce(tool, { path: FIX_MIXED, ...args });
      expect(res.isError).toBe(true);
      expect(res.items).toHaveLength(1);
      expect(JSON.parse(res.items[0] ?? "")).toEqual({
        error: {
          kind: "error",
          message: expect.stringMatching(
            /^compile failed[^\n]*:\n[^\n]*\bW0212 [^\n]+\n[^\n]*\bE0103 [^\n]+\n[^\n]*kumiki explain E0103$/,
          ),
        },
      });
    });
  });

  it.each([
    "kumiki_check",
    "kumiki_build",
    "kumiki_smoke",
    "kumiki_run_scenario",
    "kumiki_test",
    "kumiki_fix",
    "kumiki_auto_patch",
  ])("%s says what `severity` means in its description", async (name) => {
    const description = (await listTools()).find((t) => t.name === name)?.description ?? "";
    expect(description).toContain('`severity` is `"error"`');
    expect(description).toContain('or `"warning"`');
  });

  it.each([
    ...["kumiki_build", "kumiki_smoke", "kumiki_run_scenario", "kumiki_test"].map((name) => [
      name,
      "a second content item holds them, `warnings:` followed by a JSON list of diagnostics",
    ]),
    ...["kumiki_smoke", "kumiki_run_scenario", "kumiki_test"].map((name) => [
      name,
      "A compile that fails runs nothing",
    ]),
    ["kumiki_build", "the warnings, then the errors that failed it"],
    ["kumiki_auto_patch", "Every outcome carries `warnings`"],
  ])("%s says where it puts the warnings: %s", async (name, says) => {
    const description = (await listTools()).find((t) => t.name === name)?.description ?? "";
    expect(description).toContain(says);
  });
});
